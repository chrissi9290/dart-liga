// Supabase Edge Function "offline-package"
// Baut das Windows-Paket DartPulse-Turnier.zip (Offline-Modus) aus dem aktuellen Stand des Repositorys
// und legt es im privaten Speicher „offline“ ab – wie offline/paket-bauen.sh, nur auf Knopfdruck.
// Aufruf: POST, als Admin (Login) oder mit x-cron-secret. „Verify JWT“ aus.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { zipSync, strToU8 } from 'npm:fflate@0.8.2';

const REPO = Deno.env.get('REPO') || 'chrissi9290/dart-liga';
const BRANCH = Deno.env.get('REPO_BRANCH') || 'main';
const PKG = 'DartPulse-Turnier.zip';
function serviceKey() {
  try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const v = k.default || Object.values(k)[0]; if (v) return String(v); } catch { }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}
const sb = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-cron-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Was ins Paket gehört (wie paket-bauen.sh)
const APP_DIRS = ['css/', 'js/', 'icons/', 'fonts/web/'];
const APP_FILES = ['index.html', 'manifest.webmanifest'];
const ROOT_FILES = ['offline/server.js', 'offline/ANLEITUNG.txt', 'offline/DartPulse Turnier starten.bat', 'offline/Firewall freigeben (als Administrator).bat'];

async function build() {
  const gh = { 'User-Agent': 'dartpulse', Accept: 'application/vnd.github+json' };
  const cr = await fetch(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`, { headers: gh });
  if (!cr.ok) throw new Error(`GitHub-Stand nicht lesbar (${cr.status})`);
  const commit = String((await cr.json()).sha || '');
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('GitHub-Stand nicht lesbar');
  const tree = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${commit}?recursive=1`, { headers: gh });
  if (!tree.ok) throw new Error(`GitHub-Dateiliste nicht lesbar (${tree.status})`);
  const t = await tree.json();
  const blobs: string[] = (t.tree || []).filter((x: any) => x.type === 'blob').map((x: any) => x.path);
  const app = blobs.filter(p => APP_FILES.includes(p) || APP_DIRS.some(d => p.startsWith(d)));
  const root = ROOT_FILES.filter(p => blobs.includes(p));
  if (!app.includes('index.html') || root.length < ROOT_FILES.length) throw new Error('Im Repository fehlen Dateien für das Paket');
  const files: Record<string, Uint8Array> = {};
  const get = async (p: string) => {
    // über die genaue Version laden: kein veralteter Zwischenspeicher
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${commit}/${p.split('/').map(encodeURIComponent).join('/')}`);
    if (!r.ok) throw new Error(`Datei nicht ladbar: ${p} (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  };
  // in kleinen Gruppen laden
  for (let i = 0; i < app.length; i += 12) {
    await Promise.all(app.slice(i, i + 12).map(async p => { files[`DartPulse-Turnier/app/${p}`] = await get(p); }));
  }
  for (const p of root) {
    let data = await get(p);
    // Textdateien mit Windows-Zeilenenden
    if (/\.(bat|txt)$/i.test(p)) data = strToU8(new TextDecoder().decode(data).replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'));
    files[`DartPulse-Turnier/${p.replace(/^offline\//, '')}`] = data;
  }
  const zip = zipSync(files, { level: 9 });
  const { error } = await sb.storage.from('offline').upload(PKG, zip, { upsert: true, contentType: 'application/zip' });
  if (error) throw new Error(`Speichern fehlgeschlagen: ${error.message}`);
  return { files: Object.keys(files).length, bytes: zip.length, commit };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const cron = req.headers.get('x-cron-secret');
    if (cron) {
      const { data: s } = await sb.from('app_secrets').select('value').eq('id', 'newsletter_cron').maybeSingle();
      if (!s || s.value !== cron) return json({ error: 'nicht erlaubt' }, 403);
    } else {
      const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: u } = await sb.auth.getUser(token);
      if (!u?.user) return json({ error: 'Bitte anmelden.' }, 401);
      const { data: me } = await sb.from('profiles').select('is_admin').eq('id', u.user.id).maybeSingle();
      if (!me?.is_admin) return json({ error: 'Nur für Admins.' }, 403);
    }
    return json({ ok: true, ...(await build()) });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
