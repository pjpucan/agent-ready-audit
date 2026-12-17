// Agent-ready audit: serves the UI and a small fetch proxy for product pages on any public site.
import page from './index.html';

const MAX = 3 * 1024 * 1024; // 3 MB per response
const UA = 'Mozilla/5.0 (compatible; AgentReadyAudit/1.0)';
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

// Private, link-local and reserved hostnames are refused, so this can only reach public sites.
const PRIVATE = /^(localhost|.*\.(local|localhost|internal|lan|home|corp|test|invalid))$/i;

function check(raw) {
  let u;
  try { u = new URL(raw); } catch { return 'Not a valid URL.'; }
  if (!/^https?:$/.test(u.protocol)) return 'Only http and https URLs are allowed.';
  if (u.username || u.password) return 'URLs with a username or password are not allowed.';
  if (u.port && u.port !== '80' && u.port !== '443') return 'Only standard web ports are allowed.';
  const h = u.hostname;
  if (PRIVATE.test(h) || !h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return 'Use the site\'s public domain name.';
  return u;
}

async function grab(url, accept) {
  let r = await fetch(url, { headers: { 'user-agent': UA, accept }, redirect: 'manual', cf: { cacheTtl: 300 } });
  // Follow up to 5 redirects, re-checking each hop so a public URL can't bounce to a private one
  for (let i = 0; i < 5 && r.status >= 300 && r.status < 400 && r.headers.get('location'); i++) {
    const next = check(new URL(r.headers.get('location'), url).href);
    if (typeof next === 'string') return { status: 400, body: '' };
    url = next;
    r = await fetch(url, { headers: { 'user-agent': UA, accept }, redirect: 'manual', cf: { cacheTtl: 300 } });
  }
  if (!r.ok) return { status: r.status, body: '' };
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX) return { status: 413, body: '' };
  const reader = r.body.getReader();
  const chunks = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > MAX) { reader.cancel(); return { status: 413, body: '' }; }
    chunks.push(value);
  }
  const buf = new Uint8Array(n); let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  return { status: r.status, body: new TextDecoder().decode(buf), type: r.headers.get('content-type') || '' };
}

export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/api/health') return json({ ok: true });
    if (url.pathname === '/api/fetch') {
      const target = check(url.searchParams.get('url') || '');
      if (typeof target === 'string') return json({ error: target }, 400);
      target.hash = ''; target.search = '';
      // Shopify product pages also expose /products/<handle>.json; try it only for those paths
      const shopifyPath = /\/products\/[^/]+\/?$/.test(target.pathname);
      const jsonUrl = new URL(target); jsonUrl.pathname = jsonUrl.pathname.replace(/\/$/, '').replace(/\.json$/, '') + '.json';
      const [p, j] = await Promise.allSettled([grab(target, 'text/html'), shopifyPath ? grab(jsonUrl, 'application/json') : Promise.resolve({ body: '' })]);
      const html = p.status === 'fulfilled' && /html/i.test(p.value.type) ? p.value.body : '';
      let pj = j.status === 'fulfilled' ? j.value.body : '';
      if (pj) { try { if (!JSON.parse(pj).product) pj = ''; } catch { pj = ''; } }
      if (!html && !pj) {
        const s = p.status === 'fulfilled' ? p.value.status : 0;
        return json({ error: s === 413 ? 'The page is too large to audit.' : `The store didn't return the page (status ${s || 'unknown'}). It may block automated requests.` }, 502);
      }
      return json({ html, json: pj });
    }
    if (url.pathname === '/' || url.pathname === '/index.html') return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('Not found', { status: 404 });
  }
};
