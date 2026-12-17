-- =====================================================================
-- RUMO v2 - Modelo de dados (PostgreSQL 15+ / Supabase)
-- Regras de ouro:
--   1) Dinheiro sempre em CENTAVOS (bigint). Nunca float.
--   2) Uma unica tabela central de movimentacoes (transactions).
--   3) Liquidado nao se apaga: cancela-se ou estorna-se (auditoria).
--   4) Toda linha pertence a um espaco financeiro (space_id) e a
--      seguranca (RLS) e decidida por esse espaco.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Tipos ----------------------------------------------------
create type space_kind     as enum ('personal','family','business');
create type member_role    as enum ('admin','editor','viewer');
create type account_kind   as enum ('checking','savings','digital','payment','wallet','cash','business','investment','other');
create type tx_kind        as enum ('income','expense','transfer','investment_apply','investment_redeem',
                                    'invoice_payment','adjustment','third_party_in','third_party_out');
create type tx_status      as enum ('planned','pending','confirmed','partially_settled','settled',
                                    'overdue','canceled','reversed','reconciling');
create type invoice_status as enum ('open','closed','awaiting_payment','partially_paid','paid','overdue');
create type tx_source      as enum ('manual','import','open_finance','recurrence','system');
create type debt_direction as enum ('i_owe','owed_to_me');
create type invest_move    as enum ('apply','contribution','redeem','yield','tax','fee');

-- ---------- Usuarios e espacos ---------------------------------------
create table profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null,
  locale      text not null default 'pt-BR',
  currency    char(3) not null default 'BRL',
  month_start smallint not null default 1 check (month_start between 1 and 28),
  created_at  timestamptz not null default now()
);

create table spaces (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  kind       space_kind not null,
  owner_id   uuid not null references profiles(id),
  created_at timestamptz not null default now()
);

create table space_members (
  space_id uuid not null references spaces(id) on delete cascade,
  user_id  uuid not null references profiles(id) on delete cascade,
  role     member_role not null default 'viewer',
  primary key (space_id, user_id)
);

-- ---------- Cadastros -------------------------------------------------
create table accounts (
  id                    uuid primary key default gen_random_uuid(),
  space_id              uuid not null references spaces(id) on delete cascade,
  name                  text not null,
  institution           text,
  kind                  account_kind not null default 'checking',
  opening_balance_cents bigint not null default 0,
  opening_date          date not null default current_date,
  color                 text,
  active                boolean not null default true,
  created_at            timestamptz not null default now(),
  unique (space_id, name)
);

create table categories (
  id        uuid primary key default gen_random_uuid(),
  space_id  uuid not null references spaces(id) on delete cascade,
  parent_id uuid references categories(id),
  name      text not null,
  kind      text not null check (kind in ('income','expense')),
  essential boolean not null default false,
  fixed     boolean not null default false,
  active    boolean not null default true,
  unique (space_id, parent_id, name)
);

create table credit_cards (
  id             uuid primary key default gen_random_uuid(),
  space_id       uuid not null references spaces(id) on delete cascade,
  name           text not null,
  institution    text,
  brand          text,
  limit_group    text,                       -- cartoes que dividem o mesmo limite
  limit_cents    bigint not null default 0 check (limit_cents >= 0),
  closing_day    smallint not null check (closing_day between 1 and 31),
  due_day        smallint not null check (due_day between 1 and 31),
  pay_account_id uuid references accounts(id),
  active         boolean not null default true,
  unique (space_id, name)
);

create table invoices (
  id               uuid primary key default gen_random_uuid(),
  space_id         uuid not null references spaces(id) on delete cascade,
  card_id          uuid not null references credit_cards(id),
  reference_month  date not null check (extract(day from reference_month) = 1),
  closing_date     date not null,
  due_date         date not null,
  adjustment_cents bigint not null default 0,  -- "ajustar total" (auditado)
  status           invoice_status not null default 'open',
  unique (card_id, reference_month)
);

-- ---------- Motor central: movimentacoes -----------------------------
create table recurrences (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references spaces(id) on delete cascade,
  template   jsonb not null,                  -- campos do lancamento a gerar
  frequency  text not null check (frequency in ('daily','weekly','biweekly','monthly','quarterly','semiannual','yearly','custom')),
  every_n    smallint not null default 1 check (every_n > 0),
  starts_on  date not null,
  ends_on    date,
  active     boolean not null default true
);

create table transactions (
  id                    uuid primary key default gen_random_uuid(),
  space_id              uuid not null references spaces(id) on delete cascade,
  kind                  tx_kind not null,
  status                tx_status not null default 'planned',
  description           text not null,
  amount_cents          bigint not null check (amount_cents > 0),
  category_id           uuid references categories(id),
  account_id            uuid references accounts(id),   -- origem (ou conta unica)
  counter_account_id    uuid references accounts(id),   -- destino em transferencias
  card_id               uuid references credit_cards(id),
  invoice_id            uuid references invoices(id),
  counterparty          text,                           -- cliente, fornecedor, terceiro
  installment_group_id  uuid,
  installment_no        smallint,
  installments_total    smallint,
  purchase_on           date,                           -- data da compra/transacao
  competence_month      date not null check (extract(day from competence_month) = 1),
  due_on                date,
  settled_on            date,
  recurrence_id         uuid references recurrences(id),
  source                tx_source not null default 'manual',
  external_id           text,                           -- id do banco / importacao
  tags                  text[] not null default '{}',
  notes                 text,
  created_by            uuid references profiles(id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  canceled_at           timestamptz,
  cancel_reason         text,
  check (kind <> 'transfer' or (account_id is not null and counter_account_id is not null and account_id <> counter_account_id)),
  check (card_id is null or kind = 'expense'),
  check (installment_no is null or (installment_no between 1 and installments_total)),
  check ((status = 'canceled') = (canceled_at is not null))
);
create unique index tx_external_uq on transactions (space_id, source, external_id) where external_id is not null;
create index tx_space_competence on transactions (space_id, competence_month);
create index tx_space_settled on transactions (space_id, settled_on);
create index tx_invoice on transactions (invoice_id);

-- Liquidacoes parciais de receitas/despesas (recebimento ou pagamento por partes)
create table settlements (
  id             uuid primary key default gen_random_uuid(),
  space_id       uuid not null references spaces(id) on delete cascade,
  transaction_id uuid not null references transactions(id),
  account_id     uuid not null references accounts(id),
  amount_cents   bigint not null check (amount_cents > 0),
  settled_on     date not null,
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now()
);

-- Pagamento de fatura: liquida a obrigacao do cartao, NAO e despesa nova
create table invoice_payments (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references spaces(id) on delete cascade,
  invoice_id   uuid not null references invoices(id),
  account_id   uuid not null references accounts(id),
  amount_cents bigint not null check (amount_cents > 0),
  paid_on      date not null,
  created_by   uuid references profiles(id),
  created_at   timestamptz not null default now()
);

-- ---------- Investimentos --------------------------------------------
create table investments (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references spaces(id) on delete cascade,
  account_id  uuid references accounts(id),
  name        text not null,
  kind        text not null,                -- cdb, rdb, tesouro_ipca, fii, acao, cripto...
  institution text,
  indexer     text,                         -- pct_cdi, ipca_plus, pre, selic_plus
  rate        numeric(12,6),
  maturity_on date,
  liquidity   text,
  status      text not null default 'active' check (status in ('active','redeemed'))
);

create table investment_movements (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references spaces(id) on delete cascade,
  investment_id   uuid not null references investments(id),
  kind            invest_move not null,
  amount_cents    bigint not null check (amount_cents > 0),
  principal_cents bigint,                   -- parte do resgate que e capital
  account_id      uuid references accounts(id),
  moved_on        date not null,
  created_at      timestamptz not null default now()
);

create table index_series (                 -- CDI, IPCA, Selic (fonte: Banco Central)
  series   text not null,
  ref_date date not null,
  value    numeric(14,10) not null,
  source   text not null default 'bcb-sgs',
  primary key (series, ref_date)
);

-- ---------- Dividas, metas, orcamento ---------------------------------
create table debts (
  id             uuid primary key default gen_random_uuid(),
  space_id       uuid not null references spaces(id) on delete cascade,
  counterparty   text not null,
  direction      debt_direction not null,
  original_cents bigint not null check (original_cents > 0),
  rate           numeric(10,6),
  started_on     date not null,
  due_on         date,
  installments   smallint,
  notes          text
);

create table debt_payments (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references spaces(id) on delete cascade,
  debt_id      uuid not null references debts(id),
  amount_cents bigint not null check (amount_cents > 0),
  paid_on      date not null,
  account_id   uuid references accounts(id)
);

create table budgets (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references spaces(id) on delete cascade,
  category_id uuid not null references categories(id),
  period      text not null check (period in ('month','quarter','year')),
  starts_on   date not null,
  limit_cents bigint not null check (limit_cents >= 0),
  unique (space_id, category_id, period, starts_on)
);

create table goals (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references spaces(id) on delete cascade,
  name         text not null,
  target_cents bigint not null check (target_cents > 0),
  due_on       date
);

create table goal_contributions (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references spaces(id) on delete cascade,
  goal_id      uuid not null references goals(id),
  amount_cents bigint not null,
  on_date      date not null
);

-- ---------- Conciliacao, integracoes, anexos --------------------------
create table bank_connections (
  id               uuid primary key default gen_random_uuid(),
  space_id         uuid not null references spaces(id) on delete cascade,
  provider         text not null,
  external_item_id text not null,
  status           text not null default 'connected',
  last_sync_at     timestamptz,
  unique (provider, external_item_id)
);

create table reconciliations (
  id                     uuid primary key default gen_random_uuid(),
  space_id               uuid not null references spaces(id) on delete cascade,
  account_id             uuid not null references accounts(id),
  statement_date         date not null,
  bank_balance_cents     bigint not null,
  calculated_balance_cents bigint not null,
  difference_cents       bigint generated always as (bank_balance_cents - calculated_balance_cents) stored,
  created_by             uuid references profiles(id),
  created_at             timestamptz not null default now()
);

create table attachments (
  id             uuid primary key default gen_random_uuid(),
  space_id       uuid not null references spaces(id) on delete cascade,
  transaction_id uuid references transactions(id),
  storage_path   text not null,            -- bucket privado, URL temporaria
  mime_type      text,
  size_bytes     bigint,
  created_at     timestamptz not null default now()
);

-- ---------- Auditoria --------------------------------------------------
create table audit_log (
  id         bigserial primary key,
  space_id   uuid,
  table_name text not null,
  row_id     uuid,
  action     text not null,
  old_row    jsonb,
  new_row    jsonb,
  actor      uuid,
  reason     text,
  at         timestamptz not null default now()
);

create or replace function audit_row() returns trigger language plpgsql security definer as $$
begin
  insert into audit_log(space_id, table_name, row_id, action, old_row, new_row, actor)
  values (coalesce((to_jsonb(new)->>'space_id')::uuid, (to_jsonb(old)->>'space_id')::uuid),
          tg_table_name,
          coalesce((to_jsonb(new)->>'id')::uuid, (to_jsonb(old)->>'id')::uuid),
          tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          auth.uid());
  return coalesce(new, old);
end $$;

-- Liquidado nao se apaga: cancela-se ou estorna-se
create or replace function forbid_delete_settled() returns trigger language plpgsql as $$
begin
  if old.status in ('settled','partially_settled','confirmed') then
    raise exception 'Lancamento liquidado nao pode ser apagado: cancele ou estorne.';
  end if;
  return old;
end $$;

create trigger tx_no_delete before delete on transactions
  for each row execute function forbid_delete_settled();

create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger tx_touch before update on transactions
  for each row execute function touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['accounts','categories','credit_cards','invoices','transactions','settlements',
                           'invoice_payments','investments','investment_movements','debts','debt_payments',
                           'budgets','goals','reconciliations']
  loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_row()', 'aud_'||t, t);
  end loop;
end $$;

-- ---------- Seguranca por espaco (RLS) --------------------------------
create or replace function is_member(sid uuid) returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from space_members where space_id = sid and user_id = auth.uid())
$$;
create or replace function can_write(sid uuid) returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from space_members where space_id = sid and user_id = auth.uid() and role in ('admin','editor'))
$$;
create or replace function is_admin(sid uuid) returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from space_members where space_id = sid and user_id = auth.uid() and role = 'admin')
$$;

alter table profiles enable row level security;
create policy profiles_self on profiles for all using (id = auth.uid()) with check (id = auth.uid());

alter table spaces enable row level security;
create policy spaces_sel on spaces for select using (is_member(id));
create policy spaces_ins on spaces for insert with check (owner_id = auth.uid());
create policy spaces_upd on spaces for update using (is_admin(id));

alter table space_members enable row level security;
create policy members_sel on space_members for select using (is_member(space_id));
create policy members_adm on space_members for all using (is_admin(space_id)) with check (is_admin(space_id));

do $$
declare t text;
begin
  foreach t in array array['accounts','categories','credit_cards','invoices','recurrences','transactions',
                           'settlements','invoice_payments','investments','investment_movements','debts',
                           'debt_payments','budgets','goals','goal_contributions','bank_connections',
                           'reconciliations','attachments']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (is_member(space_id))', t||'_sel', t);
    execute format('create policy %I on %I for insert with check (can_write(space_id))', t||'_ins', t);
    execute format('create policy %I on %I for update using (can_write(space_id)) with check (can_write(space_id))', t||'_upd', t);
    execute format('create policy %I on %I for delete using (is_admin(space_id))', t||'_del', t);
  end loop;
end $$;

alter table audit_log enable row level security;
create policy audit_sel on audit_log for select using (space_id is not null and is_admin(space_id));

-- ---------- Visoes de calculo (uma unica fonte de verdade) ------------
-- Movimentos de caixa por conta, com sinal. Previsto NAO entra aqui.
create view v_account_movements as
  select s.space_id, s.account_id, s.settled_on as on_date, s.amount_cents as amount_cents, 'settlement'::text as origin
    from settlements s join transactions t on t.id = s.transaction_id
   where t.status <> 'canceled' and t.kind = 'income'
  union all
  select s.space_id, s.account_id, s.settled_on, -s.amount_cents, 'settlement'
    from settlements s join transactions t on t.id = s.transaction_id
   where t.status <> 'canceled' and t.kind in ('expense','investment_apply')
  union all
  select s.space_id, s.account_id, s.settled_on, s.amount_cents, 'settlement'
    from settlements s join transactions t on t.id = s.transaction_id
   where t.status <> 'canceled' and t.kind = 'investment_redeem'
  union all
  select t.space_id, t.account_id, t.settled_on, -t.amount_cents, 'transfer_out'
    from transactions t where t.kind = 'transfer' and t.status = 'settled'
  union all
  select t.space_id, t.counter_account_id, t.settled_on, t.amount_cents, 'transfer_in'
    from transactions t where t.kind = 'transfer' and t.status = 'settled'
  union all
  select p.space_id, p.account_id, p.paid_on, -p.amount_cents, 'invoice_payment'
    from invoice_payments p
  union all
  select t.space_id, t.account_id, t.settled_on, t.amount_cents, 'adjustment'
    from transactions t where t.kind = 'adjustment' and t.status = 'settled';

create view v_account_balances as
  select a.id as account_id, a.space_id, a.name,
         a.opening_balance_cents
         + coalesce(sum(m.amount_cents) filter (where m.on_date >= a.opening_date and m.on_date <= current_date), 0) as balance_cents
    from accounts a
    left join v_account_movements m on m.account_id = a.id
   group by a.id;

-- Fatura = compras do cartao na fatura + ajuste; restante = total - pagamentos
create view v_invoice_totals as
  select i.id as invoice_id, i.space_id, i.card_id, i.reference_month, i.due_date,
         coalesce(sum(t.amount_cents) filter (where t.status <> 'canceled'), 0) + i.adjustment_cents as total_cents,
         coalesce((select sum(p.amount_cents) from invoice_payments p where p.invoice_id = i.id), 0) as paid_cents
    from invoices i
    left join transactions t on t.invoice_id = i.id
   group by i.id;

-- Resultado por COMPETENCIA: so receitas e despesas de consumo.
-- Transferencias, aplicacoes, resgates e pagamento de fatura ficam de fora.
create view v_result_by_competence as
  select space_id, competence_month,
         sum(amount_cents) filter (where kind = 'income')  as income_cents,
         sum(amount_cents) filter (where kind = 'expense') as expense_cents
    from transactions
   where status <> 'canceled' and kind in ('income','expense')
   group by space_id, competence_month;
