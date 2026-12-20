// Supabase Edge Function "bridge"
// Liefert das Tampermonkey-Skript der Autodarts-Brücke mit eingesetztem Code:
//   GET /functions/v1/bridge/ABC123.user.js
// Tampermonkey erkennt die Endung .user.js und bietet die Installation an. Dieselbe Adresse steht im
// Skript als @updateURL – Verbesserungen kommen so automatisch bei allen an. „Verify JWT“ aus.
const SITE = (Deno.env.get('SITE_URL') || 'https://dartpulse.de/').replace(/\/?$/, '/');
const URL_ = Deno.env.get('SUPABASE_URL')!;
let tpl = '', tplAt = 0, KEY = '';

Deno.serve(async req => {
  const code = (new URL(req.url).pathname.match(/([A-Za-z0-9]{4,12})\.user\.js$/) || [])[1]?.toUpperCase();
  if (!code) return new Response('Adresse: /functions/v1/bridge/<CODE>.user.js', { status: 404 });
  if (!tpl || Date.now() - tplAt > 10 * 60 * 1000) {
    const r = await fetch(`${SITE}tools/autodarts-bridge.user.js?t=${Date.now()}`);
    if (!r.ok && !tpl) return new Response('Vorlage nicht erreichbar', { status: 502 });
    if (r.ok) { tpl = await r.text(); tplAt = Date.now(); }
    // derselbe öffentliche Schlüssel wie auf der Webseite (js/config.js)
    const c = await fetch(`${SITE}js/config.js?t=${Date.now()}`).then(x => x.ok ? x.text() : '').catch(() => '');
    KEY = c.match(/supabaseAnonKey:\s*'([^']+)'/)?.[1] || KEY || Deno.env.get('SUPABASE_ANON_KEY') || '';
  }
  const self = `${URL_}/functions/v1/bridge/${code}.user.js`;
  const body = tpl.replaceAll('__URL__', URL_).replaceAll('__KEY__', KEY).replaceAll('__CODE__', code).replaceAll('__SELF__', self);
  return new Response(body, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' } });
});
