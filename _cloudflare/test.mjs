import { Miniflare } from 'miniflare';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const file = name => readFileSync(new URL(name, root), 'utf8');
const config = JSON.parse(file('_cloudflare/wrangler.jsonc'));
const base = 'https://svb-brueckers.de';
const sitemap = Array.from(file('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g), m => m[1]);
const pages = new Map([...sitemap, base+'/such-api/', base+'/ueber-mich/'].map(url => {
  const path = new URL(url).pathname;
  return [path, file(path.slice(1)+'index.html')];
}));
const catalog = '/.well-known/api-catalog';
const md = { Accept:'text/markdown' };
const link = '</main.css>; rel="preload"; as="style"';
const opt = { modules:true, compatibilityDate:config.compatibility_date,
  scriptPath:fileURLToPath(new URL(config.main,import.meta.url)),
  async outboundService(req) {
    const {pathname,search} = new URL(req.url);
    const headers = { 'Content-Type':'text/html; charset=utf-8', 'Vary':'Accept-Encoding', 'Link':link, 'ETag':'"origin"' };
    if (pathname === catalog) headers['Content-Type'] = 'application/octet-stream';
    if (search === '?private') headers['Cache-Control'] = 'private';
    if (search === '?challenge') headers['cf-mitigated'] = 'challenge';
    if (search === '?cookie') headers['Set-Cookie'] = 'example=1';
    if (req.headers.has('If-None-Match')) return new Response(null,{status:304, headers});
    if (pathname === '/ratgeber/nicht-da/') return new Response('Seite fehlt',{status:404});
    const body = pathname === catalog ? file(catalog.slice(1)) : (pages.get(pathname) || 'Original');
    const served = search === '?protected' ? body.replace('</body>',
      '<a href="/cdn-cgi/l/email-protection#example"><span class="__cf_email__">[email protected]</span></a></body>') : body;
    return new Response(req.method === 'HEAD' ? null : served, {headers});
  }
};
const mf = new Miniflare(opt);
const get = (path, headers = {}, method = 'GET') => mf.dispatchFetch(base+path, {headers,method});
try {
  for (const [path, original] of pages) {
    assert.ok(config.routes.some(({pattern:p})=>p.endsWith('*') ? (base+path).startsWith(p.slice(0,-1)) : base+path === p),path);
    const html = await get(path,{Accept:'text/html, */*;q=0.8'});
    assert.equal(html.status,200);
    assert.equal(await html.text(),original,path);
    assert.match(html.headers.get('Vary'),/Accept-Encoding, Accept/);
    const result = await get(path, md);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('Content-Type'),/^text\/markdown/,path);
    assert.equal(result.headers.get('Cache-Control'),'private, no-store');
    assert.equal(result.headers.get('ETag'), null);
    const text = await result.text();
    if (path === '/ueber-mich/') {
      assert.match(text, /GTÜ Gesellschaft für Technische Überwachung/);
      assert.match(text, /Eigenes Ingenieur- und Sachverständigenbüro/);
      assert.match(text, /^- 2002–2004$/m);
      assert.doesNotMatch(text, /^-\s*$/m);
      for (const content of [original, text]) {
        assert.doesNotMatch(content, /Fluidsimulation|Seit November 2026/);
        assert.doesNotMatch(content, /Was meine Kunden sagen|Weitere Erfahrungen ansehen|Google-Bewertung/);
      }
      assert.match(original, /name="robots" content="noindex,follow"/);
      for (const response of [html, result]) assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, follow');
    }
    assert.match(text,/^# .+/m,path);
    assert.doesNotMatch(text,/<!doctype|<!--|<\/?(?:html|script|form|head|style|input|svg|iframe)\b|googletagmanager|dataLayer|formspree|\uFFFD/i,path);
    if (path === '/') {
      for (const rel of ['api-catalog','service-doc','service-desc','describedby']) {
        for (const response of [html, result]) assert.ok(response.headers.get('Link').includes('rel="'+rel+'"'));
      }
      assert.ok(html.headers.get('Link').includes(link));
      assert.match(text,/Stuttgart/);
      assert.match(text,/Bastian Brückers/);
    }
    if (path === '/faq/') assert.match(text,/Wer übernimmt die Kosten[^]*?gegnerische Haftpflichtversicherung/);
    if (path.includes('/130-prozent-rechner/')) {
      assert.match(text,/Interaktiven Kostenrechner/);
      assert.doesNotMatch(text,/Ihr Ergebnis|70,0 %/);
    }
  }
  for (const accept of ['*/*','text/markdown;q=0','text/markdown;q=0.1, text/html','text/markdownx']) {
    const normal = await get('/',{Accept:accept});
    assert.equal(await normal.text(),pages.get('/'));
  }
  for (const path of ['/?private','/?challenge','/?cookie']) assert.equal(await (await get(path,md)).text(),pages.get('/'));
  for (const path of ['/statistik/','/.well-known/search?q=Test','/robots.txt','/js/main.js','/auth.md']) {
    const untouched = await get(path, md);
    assert.equal(await untouched.text(),'Original');
    assert.equal(untouched.headers.get('Link'),link);
  }
  const protectedMd = await (await get('/?protected',md)).text();
  assert.match(protectedMd,/Über das Kontaktformular schreiben/);
  assert.doesNotMatch(protectedMd,/email protected|email-protection/);
  const conditional = {'If-None-Match':'"origin"'};
  assert.equal((await get('/',conditional)).status,304);
  assert.match((await get('/',{...md,...conditional})).headers.get('Content-Type'),/^text\/markdown/);
  assert.equal((await get('/ratgeber/nicht-da/',md)).status,404);
  assert.equal(await (await get('/',md,'POST')).text(),pages.get('/'));
  assert.match((await get('/',md,'HEAD')).headers.get('Content-Type'),/^text\/markdown/);
  for (const method of ['GET','HEAD']) {
    const resp = await get(catalog,{},method);
    assert.equal(resp.status,200);
    assert.equal(resp.headers.get('Content-Type').split(';')[0],'application/linkset+json');
    if (method === 'GET') assert.equal(await resp.text(),file(catalog.slice(1)));
  }
  console.log('OK: '+pages.size+' pages (HTML + Markdown), catalog, Link, Vary, cache and passthrough.');
} finally { await mf.dispose(); }
