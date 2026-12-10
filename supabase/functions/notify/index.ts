// Supabase Edge Function "notify"
// Wird per Database Webhook bei jeder neuen Zeile in public.notifications aufgerufen
// und verschickt Push-Nachrichten (Web Push) und – falls gewünscht – eine E-Mail.
//
// Benötigte Secrets (Dashboard → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   (im Admin-Bereich der Seite erzeugen)
//   VAPID_SUBJECT                         z. B. mailto:deine@email.de
//   RESEND_API_KEY, MAIL_FROM             nur für E-Mails (resend.com), z. B. "Steel Circuit <info@deine-domain.de>"
//   SITE_URL                              z. B. https://chrissi9290.github.io/dart-liga/
// SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY stellt Supabase automatisch bereit.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const SITE = Deno.env.get('SITE_URL') || '';
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY');
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY');
if (VAPID_PUBLIC && VAPID_PRIVATE) webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com', VAPID_PUBLIC, VAPID_PRIVATE);

const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

Deno.serve(async req => {
  try {
    const body = await req.json();
    const n = body.record ?? body; // Database-Webhook schickt { type, table, record }
    if (!n?.user_id) return new Response('ignoriert', { status: 200 });

    const { data: prof } = await sb.from('profiles').select('name, notify_push, notify_email').eq('id', n.user_id).maybeSingle();
    if (!prof) return new Response('kein Profil', { status: 200 });
    const link = SITE + (n.url || '');
    const out: string[] = [];

    // Push
    if (prof.notify_push && VAPID_PUBLIC && VAPID_PRIVATE) {
      const { data: subs } = await sb.from('push_subscriptions').select('*').eq('user_id', n.user_id);
      for (const s of subs || []) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: n.title, body: n.body || '', url: link, tag: n.kind }));
          out.push('push');
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await sb.from('push_subscriptions').delete().eq('id', s.id); // abgelaufen
        }
      }
    }

    // E-Mail (nur wenn gewünscht und für wichtige Ereignisse – keine Chat-Nachrichten)
    const KEY = Deno.env.get('RESEND_API_KEY');
    if (prof.notify_email && KEY && n.kind !== 'message') {
      const { data: u } = await sb.auth.admin.getUserById(n.user_id);
      const email = u?.user?.email;
      if (email) {
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: Deno.env.get('MAIL_FROM') || 'Steel Circuit <onboarding@resend.dev>', to: [email], subject: n.title,
            html: `<div style="font-family:Arial,sans-serif;font-size:15px"><p>Hallo ${esc(prof.name)},</p><p>${esc(n.body || n.title)}</p>
              ${link ? `<p><a href="${esc(link)}" style="background:#d6001c;color:#fff;padding:10px 16px;text-decoration:none;border-radius:4px">Öffnen</a></p>` : ''}
              <p style="color:#888;font-size:12px">Du bekommst diese E-Mail, weil du E-Mail-Benachrichtigungen eingeschaltet hast. Abschalten: Einstellungen → Benachrichtigungen.</p></div>`,
          }),
        });
        if (r.ok) out.push('mail');
      }
    }
    return new Response(JSON.stringify({ ok: true, sent: out }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500 });
  }
});
