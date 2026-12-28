// Cloudflare Worker for GitHub Pages. No secrets, storage or AI binding required.
const ORIGIN = 'https://svb-brueckers.de';
const CATALOG = '/.well-known/api-catalog';
const SEARCH = '/.well-known/search';
const SIGNAL = 'search=yes, ai-input=yes, ai-train=no';
const LINKS = [
  '<' + CATALOG + '>; rel="api-catalog"; type="application/linkset+json"',
  '</such-api/openapi.json>; rel="service-desc"; anchor="' + SEARCH + '"; type="application/json"',
  '</such-api/>; rel="service-doc"; anchor="' + SEARCH + '"; type="text/html"; hreflang="de"',
  '</website.json>; rel="describedby"; type="application/json"'
].join(', ');

// Limit negotiation to static public information. No statistics, files or form submissions.
const PAGE = /^\/(?:(?:leistungen|ihre-vorteile|so-funktioniert-es|erfahrungen|faq|ueber-mich|such-api)\/|(?:beispielgutachten|ratgeber)\/(?:[A-Za-z0-9_-]+\/)?)?(?:index\.html)?$/;

function wantsMarkdown(accept) {
  let md = 0, html = 0;
  for (const item of (accept || '').toLowerCase().split(',')) {
    const [mime, ...params] = item.trim().split(/\s*;\s*/);
    const q = Number(params.find(s => s.startsWith('q='))?.slice(2) ?? 1);
    if (!(q >= 0 && q <= 1)) continue;
    if (mime === 'text/markdown') md = Math.max(md, q);
    if (mime === 'text/html') html = Math.max(html, q);
  }
  return md > 0 && md >= html;
}

function safeLink(href, base) {
  if (!href) return '';
  try {
    const link = new URL(href.replaceAll('&amp;', '&'), base);
    if (!['https:', 'http:', 'tel:', 'mailto:'].includes(link.protocol)) return '';
    return link.href.replaceAll('(', '%28').replaceAll(')', '%29');
  } catch { return ''; }
}

const skip = new Set(['head','script','style','template','svg','noscript','iframe','form','nav','video']);
const block = new Set(['div','p','section','article','aside','figure','figcaption','ul','ol','details','dl','tr','blockquote','address','pre']);
const ignoreClass = /(?:^|\s)(?:header|footer|consent-banner|cookie-banner|whatsapp-fab|hero-main-cta-mobile|hero-mobile-only|map-consent|hero-cost-badge|map-container|skip-link)(?:\s|$)/;
async function markdown(response, path) {
  const page = ORIGIN + path;
  const html = new HTMLRewriter().on('*', {
    element(el) {
      const tag = el.tagName;
      const cls = el.getAttribute('class') || '';
      // The email protection page needs JavaScript. Keep the address protected.
      if (tag === 'a' && el.getAttribute('href')?.startsWith('/cdn-cgi/l/email-protection')) {
        return void el.replace('[Über das Kontaktformular schreiben](' + ORIGIN + '/#kontakt)');
      }
      if (el.hasAttribute('data-130-calculator')) {
        return void el.replace('\n\n[Interaktiven Kostenrechner im Browser öffnen](' + page + ')\n\n');
      }
      if (skip.has(tag) || ignoreClass.test(cls) || el.getAttribute('aria-hidden') === 'true' ||
          (el.hasAttribute('hidden') && !cls.split(/\s+/).includes('faq-panel')) ||
          (tag === 'button' && !cls.includes('faq-trigger'))) return void el.remove();
      if (/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag)) {
        if (tag === 'br') return void el.replace('\n');
        if (tag === 'img' && el.getAttribute('alt')) return void el.replace(' ' + el.getAttribute('alt') + ' ');
        return void el.remove();
      }
      let start = '', end = '';
      if (/^h[1-6]$/.test(tag)) { start = '\n\n' + '#'.repeat(+tag[1]) + ' '; end = '\n\n'; }
      else if (tag === 'li') { start = '\n- '; end = '\n'; }
      else if (tag === 'summary' || tag === 'dt') { start = '\n\n**'; end = '**\n\n'; }
      else if (tag === 'th' || tag === 'td') end = ' | ';
      else if (block.has(tag)) start = end = '\n\n';
      else if (tag === 'a') {
        const url = safeLink(el.getAttribute('href'), page);
        if (url) { start = '['; end = '](' + url + ')'; }
      }
      if (start) el.before(start);
      if (end) el.after(end);
      el.removeAndKeepContent();
    }
  }).onDocument({
    comments(c) { c.remove(); },
    text(t) { if (t.text) t.replace(t.text.replace(/\s+/g,' '), {html:true}); }
  });
  const body = (await html.transform(response).text())
    .replace(/^\s*<!DOCTYPE[^>]*>/i,"").replace(/&nbsp;|&#160;/g,' ').replaceAll('&amp;', '&').replaceAll('&quot;', '"')
    .replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n')
    .replace(/\n\n- /g,'\n- ')
    .replace(/\[([^\[\]]*)\]\(([^)]+)\)/g, (_, label, url) => {
      const text = label.trim();
      if (!text) return '';
      // Keep linked cards with multiple paragraphs readable as blocks.
      if (text.includes('\n\n')) return '\n\n' + text + '\n\n[Zur Seite](' + url + ')\n\n';
      return '[' + text + '](' + url + ')';
    }).replace(/\n[ \n]+\n/g, '\n\n').trim();
  if (!/^# /m.test(body)) throw new Error('No page heading');
  return ['---', 'url: "' + page + '"', 'agent:',
    '  instructions: "Öffentliche Seiten durchsuchen. Keine persönlichen Daten als Suchbegriffe verwenden."',
    '  endpoint: "' + ORIGIN + SEARCH + '?q={query}"', '  method: "GET"',
    '  documentation: "' + ORIGIN + '/such-api/"', '---', '', body, ''].join('\n');
}

export default {
  async fetch(request, env, ctx) {
    ctx.passThroughOnException();
    const url = new URL(request.url);
    const path = url.pathname;
    if (url.origin !== ORIGIN || !['GET','HEAD'].includes(request.method) ||
        (path !== CATALOG && !PAGE.test(path)) || request.headers.has('Authorization') ||
        request.headers.has('Range')) return fetch(request);
    const convert = path !== CATALOG && wantsMarkdown(request.headers.get('Accept'));
    const req = new Request(request);
    if (convert) {
      req.headers.set('Accept','text/html');
      req.headers.delete('If-None-Match');
      req.headers.delete('If-Modified-Since');
    }
    const original = await fetch(req);
    if (original.headers.has('cf-mitigated') || (original.status !== 200 && original.status !== 304)) return original;
    const headers = new Headers(original.headers);
    if (path.startsWith('/ueber-mich/')) headers.set('X-Robots-Tag', 'noindex, follow');
    if (path === CATALOG) {
      if (original.status === 304) return original;
      if (/text\/html/i.test(headers.get('content-type'))) return original;
      headers.set('Content-Type','application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"');
      headers.delete('Content-Disposition');
      return new Response(original.body, {headers});
    }
    if (original.status === 200 && !/^text\/html\b/i.test(headers.get('Content-Type'))) return original;
    if (path === '/' || path === '/index.html') headers.append('Link', LINKS);
    if (!/(^|,)\s*(accept|\*)\s*(,|$)/i.test(headers.get('Vary') || '')) headers.append('Vary','Accept');
    if (!headers.has('Content-Signal')) headers.set('Content-Signal', SIGNAL);
    if (original.status === 304) return new Response(null, {status:304, headers});
    if (convert && !headers.has('Set-Cookie') && !/private|no-store|no-transform/i.test(headers.get('Cache-Control') || '') &&
        Number(headers.get('Content-Length') || 0) < 512000) {
      try {
        const body = request.method === 'HEAD' ? null : await markdown(original.clone(), path);
        for (const key of ['Content-Encoding','Content-Length','Content-Range','Accept-Ranges','ETag','Last-Modified','Content-Digest','Content-MD5','Digest']) headers.delete(key);
        headers.set('Content-Type','text/markdown; charset=utf-8');
        headers.set('Cache-Control','private, no-store');
        return new Response(body, {headers});
      } catch { /* If conversion fails, keep the original page accessible. */ }
    }
    return new Response(original.body, {headers});
  }
};
