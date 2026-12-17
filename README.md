# Rumo: gestão financeira pessoal

Aplicativo web de um único arquivo (`index.html`) com toda a lógica validada contra a planilha
`Financeiro_V22.xlsx`: receitas, despesas, cartões e faturas, transferências, investimentos com IR,
dívidas, orçamento, metas, calendário, projeções, relatório, extrato com conciliação e histórico.

## Abrir no VS Code (2 minutos)

1. Abra esta pasta no VS Code.
2. Instale a extensão **Live Server** e clique em *Go Live*, ou rode `npm start`, ou simplesmente abra o `index.html` no navegador.
3. Em **Mais → Importar e exportar**, importe a `Financeiro_V22.xlsx` (ela substitui os dados do app).

Fora do Claude, os dados ficam no **localStorage do navegador** (só naquele navegador). O arquivo
`local-shim.js` faz os downloads (backup JSON, CSV, Excel) funcionarem. Faça backup com frequência.

## Testes

```bash
npm install
# coloque Financeiro_V22.xlsx na raiz (ou RUMO_XLSX=caminho/arquivo.xlsx)
npm test
```

23 testes: 17 de regras financeiras com dados sintéticos (transferência, cartão, fatura parcial, parcelas em
centavos, recebimento e pagamento parcial, resgate parcial, cancelamento, conciliação, realizado x previsto...),
4 de segurança (XSS em todas as telas e ids hostis de backup) e 2 de regressão contra a planilha
(132 meses de receitas e despesas e os 28 investimentos, com data fixa em 14/12/2026).
**Regra de ouro: rode `npm test` antes e depois de qualquer mudança.**

## Mapa do código (`index.html`, bloco `<script>`)

| Peça | Função principal |
|---|---|
| Cálculo central | `calc()` monta `E` (despesas expandidas por parcela e fatura) e `T` (totais por mês) |
| Caixa por conta | `movs()` e `saldos()` (extrato e saldo vêm da mesma lista) |
| Cartões | `start()` (mês da fatura), `fats(c)` (faturas, pagamentos, ajuste, status) |
| Investimentos | `mkIX()`, `acm()`, `inv$(x, data)` (rendimento, IR, valor líquido) |
| Patrimônio | `patNow()` (única fonte do patrimônio) |
| Projeção | `prj(cenário)` e `vpj()` |
| Telas | funções `v...()` (`vhome`, `vtx`, `vk`, `vcal`...), `render()` e `V = {...}` |
| Formulários | `FD` (campos), `op()`, `sv()`, `dl()`, `cnl()` |
| Persistência | `ps(k)` e `ld()`: localStorage aqui; banco do Claude lá |

Para o assistente de IA do VS Code: leia `docs/REGRAS.md` antes de alterar cálculos.

## Limitações conhecidas (e por que existe a v2)

- Um usuário, sem login; dados no navegador (aqui) ou na conta Claude (lá).
- Valores em número decimal (a divisão das parcelas já é feita em centavos); a v2 usa centavos inteiros no banco.
- Índices CDI e IPCA vêm da planilha e são digitados à mão; a v2 busca no Banco Central.
- Sem Open Finance, apps nativos, notificações push, anexos, vários espaços, estorno, subcategorias e dinheiro de terceiros.
- **Dependência com vulnerabilidade conhecida:** o app lê planilhas com SheetJS 0.18.5 (cdnjs), que tem 2 avisos de severidade alta
  (prototype pollution e ReDoS; `npm audit` confirma, sem correção no npm). O risco é baixo enquanto você só importar arquivos seus.
  No VS Code, troque pela versão 0.20.2 ou superior, distribuída pelo site da SheetJS (docs.sheetjs.com), e carregue localmente.

## Próximo passo: v2

`v2/schema.sql` é o modelo relacional completo (PostgreSQL/Supabase, com permissões por espaço e auditoria).
O documento *Rumo v2 — Pacote de arquitetura* traz arquitetura, fluxos, fórmulas, custos, cronograma
e os 15 testes de aceitação. Os testes desta pasta já viram a prova de migração da v2.
