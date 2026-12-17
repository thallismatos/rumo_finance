// Regras financeiras do Prompt Mestre (Partes 29 e 30) com dados sintéticos: não dependem da planilha.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('./harness');

function novo() {
  const A = criarApp({ hoje: '2026-12-14' });
  A.ev(`S.cfg.cartoes=[{id:'c1',nome:'Cartão X',conta:'Banco A',fech:14,venc:20}];
        S.cfg.corte='2026-01-01';S.cfg.ini='2026-01-01';
        S.cfg.si={'Banco A':1000,'Banco B':0};
        S.cfg.ct=[{id:'a',n:'Banco A',tp:'Conta corrente'},{id:'b',n:'Banco B',tp:'Conta corrente'}];calc()`);
  return A;
}
const saldo = (A, c) => A.ev(`saldos()['${c}']`);
const mes = (A, m) => A.ev(`T['${m}']||{r:0,d:0}`);

test('recebimento aumenta o saldo e a receita do mês', () => {
  const A = novo();
  A.ev(`S.rec.push({id:'r1',o:'Salário',v:3000,c:'Banco A',d:'2026-12-05'});calc()`);
  assert.equal(saldo(A, 'Banco A'), 4000);
  assert.equal(mes(A, '2026-12').r, 3000);
});

test('receita futura (prevista) não entra no saldo disponível nem no realizado', () => {
  const A = novo();
  A.ev(`S.rec.push({id:'r2',o:'Venda',v:800,c:'Banco A',d:'2026-12-28'});calc()`);
  assert.equal(saldo(A, 'Banco A'), 1000);
  assert.equal(mes(A, '2026-12').rp, 800);
});

test('transferência move saldo e NÃO é receita nem despesa', () => {
  const A = novo();
  A.ev(`S.cfg.trf=[{id:'t1',o:'Banco A',dn:'Banco B',v:500,d:'2026-12-10'}];calc()`);
  assert.equal(saldo(A, 'Banco A'), 500);
  assert.equal(saldo(A, 'Banco B'), 500);
  assert.equal(mes(A, '2026-12').r, 0);
  assert.equal(mes(A, '2026-12').d, 0);
  assert.equal(A.ev('patNow().contas'), 1000);
});

test('transferência com taxa: taxa vira despesa separada; excluir remove a taxa', () => {
  const A = novo();
  A.campos({ '#f_o': 'Banco A', '#f_dn': 'Banco B', '#f_v': '500', '#f_d': '2026-12-10', '#f_tx': '10', '#f_obs': '' });
  A.ev(`op('trf')`); A.ev('sv()'); A.ev('calc()');
  assert.equal(saldo(A, 'Banco A'), 1000 - 500 - 10);
  assert.equal(mes(A, '2026-12').d, 10);
  const id = A.ev('S.cfg.trf[0].id');
  A.ev(`op('trf','${id}')`); A.ev('form.del=true'); A.ev('dl()'); A.ev('calc()');
  assert.equal(saldo(A, 'Banco A'), 1000);
  assert.equal(A.ev(`S.desp.some(x=>x.id==='fee${id}')`), false);
});

test('origem igual ao destino é bloqueada', () => {
  const A = novo();
  A.campos({ '#f_o': 'Banco A', '#f_dn': 'Banco A', '#f_v': '10', '#f_d': '2026-12-10', '#f_tx': '', '#f_obs': '' });
  A.ev(`op('trf')`); A.ev('sv()');
  assert.match(A.ev('form.e'), /diferentes/);
});

test('compra no cartão: despesa na competência, fatura certa, conta intacta', () => {
  const A = novo();
  A.ev(`S.desp.push({id:'d1',t:'Compras',v:300,c:'Banco A',f:'Crédito',d:'2026-12-20'});calc()`);
  const f = A.ev('fats(S.cfg.cartoes[0])');
  assert.equal(f.length, 1);
  assert.equal(f[0].m, '2027-01');          // comprou depois do fechamento (dia 14)
  assert.equal(f[0].v, '2027-01-20');       // vencimento
  assert.equal(f[0].tot, 300);
  assert.equal(saldo(A, 'Banco A'), 1000);  // dinheiro não saiu da conta
  assert.equal(mes(A, '2027-01').d, 300);   // despesa reconhecida na competência da fatura
});

test('pagamento parcial de fatura baixa a conta, reduz o saldo da fatura e NÃO vira despesa', () => {
  const A = novo();
  A.ev(`S.desp.push({id:'d1',t:'Compras',v:300,c:'Banco A',f:'Crédito',d:'2026-12-20'});
        S.cfg.pgl=[{id:'p1',c:'c1',m:'2027-01',v:100,d:'2026-12-12'}];calc()`);
  const f = A.ev('fats(S.cfg.cartoes[0])[0]');
  assert.equal(f.pend, 200);
  assert.equal(f.s, 'Parcial');
  assert.equal(saldo(A, 'Banco A'), 900);
  assert.equal(mes(A, '2027-01').d, 300);
  assert.equal(mes(A, '2026-12').d, 0);
});

test('parcelas somam exatamente o total, em centavos', () => {
  const A = novo();
  const v = A.ev(`parts({v:100,p:3,d:'2026-12-01',f:'Pix',c:'Banco A'}).map(q=>q.v)`);
  assert.deepEqual(v, [33.34, 33.33, 33.33]);
  assert.equal(Math.round(v.reduce((a, b) => a + b, 0) * 100), 10000);
});

test('resgate parcial: conta recebe o valor, carteira cai o mesmo, patrimônio fica igual', () => {
  const A = novo();
  A.ev(`S.inv.push({id:'i1',n:'CDB',v:1000,c:'Banco A',d:'2026-06-01',idx:'% CDI',tx:1,venc:'2027-06-01'});calc()`);
  const antes = A.ev('patNow()');
  const sA = saldo(A, 'Banco A');
  A.campos({ '#f_v': '400', '#f_d': '2026-12-14' });
  A.ev(`rsg('i1')`); A.ev('rsgSave()'); A.ev('calc()');
  assert.equal(A.ev('S.inv.length'), 2);
  assert.equal(A.ev(`S.inv.find(x=>x.id==='i1').v`), 600);
  assert.ok(Math.abs(saldo(A, 'Banco A') - sA - 400) < 0.005);
  assert.ok(Math.abs(A.ev('patNow().tot') - antes.tot) < 0.005);
});

test('resgate com data futura ou valor acima do aplicado é recusado', () => {
  const A = novo();
  A.ev(`S.inv.push({id:'i1',n:'CDB',v:1000,c:'Banco A',d:'2026-06-01',idx:'% CDI',tx:1});calc()`);
  A.campos({ '#f_v': '100', '#f_d': '2026-12-30' }); A.ev(`rsg('i1')`); A.ev('rsgSave()');
  assert.match(A.ev('form.e'), /futura/);
  A.campos({ '#f_v': '5000', '#f_d': '2026-12-14' }); A.ev(`rsg('i1')`); A.ev('rsgSave()');
  assert.match(A.ev('form.e'), /passa do/);
});

test('cancelar tira do cálculo e guarda no histórico; restaurar devolve', () => {
  const A = novo();
  A.ev(`S.desp.push({id:'d2',t:'Mercado',v:50,c:'Banco A',f:'Pix',d:'2026-12-10'});calc()`);
  assert.equal(mes(A, '2026-12').d, 50);
  A.ev(`op('desp','d2')`); A.ev('cnl()'); A.ev('calc()');
  assert.equal(mes(A, '2026-12').d, 0);
  assert.equal(A.ev('S.cfg.can.length'), 1);
  A.ev(`rst('d2')`); A.ev('calc()');
  assert.equal(mes(A, '2026-12').d, 50);
  assert.deepEqual(A.ev('S.cfg.log.map(x=>x.a).reverse()'), ['cancelou', 'restaurou']);
});

test('renomear/juntar contas leva lançamentos, cartões e saldo inicial', () => {
  const A = novo();
  A.ev(`S.rec.push({id:'r1',o:'X',v:10,c:'Banco B',d:'2026-12-01'});S.cfg.si['Banco B']=200;calc()`);
  A.ev(`rnC('Banco B','Banco A')`); A.ev('calc()');
  assert.equal(A.ev(`S.rec[0].c`), 'Banco A');
  assert.equal(A.ev('S.cfg.si["Banco A"]'), 1200);
});

test('extrato fecha com o saldo e a conciliação aponta a diferença', () => {
  const A = novo();
  A.ev(`S.rec.push({id:'r1',o:'Salário',v:3000,c:'Banco A',d:'2026-12-05'});calc()`);
  const soma = A.ev(`movs().filter(m=>m.c==='Banco A').reduce((a,m)=>a+m.v,0)`);
  assert.equal(1000 + soma, saldo(A, 'Banco A'));
  A.ev(`exc='Banco A';bkc('4037,50')`);
  assert.match(A.ev('vext()'), /37,50/);
});

test('realizado e previsto: o app mostra só o realizado por padrão', () => {
  const A = novo();
  A.ev(`S.rec.push({id:'r1',o:'A',v:100,c:'Banco A',d:'2026-12-10'},{id:'r2',o:'B',v:900,c:'Banco A',d:'2026-12-28'});calc();ym='2026-12'`);
  assert.match(A.ev('vtx()'), /\+R\$\s100,00/);
  A.ev('incP=true');
  assert.match(A.ev('vtx()'), /\+R\$\s1\.000,00/);
});

test('recebimento parcial: venda de 2.500 com 1.000 + 800 recebidos -> recebido 1.800, a receber 700', () => {
  const A = novo();
  A.ev(`S.rec.push({id:'v1',o:'Venda',v:2500,c:'Banco A',d:'2026-12-01',lq:[{v:1000,d:'2026-12-03'},{v:800,d:'2026-12-10'}]});calc()`);
  assert.equal(saldo(A, 'Banco A'), 1000 + 1800);          // só o recebido entra no caixa
  const t = mes(A, '2026-12');
  assert.equal(t.r, 2500);                                  // competência: valor contratado
  assert.equal(t.rp, 700);                                  // a receber
  assert.equal(A.ev(`RX.filter(x=>x.pend).reduce((a,x)=>a+x.v,0)`), 700);
  // quitar o restante hoje
  A.ev(`lqk='rec';lqid='v1';lqq();calc()`);
  assert.equal(saldo(A, 'Banco A'), 1000 + 2500);
  assert.equal(mes(A, '2026-12').rp || 0, 0);
});

test('pagamento parcial de despesa: 1.000 com 400 pagos -> conta -400, a pagar 600', () => {
  const A = novo();
  A.ev(`S.desp.push({id:'p9',t:'Serviços',det:'Fornecedor',v:1000,c:'Banco A',f:'Pix',d:'2026-12-05',lq:[{v:400,d:'2026-12-06'}]});calc()`);
  assert.equal(saldo(A, 'Banco A'), 600);
  const t = mes(A, '2026-12');
  assert.equal(t.d, 1000);          // despesa reconhecida por inteiro na competência
  assert.equal(t.dp, 600);          // a pagar
  const itens = A.ev(`E.filter(e=>e.id==='p9').map(e=>[e.v,e.pv])`);
  assert.deepEqual(itens, [[400, false], [600, true]]);
});

test('lançamento sem controle parcial mantém o comportamento de sempre', () => {
  const A = novo();
  A.ev(`S.desp.push({id:'p1',t:'Mercado',v:80,c:'Banco A',f:'Pix',d:'2026-12-05'});calc()`);
  assert.equal(saldo(A, 'Banco A'), 920);
  assert.equal(mes(A, '2026-12').dp || 0, 0);
});
