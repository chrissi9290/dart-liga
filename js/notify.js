// Benachrichtigungen: Glocke, Hinweise im Browser, Push auf diesem Gerät
import { db, auth, isOnline } from './store.js';
import { CONFIG } from './config.js';
import { toast } from './ui.js';

let unsub = null, swReg = null;
const listeners = new Set();
export const onNotifyChange = cb => { listeners.add(cb); return () => listeners.delete(cb); };
const emit = () => listeners.forEach(cb => cb());

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  try { swReg = await navigator.serviceWorker.register('sw.js'); } catch { swReg = null; }
  return swReg;
}

export async function unreadCount() {
  if (!auth.user) return 0;
  try { return (await db.list('notifications', { user_id: auth.user.id })).filter(n => !n.read).length; } catch { return 0; }
}

// Neue Benachrichtigungen live empfangen
export function startNotifications() {
  if (unsub) unsub();
  if (!auth.user) return;
  unsub = db.subscribe('notifications', async p => {
    const n = p.new;
    if (!n || n.user_id !== auth.user?.id) return emit();
    emit();
    if (p.eventType !== 'INSERT') return;
    toast(`🔔 ${n.title}${n.body ? ' – ' + n.body : ''}`);
    // Systembenachrichtigung, wenn die Seite im Hintergrund ist und auf diesem Gerät kein Push aktiv ist
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && !(await hasPushSubscription())) {
      const reg = swReg || await navigator.serviceWorker?.getRegistration();
      const opts = { body: n.body || '', icon: 'icons/icon-192.png', tag: n.kind, data: { url: n.url || '#/' } };
      if (reg) reg.showNotification(n.title, opts); else new Notification(n.title, opts);
    }
  });
}

export async function hasPushSubscription() {
  try { const reg = swReg || await navigator.serviceWorker?.getRegistration(); return !!(reg && await reg.pushManager.getSubscription()); } catch { return false; }
}

const b64ToBytes = b64 => { const pad = '='.repeat((4 - b64.length % 4) % 4); const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map(c => c.charCodeAt(0))); };

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('Dieser Browser unterstützt keine Push-Nachrichten. Auf dem iPhone: Seite zuerst „Zum Home-Bildschirm“ hinzufügen und von dort öffnen.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Benachrichtigungen wurden im Browser nicht erlaubt.');
  const reg = swReg || await registerSW();
  if (!isOnline || !CONFIG.vapidPublicKey) return 'local'; // nur Hinweise, solange die Seite offen ist
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(CONFIG.vapidPublicKey) });
  const j = sub.toJSON();
  const existing = await db.list('push_subscriptions', { endpoint: j.endpoint }).catch(() => []);
  if (!existing.length) await db.insert('push_subscriptions', { user_id: auth.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
  return 'push';
}

export async function disablePush() {
  const reg = swReg || await navigator.serviceWorker?.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await db.remove('push_subscriptions', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}

// VAPID-Schlüsselpaar im Browser erzeugen (für die Einrichtung durch den Admin)
export async function generateVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const b64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { publicKey: b64u(raw), privateKey: jwk.d };
}
