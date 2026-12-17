// Carrega a lógica do Rumo (o <script> do index.html) dentro do Node, sem navegador.
// A.ev('expressão') avalia qualquer coisa no escopo do app (S, saldos(), fats(c), ...).
const fs = require('fs');
const path = require('path');

function criarApp({ hoje = '2026-12-14' } = {}) {
  const RD = Date;
  global.Date = class extends RD {
    constructor(...a) { if (a.length) super(...a); else super(hoje + 'T12:00:00'); }
    static now() { return new RD(hoje + 'T12:00:00').getTime(); }
  };
  global.XLSX = require('xlsx');
  global.__campos = {};
  const el = (v = '') => ({ innerHTML: '', textContent: '', value: v, style: {} });
  global.document = {
    querySelector: (q) => el(global.__campos[q] ?? ''),
    documentElement: { setAttribute() {} },
  };
  global.window = {};
  const mem = {};
  global.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  global.claude = { use: async () => null };

  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  let js = html.match(/<script>([\s\S]*)<\/script>/)[1];
  js = js.replace('(async()=>{render();', '(async()=>{return;'); // não inicia a tela
  const f = new Function('XLSX', 'document', 'window', 'localStorage',
    js + '\nloaded=true;return {ev:(c)=>eval(c)};');
  const A = f(global.XLSX, global.document, global.window, global.localStorage);
  A.campos = (o) => { global.__campos = o; };
  A.restaurarData = () => { global.Date = RD; };
  return A;
}

async function importarPlanilha(A, caminho) {
  const buf = fs.readFileSync(caminho);
  global.__buf = buf;
  await A.ev("imp({target:{files:[{arrayBuffer:async()=>global.__buf}]}})");
}

module.exports = { criarApp, importarPlanilha };
