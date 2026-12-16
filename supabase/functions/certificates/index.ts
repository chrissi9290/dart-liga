// Supabase Edge Function "certificates"
// Erstellt nach Turnier- bzw. Liga-Ende Urkunden (PDF) für Platz 1–3 und verschickt sie per E-Mail (Resend).
//
// Aufrufe:
//   Datenbank (Trigger/pg_cron):  POST { due: true } mit Kopfzeile x-cron-secret → offene Aufträge abarbeiten
//   Admin (mit Login):           POST { action: 'run', kind, ref_id, force? }  → Urkunden (erneut) erstellen und senden
//                                POST { action: 'sample', place }              → Beispiel-PDF
//   Jeder (Link in Mail/Seite):  GET  ?id=<Urkunden-ID>                          → PDF herunterladen
//
// Secrets wie beim Newsletter: RESEND_API_KEY, MAIL_FROM, SITE_URL. „Verify JWT“ aus.
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as PDF from 'npm:pdf-lib@1.17.1';
import { buildCertificate } from './cert.js';

function serviceKey() {
  try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const v = k.default || Object.values(k)[0]; if (v) return String(v); } catch { }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}
const sb = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
const SITE = (Deno.env.get('SITE_URL') || 'https://dartpulse.de/').replace(/\/?$/, '/');
const FN_URL = `${Deno.env.get('SUPABASE_URL')}/functions/v1/certificates`;
const DEFAULT_FROM = `DartPulse <news@${new URL(SITE).hostname.replace(/^www\./, '')}>`;
function cleanFrom(raw: string | undefined) {
  const s = String(raw || '').replace(/[\u201C\u201D\u201E\u00AB\u00BB"']/g, '').trim();
  const mail = s.match(/[^\s<>]+@[^\s<>]+\.[^\s<>]+/)?.[0];
  if (!mail || /@resend\.dev$/i.test(mail)) return DEFAULT_FROM;
  return `${s.split(/[<]|[^\s<>]+@/)[0].trim() || 'DartPulse'} <${mail}>`;
}
const FROM = cleanFrom(Deno.env.get('MAIL_FROM'));
const KEY = Deno.env.get('RESEND_API_KEY');
const POINTS = { win: 2, loss: 0, draw: 1 };   // wie CONFIG.pointsWin/-Loss in js/config.js

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-cron-secret', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const de = (d: string | Date, o: Intl.DateTimeFormatOptions) => new Date(d).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', ...o });
const short = (d: string) => de(d, { day: '2-digit', month: '2-digit', year: 'numeric' });

let GLYPHS: any = null;
async function glyphs() {
  if (!GLYPHS) { const r = await fetch(`${SITE}fonts/cert-glyphs.json`); if (!r.ok) throw new Error('Schrift für Urkunde nicht ladbar'); GLYPHS = await r.json(); }
  return GLYPHS;
}

type M = { id: string; p1: string; p2: string; winner: string | null; legs1: number; legs2: number; status: string; stage: string; round: number; bye: boolean };

// Platz 1–3 im Turnier: Finalsieger, Finalverlierer, Spiel um Platz 3 bzw. beide Halbfinalverlierer
function tournamentPodium(ms: M[], winner: string | null): [number, string][] {
  const ko = ms.filter(m => m.stage === 'ko');
  if (!ko.length) return winner ? [[1, winner]] : [];
  const R = Math.max(...ko.map(m => m.round));
  const fin = ko.find(m => m.round === R && m.status === 'done');
  if (!fin?.winner) return winner ? [[1, winner]] : [];
  const loser = (m: M) => m.winner === m.p1 ? m.p2 : m.p1;
  const out: [number, string][] = [[1, fin.winner], [2, loser(fin)]];
  const third = ms.find(m => m.stage === 'ko3');
  if (third) { if (third.status === 'done' && third.winner) out.push([3, third.winner]); }
  else ko.filter(m => m.round === R - 1 && m.status === 'done' && !m.bye && m.winner).forEach(m => out.push([3, loser(m)]));
  return out.filter(([, id]) => id);
}

// Ligatabelle wie auf der Webseite (Punkte, dann Leg-Differenz, gewonnene Legs, direkter Vergleich)
function leagueTable(ms: M[], ids: string[]) {
  const t = new Map(ids.map(id => [id, { id, sp: 0, s: 0, lf: 0, la: 0, pts: 0 }]));
  for (const m of ms) {
    if (m.status !== 'done' || !m.p1 || !m.p2) continue;
    const a = t.get(m.p1), b = t.get(m.p2); if (!a || !b) continue;
    a.sp++; b.sp++; a.lf += m.legs1; a.la += m.legs2; b.lf += m.legs2; b.la += m.legs1;
    if (!m.winner) { a.pts += POINTS.draw; b.pts += POINTS.draw; }
    else if (m.winner === m.p1) { a.s++; a.pts += POINTS.win; b.pts += POINTS.loss; }
    else { b.s++; b.pts += POINTS.win; a.pts += POINTS.loss; }
  }
  const h2h = (x: any, y: any) => {
    let px = 0, py = 0, lx = 0, ly = 0;
    for (const m of ms) {
      if (m.status !== 'done' || !((m.p1 === x.id && m.p2 === y.id) || (m.p1 === y.id && m.p2 === x.id))) continue;
      if (m.winner === x.id) px++; else if (m.winner === y.id) py++;
      lx += m.p1 === x.id ? m.legs1 : m.legs2; ly += m.p1 === x.id ? m.legs2 : m.legs1;
    }
    return (py - px) || (ly - lx);
  };
  return [...t.values()].sort((x, y) => (y.pts - x.pts) || ((y.lf - y.la) - (x.lf - x.la)) || (y.lf - x.lf) || h2h(x, y));
}

async function statsFor(pid: string, ms: M[], extra: [string, string][] = []) {
  const mine = ms.filter(m => m.status === 'done' && !m.bye && (m.p1 === pid || m.p2 === pid));
  let won = 0, lf = 0, la = 0;
  for (const m of mine) { if (m.winner === pid) won++; const a = m.p1 === pid; lf += a ? m.legs1 : m.legs2; la += a ? m.legs2 : m.legs1; }
  const out: [string, string][] = [...extra, [`${won} / ${mine.length}`, 'Spiele gewonnen'], [`${lf}:${la}`, 'Legs']];
  if (mine.length) {
    const { data: ps } = await sb.from('player_stats').select('darts,points,n180').eq('player_id', pid).in('match_id', mine.map(m => m.id));
    const darts = (ps || []).reduce((s, r) => s + (r.darts || 0), 0), pts = (ps || []).reduce((s, r) => s + (r.points || 0), 0);
    const n180 = (ps || []).reduce((s, r) => s + (r.n180 || 0), 0);
    if (darts > 0) out.push([(pts / darts * 3).toFixed(2).replace('.', ','), 'Average']);
    if (n180 > 0 && out.length < 4) out.push([String(n180), '180er']);
  }
  return out.slice(0, 4);
}

// Urkunden-Zeilen für ein Ereignis anlegen (falls noch nicht da)
async function prepare(kind: string, refId: string) {
  let event = '', dateText = '', podium: [number, string][] = [], ms: M[] = [], table: any[] = [];
  if (kind === 'tournament') {
    const { data: t } = await sb.from('tournaments').select('*').eq('id', refId).single();
    if (!t) throw new Error('Turnier nicht gefunden');
    ({ data: ms = [] } = await sb.from('matches').select('*').eq('tournament_id', refId) as any);
    event = t.name; dateText = `am ${de(t.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`;
    podium = tournamentPodium(ms, t.winner);
  } else {
    const { data: l } = await sb.from('leagues').select('*').eq('id', refId).single();
    if (!l) throw new Error('Liga nicht gefunden');
    let season: any = null;
    if (l.season_id) ({ data: season } = await sb.from('seasons').select('name').eq('id', l.season_id).maybeSingle());
    ({ data: ms = [] } = await sb.from('matches').select('*').eq('league_id', refId) as any);
    const { data: mem } = await sb.from('league_members').select('player_id').eq('league_id', refId);
    table = leagueTable(ms, (mem || []).map(x => x.player_id));
    event = season?.name && !l.name.includes(season.name) ? `${l.name} – ${season.name}` : l.name;
    dateText = `Saison ${short(l.start_date)} – ${short(l.end_date)}`;
    podium = table.filter(r => r.sp > 0).slice(0, 3).map((r, i) => [i + 1, r.id]);
  }
  if (!podium.length) return 0;
  const ids = podium.map(p => p[1]);
  const { data: profs } = await sb.from('profiles').select('id,name,is_team,members').in('id', ids);
  const P = new Map((profs || []).map(p => [p.id, p]));
  const rows: any[] = [];
  for (const [place, pid] of podium) {
    const p: any = P.get(pid); if (!p) continue;
    const row = table.find(r => r.id === pid);
    const stats = await statsFor(pid, ms, row ? [[String(row.pts), 'Punkte']] : []);
    const recips: string[] = p.is_team && p.members?.length ? p.members : [pid];
    for (const rc of recips) rows.push({ kind, ref_id: refId, place, player_id: pid, recipient: rc, name: p.name, event_name: event, date_text: dateText, stats });
  }
  if (rows.length) {
    const { error } = await sb.from('certificates').upsert(rows, { onConflict: 'kind,ref_id,player_id,recipient', ignoreDuplicates: true });
    if (error) throw error;
  }
  return rows.length;
}

async function pdfFor(c: any) {
  return await buildCertificate(PDF, await glyphs(), {
    place: c.place, name: c.name, kind: c.kind, event: c.event_name, dateText: c.date_text, stats: c.stats,
    issued: short(c.created_at || new Date()), code: String(c.id).slice(0, 8).toUpperCase(), site: SITE,
  });
}
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const fileName = (c: any) => `Urkunde-${c.place}-Platz-${String(c.event_name).replace(/[^\wäöüÄÖÜß-]+/g, '-').replace(/-+/g, '-').slice(0, 40)}.pdf`;

function mailHtml(c: any, firstName: string, link: string) {
  const medal = ['', '🥇', '🥈', '🥉'][c.place];
  const what = c.kind === 'league' ? `in der Liga <b>„${esc(c.event_name)}“</b>` : `beim Turnier <b>„${esc(c.event_name)}“</b>`;
  return `<!doctype html><html><body style="margin:0;background:#090a0e;font-family:Inter,Segoe UI,Arial,sans-serif;color:#e8eaf0">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#090a0e;padding:28px 12px"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#12141b;border:1px solid #262a36;border-radius:22px;overflow:hidden">
<tr><td style="padding:26px 30px 6px;font-size:18px;font-weight:800;letter-spacing:.2px">Dart<span style="color:#ff4d5e">Pulse</span></td></tr>
<tr><td style="padding:10px 30px 4px;font-size:46px;line-height:1">${medal}</td></tr>
<tr><td style="padding:6px 30px 0;font-size:24px;font-weight:800;line-height:1.25">Glückwunsch, ${esc(firstName)}!</td></tr>
<tr><td style="padding:14px 30px 0;font-size:16px;line-height:1.6;color:#c9cdd8">Du hast den <b style="color:#fff">${c.place}. Platz</b> ${what} erreicht. Deine Urkunde hängt als PDF an dieser E-Mail – zum Ausdrucken, Einrahmen oder Teilen.</td></tr>
<tr><td style="padding:22px 30px 6px"><a href="${esc(link)}" style="display:inline-block;background:#ff4d5e;background:linear-gradient(135deg,#ff4d5e,#ff8a5b);color:#fff;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:999px">Urkunde herunterladen</a></td></tr>
<tr><td style="padding:18px 30px 28px;font-size:13px;line-height:1.6;color:#8b93a3">Danke, dass du bei DartPulse mitspielst. Gut Dart!<br><a href="${esc(SITE)}" style="color:#8b93a3">${esc(SITE.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></td></tr>
</table></td></tr></table></body></html>`;
}

async function send(c: any) {
  if (!KEY) throw new Error('RESEND_API_KEY fehlt');
  const { data: u } = await sb.auth.admin.getUserById(c.recipient);
  const to = u?.user?.email;
  if (!to) { await sb.from('certificates').update({ email_error: 'keine E-Mail-Adresse' }).eq('id', c.id); return false; }
  const { data: rp } = await sb.from('profiles').select('name').eq('id', c.recipient).maybeSingle();
  const first = String(rp?.name || c.name).split(/\s+/)[0];
  const pdf = await pdfFor(c);
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM, to: [to],
      subject: `${['', '🏆', '🥈', '🥉'][c.place]} Deine Urkunde: ${c.place}. Platz – ${c.event_name}`,
      html: mailHtml(c, first, `${FN_URL}?id=${c.id}`),
      attachments: [{ filename: fileName(c), content: b64(pdf) }],
    }),
  });
  if (!r.ok) {
    const t = await r.text();
    await sb.from('certificates').update({ email_error: t.slice(0, 300) }).eq('id', c.id);
    if (r.status === 429) throw new Error('Tageslimit des Mail-Dienstes erreicht');
    return false;
  }
  await sb.from('certificates').update({ emailed_at: new Date().toISOString(), email_error: null }).eq('id', c.id);
  return true;
}

async function runEvent(kind: string, refId: string, force = false) {
  await prepare(kind, refId);
  let q = sb.from('certificates').select('*').eq('kind', kind).eq('ref_id', refId);
  if (!force) q = q.is('emailed_at', null);
  const { data: list } = await q;
  let sent = 0, failed = 0;
  for (const c of list || []) (await send(c)) ? sent++ : failed++;
  return { sent, failed, total: (list || []).length };
}

async function runDue() {
  const { data: jobs } = await sb.from('certificate_jobs').select('*').is('done_at', null).lt('attempts', 6).order('created_at').limit(5);
  const res: any[] = [];
  for (const j of jobs || []) {
    await sb.from('certificate_jobs').update({ attempts: j.attempts + 1 }).eq('kind', j.kind).eq('ref_id', j.ref_id);
    try {
      const r = await runEvent(j.kind, j.ref_id);
      await sb.from('certificate_jobs').update({ done_at: r.failed ? null : new Date().toISOString(), error: r.failed ? `${r.failed} nicht zugestellt` : null }).eq('kind', j.kind).eq('ref_id', j.ref_id);
      res.push({ ...j, ...r });
    } catch (e) {
      await sb.from('certificate_jobs').update({ error: String((e as Error).message || e).slice(0, 300) }).eq('kind', j.kind).eq('ref_id', j.ref_id);
      res.push({ ...j, error: String(e) });
    }
  }
  return res;
}

const pdfResponse = (bytes: Uint8Array, name: string, inline = true) => new Response(bytes, { headers: { ...CORS, 'Content-Type': 'application/pdf',
  'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\w.-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'public, max-age=300' } });

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const url = new URL(req.url);
    if (req.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Urkunde nicht gefunden' }, 404);
      const { data: c } = await sb.from('certificates').select('*').eq('id', id).maybeSingle();
      if (!c) return json({ error: 'Urkunde nicht gefunden' }, 404);
      return pdfResponse(await pdfFor(c), fileName(c), url.searchParams.get('download') !== '1');
    }
    const body = await req.json().catch(() => ({}));
    const cron = req.headers.get('x-cron-secret');
    if (cron) {
      const { data: s } = await sb.from('app_secrets').select('value').eq('id', 'newsletter_cron').maybeSingle();
      if (!s || s.value !== cron) return json({ error: 'nicht erlaubt' }, 403);
      return json({ ok: true, jobs: await runDue() });
    }
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await sb.auth.getUser(token);
    if (!u?.user) return json({ error: 'Bitte anmelden.' }, 401);
    const { data: me } = await sb.from('profiles').select('is_admin').eq('id', u.user.id).maybeSingle();
    if (!me?.is_admin) return json({ error: 'Nur für Admins.' }, 403);
    if (body.action === 'sample') {
      const c = { id: '00000000-0000-0000-0000-000000000000', place: [1, 2, 3].includes(+body.place) ? +body.place : 1, name: 'Max Mustermann', kind: body.kind === 'league' ? 'league' : 'tournament',
        event_name: body.kind === 'league' ? 'Liga A' : 'Beispiel-Cup', date_text: body.kind === 'league' ? 'Saison 04.01.2027 – 28.03.2027' : `am ${de(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`,
        stats: [['5 / 5', 'Spiele gewonnen'], ['15:4', 'Legs'], ['72,40', 'Average'], ['2', '180er']], created_at: new Date().toISOString() };
      return pdfResponse(await pdfFor(c), 'Urkunde-Beispiel.pdf');
    }
    if (body.action === 'run' && ['tournament', 'league'].includes(body.kind) && body.ref_id) {
      const r = await runEvent(body.kind, body.ref_id, !!body.force);
      await sb.from('certificate_jobs').upsert({ kind: body.kind, ref_id: body.ref_id, done_at: r.failed ? null : new Date().toISOString(), error: r.failed ? `${r.failed} nicht zugestellt` : null });
      return json({ ok: true, ...r });
    }
    return json({ error: 'Unbekannte Aktion' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
