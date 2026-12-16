// Supabase Edge Function "newsletter"
// Verschickt Newsletter per E-Mail über Resend (resend.com) – in Paketen zu je 100 Mails.
//
// Aufrufe:
//   vom Admin (mit Login):  { action: 'test', id }   → nur an die eigene Adresse
//                           { action: 'send', id }   → jetzt an alle Empfänger
//   vom Zeitplan (pg_cron): { due: true } mit Kopfzeile x-cron-secret → geplante bzw. unterbrochene Newsletter
//
// Wird das Tageslimit des Mail-Dienstes erreicht (Resend kostenlos: 100 am Tag), bleibt der Newsletter
// auf „wird gesendet“ und geht beim nächsten Zeitplan-Lauf automatisch weiter. Niemand bekommt ihn doppelt.
//
// Secrets (Dashboard → Edge Functions → Secrets): RESEND_API_KEY, MAIL_FROM, SITE_URL
// Beim Anlegen der Funktion „Verify JWT“ AUSSCHALTEN (die Funktion prüft Admin bzw. Zeitplan selbst).
import { createClient } from 'npm:@supabase/supabase-js@2';

// Server-Schlüssel: alte Form (SUPABASE_SERVICE_ROLE_KEY) oder neue Form (SUPABASE_SECRET_KEYS = {"default":"sb_secret_..."})
function serviceKey() {
  try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const v = k.default || Object.values(k)[0]; if (v) return String(v); } catch { }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}
const sb = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
const SITE = (Deno.env.get('SITE_URL') || 'https://dartpulse.de/').replace(/\/?$/, '/');
// Absender bereinigen (iPhone-Anführungszeichen, fehlende Klammern …) → „Name <mail@domain>“
const TEST_FROM = 'DartPulse <onboarding@resend.dev>';
// Ohne gültiges MAIL_FROM: news@<Domain der Webseite> (muss bei Resend bestätigt sein)
const DEFAULT_FROM = `DartPulse <news@${new URL(SITE).hostname.replace(/^www\./, '')}>`;
function cleanFrom(raw: string | undefined) {
  const s = String(raw || '').replace(/[\u201C\u201D\u201E\u00AB\u00BB"']/g, '').replace(/[\u2039\u00AB]/g, '<').replace(/[\u203A\u00BB]/g, '>').trim();
  const mail = s.match(/[^\s<>]+@[^\s<>]+\.[^\s<>]+/)?.[0];
  if (!mail || /@resend\.dev$/i.test(mail)) return DEFAULT_FROM;
  const name = s.split(/[<]|[^\s<>]+@/)[0].trim() || 'DartPulse';
  return `${name} <${mail}>`;
}
const FROM = cleanFrom(Deno.env.get('MAIL_FROM'));
const KEY = Deno.env.get('RESEND_API_KEY');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type NL = { id: string; subject: string; body: string; cta_label: string | null; cta_url: string | null; audience: string; status: string; sent_count: number };

// Text → HTML: Leerzeile = neuer Absatz, **fett**, Links werden klickbar, {name} = Spielername
function bodyHtml(text: string, name: string) {
  return String(text || '').replace(/\{name\}/g, name).split(/\n{2,}/).map(p => {
    let h = esc(p.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#e0364a">$1</a>').replace(/\n/g, '<br>');
    return h ? `<p style="margin:0 0 16px">${h}</p>` : '';
  }).join('');
}

function mailHtml(nl: NL, name: string, unsub: string | null) {
  const cta = nl.cta_label && nl.cta_url
    ? `<p style="margin:24px 0 8px"><a href="${esc(nl.cta_url)}" style="display:inline-block;background:#ff4d5e;background:linear-gradient(135deg,#ff4d5e,#ff8a5b);color:#fff;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:999px">${esc(nl.cta_label)}</a></p>` : '';
  const foot = unsub
    ? `Du bekommst diese E-Mail, weil du den DartPulse-Newsletter abonniert hast. <a href="${esc(unsub)}" style="color:#8b93a3">Newsletter abbestellen</a>`
    : 'Du bekommst diese E-Mail als Spieler bei DartPulse, weil sie wichtige Informationen zum Liga-Betrieb enthält.';
  return `<!doctype html><html lang="de"><body style="margin:0;background:#f2f3f6;padding:24px 12px;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1b1d24">
<div style="max-width:580px;margin:0 auto">
  <div style="background:#090a0e;border-radius:20px 20px 0 0;padding:22px 28px;font-size:22px;font-weight:800;color:#f2f4f8;letter-spacing:-.02em">Dart<span style="color:#ff4d5e">Pulse</span></div>
  <div style="background:#fff;border-radius:0 0 20px 20px;padding:28px;font-size:16px;line-height:1.55">
    <h1 style="margin:0 0 18px;font-size:22px;line-height:1.25">${esc(nl.subject)}</h1>
    ${bodyHtml(nl.body, name)}${cta}
  </div>
  <p style="font-size:12px;line-height:1.5;color:#8b93a3;margin:16px 8px">${foot}<br><a href="${esc(SITE)}" style="color:#8b93a3">${esc(SITE.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></p>
</div></body></html>`;
}

// Alle E-Mail-Adressen (bestätigt) aus der Anmeldung holen
async function emailMap() {
  const map = new Map<string, string>();
  for (let page = 1; page < 100; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) if (u.email && (u.email_confirmed_at || u.confirmed_at)) map.set(u.id, u.email);
    if (data.users.length < 1000) break;
  }
  return map;
}

async function tokenFor(ids: string[]) {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  await sb.from('newsletter_tokens').upsert(ids.map(user_id => ({ user_id })), { onConflict: 'user_id', ignoreDuplicates: true });
  const { data } = await sb.from('newsletter_tokens').select('user_id, token').in('user_id', ids);
  for (const r of data || []) out.set(r.user_id, r.token);
  return out;
}

async function sendBatch(mails: unknown[]) {
  const r = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(mails),
  });
  const txt = await r.text();
  return { ok: r.ok, status: r.status, txt };
}

// Einen Newsletter (weiter) verschicken
async function process(nl: NL) {
  let q = sb.from('profiles').select('id, name').eq('managed', false).eq('is_team', false);
  if (nl.audience !== 'all') q = q.eq('newsletter', true);
  const [{ data: profs }, { data: done }, emails] = await Promise.all([
    q, sb.from('newsletter_log').select('user_id').eq('newsletter_id', nl.id), emailMap(),
  ]);
  const sentIds = new Set((done || []).map(r => r.user_id));
  const all = (profs || []).filter(p => emails.has(p.id));
  const todo = all.filter(p => !sentIds.has(p.id));
  await sb.from('newsletters').update({ status: 'sending', total: all.length, last_error: null }).eq('id', nl.id);

  const tokens = nl.audience === 'all' ? new Map<string, string>() : await tokenFor(todo.map(p => p.id));
  let sent = sentIds.size, failed = 0, firstErr = '';
  for (let i = 0; i < todo.length; i += 100) {
    const chunk = todo.slice(i, i + 100);
    const mails = chunk.map(p => {
      const unsub = tokens.get(p.id) ? `${SITE}#/newsletter-abmelden/${tokens.get(p.id)}` : null;
      return {
        from: FROM, to: [String(emails.get(p.id)).trim()], subject: nl.subject, html: mailHtml(nl, p.name || 'Dartspieler', unsub),
        ...(unsub ? { headers: { 'List-Unsubscribe': `<${unsub}>` } } : {}),
      };
    });
    const r = await sendBatch(mails);
    let okIds: string[] = chunk.map(p => p.id);
    if (!r.ok) {
      const limit = r.status === 429 || /quota|daily|rate limit/i.test(r.txt);
      if (limit) {
        await sb.from('newsletters').update({ status: 'sending', sent_count: sent,
          last_error: 'Tageslimit des Mail-Dienstes erreicht – geht automatisch weiter, sobald wieder Mails frei sind.' }).eq('id', nl.id);
        return { sent, total: all.length, stopped: 'limit' };
      }
      // Paket abgelehnt (z. B. eine ungültige Adresse) → einzeln senden, Fehlerhafte überspringen
      okIds = [];
      for (let k = 0; k < chunk.length; k++) {
        const one = await sendBatch([mails[k]]);
        if (one.ok) okIds.push(chunk[k].id);
        else if (one.status === 429 || /quota|daily|rate limit/i.test(one.txt)) {
          if (okIds.length) await sb.from('newsletter_log').upsert(okIds.map(id => ({ newsletter_id: nl.id, user_id: id })), { onConflict: 'newsletter_id,user_id', ignoreDuplicates: true });
          sent += okIds.length;
          await sb.from('newsletters').update({ status: 'sending', sent_count: sent,
            last_error: 'Tageslimit des Mail-Dienstes erreicht – geht automatisch weiter, sobald wieder Mails frei sind.' }).eq('id', nl.id);
          return { sent, total: all.length, stopped: 'limit' };
        } else { failed++; if (!firstErr) firstErr = `${one.status} ${one.txt.slice(0, 200)}`; }
        await new Promise(res => setTimeout(res, 120)); // Resend: höchstens ~10 Anfragen pro Sekunde
      }
    }
    if (okIds.length) await sb.from('newsletter_log').upsert(okIds.map(id => ({ newsletter_id: nl.id, user_id: id })), { onConflict: 'newsletter_id,user_id', ignoreDuplicates: true });
    sent += okIds.length;
    await sb.from('newsletters').update({ sent_count: sent }).eq('id', nl.id);
  }
  if (!sent && failed) {
    await sb.from('newsletters').update({ status: 'error', sent_count: 0, last_error: `Mail-Dienst: ${firstErr}` }).eq('id', nl.id);
    return { sent, total: all.length, stopped: 'error' };
  }
  await sb.from('newsletters').update({ status: 'sent', sent_count: sent, sent_at: new Date().toISOString(),
    last_error: failed ? `${failed} Adresse(n) hat der Mail-Dienst abgelehnt: ${firstErr}` : null }).eq('id', nl.id);
  return { sent, total: all.length, failed };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!KEY) return json({ error: 'RESEND_API_KEY ist nicht gesetzt (Edge Functions → Secrets).' }, 500);
    const body = await req.json().catch(() => ({}));

    // Kurzer Selbsttest ohne Daten: läuft der Server-Zugriff?
    // Zeitplan
    const cron = req.headers.get('x-cron-secret');
    if (cron) {
      const { data: s } = await sb.from('app_secrets').select('value').eq('id', 'newsletter_cron').maybeSingle();
      if (!s || s.value !== cron) return json({ error: 'nicht erlaubt' }, 403);
      const { data: due } = await sb.from('newsletters').select('*').in('status', ['scheduled', 'sending'])
        .or(`send_at.is.null,send_at.lte."${new Date().toISOString()}"`).order('send_at');
      const out = [];
      for (const nl of due || []) { const r = await process(nl as NL); out.push({ id: nl.id, ...r }); if (r.stopped) break; }
      return json({ ok: true, runs: out });
    }

    // Admin
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await sb.auth.getUser(token);
    if (!u?.user) return json({ error: 'Bitte anmelden.' }, 401);
    const { data: me, error: meErr } = await sb.from('profiles').select('is_admin, name').eq('id', u.user.id).maybeSingle();
    if (meErr) return json({ error: `Server-Zugriff fehlgeschlagen: ${meErr.message}` }, 500);
    if (!me?.is_admin) return json({ error: 'Nur für Admins.' }, 403);

    const { data: nl, error: nlErr } = await sb.from('newsletters').select('*').eq('id', body.id).maybeSingle();
    if (nlErr) return json({ error: `Server-Zugriff fehlgeschlagen: ${nlErr.message}` }, 500);
    if (!nl) return json({ error: 'Newsletter nicht gefunden.' }, 404);

    if (body.action === 'test') {
      if (!u.user.email) return json({ error: 'Dein Konto hat keine E-Mail-Adresse.' }, 400);
      const mail = { to: [u.user.email], subject: `[Test] ${nl.subject}`, html: mailHtml(nl as NL, me.name || 'Admin', nl.audience === 'all' ? null : `${SITE}#/newsletter-abmelden/test`) };
      let r = await sendBatch([{ from: FROM, ...mail }]);
      let note = '';
      // Domain bei Resend noch nicht bestätigt → Test über den Resend-Testabsender (geht nur an die eigene Adresse)
      if (!r.ok && /not verified|verify a domain|domain/i.test(r.txt) && FROM !== TEST_FROM) {
        r = await sendBatch([{ from: TEST_FROM, ...mail }]);
        note = 'Absender-Domain bei Resend noch nicht bestätigt – Test kam vom Resend-Testabsender.';
      }
      if (!r.ok) return json({ error: `Mail-Dienst: ${r.status} ${r.txt.slice(0, 300)}` }, 502);
      return json({ ok: true, to: u.user.email, from: note ? TEST_FROM : FROM, note });
    }
    if (body.action === 'send') {
      if (nl.status === 'sent') return json({ error: 'Dieser Newsletter wurde schon verschickt.' }, 400);
      await sb.from('newsletters').update({ status: 'sending', send_at: new Date().toISOString() }).eq('id', nl.id);
      return json({ ok: true, ...(await process(nl as NL)) });
    }
    return json({ error: 'Unbekannte Aktion.' }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
