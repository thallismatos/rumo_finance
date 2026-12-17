// Defesa contra XSS: texto digitado/importado nunca pode virar HTML ou script executável.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('./harness');

const PAYLOADS = ['<img src=x onerror=alert(1)>', '"><script>alert(1)</script>', "'); alert(1); ('"];

function appComDadosHostis(p) {
  const A = criarApp({ hoje: '2026-12-14' });
  A.ev(`S.cfg.nome=${JSON.stringify(p)};S.cfg.ini='2026-01-01';S.cfg.si={};
    S.cfg.ct=[{id:'a',n:${JSON.stringify(p)},tp:'Conta corrente'}];
    S.cfg.cat=[[${JSON.stringify(p)},'Essencial',100]];
    S.cfg.obj=[{id:'o1',n:${JSON.stringify(p)},v:100,a:10}];
    S.cfg.cartoes=[{id:'c1',nome:${JSON.stringify(p)},conta:${JSON.stringify(p)},fech:10,venc:20}];
    S.cfg.trf=[{id:'t1',o:${JSON.stringify(p)},dn:'Z',v:5,d:'2026-12-02'}];
    S.rec=[{id:'r1',o:${JSON.stringify(p)},v:50,c:${JSON.stringify(p)},d:'2026-12-02',obs:${JSON.stringify(p)}}];
    S.desp=[{id:'d1',t:${JSON.stringify(p)},det:${JSON.stringify(p)},v:20,c:${JSON.stringify(p)},f:'Pix',d:'2026-12-03',tg:${JSON.stringify(p)},obs:${JSON.stringify(p)}}];
    S.inv=[{id:'i1',n:${JSON.stringify(p)},v:100,c:${JSON.stringify(p)},d:'2026-06-01',idx:'% CDI',tx:1}];
    S.div=[{id:'v1',p:${JSON.stringify(p)},dir:'Devo',mv:'Empréstimo',v:30}];
    ym='2026-12';calc()`);
  return A;
}
const TELAS = ['vhome','vtx','vk','vcal','vpj','vlog','vcan','vorc','vrel','vcta','vct','vmais','vi','vdv','vtg','vpar','vrcr','vob','vpf','vcd','vext','vind','vliq'];

for (const p of PAYLOADS) {
  test('nenhuma tela deixa passar HTML/script digitado: ' + p.slice(0, 18), () => {
    const A = appComDadosHostis(p);
    A.ev(`exc=${JSON.stringify(p)};ivd='i1';cci=0;lqk='rec';lqid='r1'`);
    for (const t of TELAS) {
      let html = '';
      try { html = A.ev(`${t}()`); } catch (e) { continue; }
      assert.ok(!/<img src=x/i.test(html), t + ' deixou passar <img>');
      assert.ok(!/<script>alert/i.test(html), t + ' deixou passar <script>');
      // o navegador decodifica entidades antes de rodar o JS de um onclick: decodifica e procura código injetado
      for (const m of html.matchAll(/\bon[a-z]+="([^"]*)"/g)) {
        const js = m[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        assert.ok(!/alert\(/.test(js), t + ' injetou código num manipulador de evento: ' + js.slice(0, 60));
      }
    }
  });
}

test('ids vindos de um backup hostil não viram código nos atributos onclick', () => {
  const A = criarApp({ hoje: '2026-12-14' });
  A.ev(`S.desp=[{id:"x');alert(1);//",t:'T',det:'D',v:1,c:'A',f:'Pix',d:'2026-12-03'}];S.rec=[{id:"y');alert(2);//",o:'R',v:1,c:'A',d:'2026-12-03'}];ym='2026-12';calc()`);
  A.ev('limpaIds();calc()'); // acontece ao carregar e ao restaurar um backup (antes de desenhar)
  assert.match(A.ev('S.desp[0].id'), /^[A-Za-z0-9_-]+$/);
  const html = A.ev('vtx()') + A.ev('vhome()');
  assert.ok(!/onclick="[^"]*\);alert\(/.test(html), 'id injetou código em onclick');
});
