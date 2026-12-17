// Prova de migração: o app precisa reproduzir a planilha V22 centavo a centavo.
// Coloque Financeiro_V22.xlsx na raiz do projeto (ou use RUMO_XLSX=caminho) e rode: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { criarApp, importarPlanilha } = require('./harness');

const arq = process.env.RUMO_XLSX || path.join(__dirname, '..', 'Financeiro_V22.xlsx');
const skip = !fs.existsSync(arq) && 'coloque Financeiro_V22.xlsx na raiz do projeto (ou defina RUMO_XLSX)';

test('receitas e despesas dos 132 meses batem com a aba Calc da planilha', { skip }, async () => {
  const A = criarApp({ hoje: '2026-12-14' });
  await importarPlanilha(A, arq);
  A.ev('calc()');
  const wb = XLSX.read(fs.readFileSync(arq), { cellDates: true });
  const calc = wb.Sheets['Calc'];
  const num = (c) => (c && typeof c.v === 'number' ? c.v : 0);
  const T = A.ev('T');
  let meses = 0; const ruins = [];
  for (let r = 17; r <= 148; r++) {
    const c = calc['A' + r];
    if (!c || !(c.v instanceof Date)) continue;
    meses++;
    const m = new Date(c.v.getTime() + 43200000).toISOString().slice(0, 7);
    const a = T[m] || { r: 0, d: 0 };
    const rec = num(calc['O' + r]) + num(calc['P' + r]);
    const desp = num(calc['M' + r]) + num(calc['N' + r]);
    if (Math.abs(a.r - rec) > 0.01 || Math.abs(a.d - desp) > 0.01) ruins.push(m);
  }
  assert.equal(meses, 132);
  assert.deepEqual(ruins, [], 'meses divergentes: ' + ruins.join(', '));
  A.restaurarData();
});

test('os 28 investimentos batem (valor atual e resgatado, com IR e índices)', { skip }, async () => {
  const A = criarApp({ hoje: '2026-12-14' });
  await importarPlanilha(A, arq);
  A.ev('calc()');
  const wb = XLSX.read(fs.readFileSync(arq), { cellDates: true });
  const ws = wb.Sheets['Investimentos'];
  const num = (c) => (c && typeof c.v === 'number' ? c.v : 0);
  const S = A.ev('S.inv');
  const linhas = [];
  for (let r = 6; r <= 40; r++) if (ws['A' + r] && ws['A' + r].v) linhas.push(r);
  assert.equal(linhas.length, 28);
  assert.equal(S.length, 28);
  let total = 0; const ruins = [];
  linhas.forEach((r, i) => {
    const x = S[i];
    const re = x.res || (x.venc && x.venc <= '2026-12-14' ? x.venc : '');
    const atual = re ? 0 : A.ev(`vat(S.inv[${i}])`);
    const resg = re ? A.ev(`inv$(S.inv[${i}],'${re}').val`) : 0;
    total += atual;
    if (Math.abs(atual - num(ws['W' + r])) > 0.01 || Math.abs(resg - num(ws['X' + r])) > 0.01) ruins.push(x.n + ' (linha ' + r + ')');
  });
  assert.deepEqual(ruins, []);
  assert.ok(Math.abs(total - 30242.63) < 0.01, 'total ativo ' + total.toFixed(2));
  A.restaurarData();
});
