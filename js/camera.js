// Kameras im Spiel: Live-Übertragung per WebRTC (Signalisierung über Supabase Realtime,
// im Demo-Modus über BroadcastChannel). Quelle: Kamera des Zählers, Webcam oder Handy-Kamera.
import { isOnline, getSupabase } from './store.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const cid = () => Math.random().toString(36).slice(2, 10);

export class CamLink {
  constructor({ room, playerId, onRemote, onRemoteGone, onStatus, onSpot }) {
    this.room = room; this.playerId = playerId; this.id = cid();
    this.onRemote = onRemote || (() => {}); this.onRemoteGone = onRemoteGone || (() => {}); this.onStatus = onStatus || (() => {});
    this.onSpot = onSpot || (() => {});
    this.streams = new Map();   // Spieler → laufender Stream des Gegners (bleibt beim Wechsel Ausbullen → Spiel erhalten)
    this.spots = new Map();     // Spieler → wo das Bull in seinem Kamerabild liegt
    this.spot = null; this.source = '';
    this.local = null; this.send = new Map(); this.recv = new Map(); this.pending = new Map();
    this.peerPlayer = new Map(); this.closed = false; this.cleanupSource = null;
  }

  async join() {
    if (isOnline) {
      const sb = getSupabase();
      this.ch = sb.channel(`cam-${this.room}`, { config: { broadcast: { self: false } } });
      this.ch.on('broadcast', { event: 'sig' }, ({ payload }) => this.handle(payload));
      await new Promise(res => this.ch.subscribe(st => { if (st === 'SUBSCRIBED') res(); }));
    } else {
      this.bc = new BroadcastChannel(`cam-${this.room}`);
      this.bc.onmessage = e => this.handle(e.data);
    }
    this.post({ t: 'hello' });
  }
  post(msg) {
    const m = { ...msg, from: this.id, player: this.playerId };
    if (this.ch) this.ch.send({ type: 'broadcast', event: 'sig', payload: m });
    else if (this.bc) this.bc.postMessage(m);
  }

  // ---- eigene Kamera teilen ----
  async shareWebcam(deviceId) {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 1280 } } : { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
    this.setLocal(stream, () => stream.getTracks().forEach(t => t.stop()));
    return stream;
  }
  // vorhandenen Stream teilen (z. B. die Kamera des Kamera-Zählers) – wird beim Beenden nicht gestoppt
  async shareStream(stream) {
    if (!stream) throw new Error('Keine Kamera');
    this.setLocal(stream, () => { });
    return stream;
  }
  setLocal(stream, cleanup) {
    this.stopSharing(false);
    this.local = stream; this.cleanupSource = cleanup;
    this.post({ t: 'ready' }); // alle Zuschauer melden sich, wir schicken jedem ein Angebot
    if (this.spot) this.post({ t: 'spot', spot: this.spot });
  }
  // Wo das Bull in meinem Kamerabild liegt – an alle Zuschauer
  setSpot(spot) { this.spot = spot; if (this.local) this.post({ t: 'spot', spot }); }
  stopSharing(announce = true) {
    for (const pc of this.send.values()) pc.close();
    this.send.clear();
    if (this.cleanupSource) this.cleanupSource();
    this.cleanupSource = null; this.local = null;
    if (announce) this.post({ t: 'unshare' });
  }

  // ---- Signalisierung ----
  async handle(m) {
    if (this.closed || m.from === this.id || (m.to && m.to !== this.id)) return;
    try {
      if (m.t === 'hello') { if (this.local) { await this.offerTo(m.from); if (this.spot) this.post({ t: 'spot', spot: this.spot, to: m.from }); } }
      else if (m.t === 'spot') { this.spots.set(m.player, m.spot); this.onSpot(m.player, m.spot); }
      else if (m.t === 'ready') this.post({ t: 'hello', to: m.from });
      else if (m.t === 'offer') await this.acceptOffer(m);
      else if (m.t === 'answer') { const pc = this.send.get(m.from); if (pc) { await pc.setRemoteDescription(m.sdp); this.flush(`s:${m.from}`, pc); } }
      else if (m.t === 'ice') {
        const key = m.dir === 's' ? `r:${m.from}` : `s:${m.from}`;
        const pc = m.dir === 's' ? this.recv.get(m.from) : this.send.get(m.from);
        if (pc && pc.remoteDescription) await pc.addIceCandidate(m.c);
        else { if (!this.pending.has(key)) this.pending.set(key, []); this.pending.get(key).push(m.c); }
      }
      else if (m.t === 'unshare' || m.t === 'bye') {
        const pc = this.recv.get(m.from); if (pc) { pc.close(); this.recv.delete(m.from); }
        if (m.t === 'bye') { const s = this.send.get(m.from); if (s) { s.close(); this.send.delete(m.from); } }
        this.streams.delete(m.player); this.onRemoteGone(m.player, m.from);
      }
    } catch (e) { console.warn('Kamera-Signal', e); }
  }
  async flush(key, pc) { for (const c of this.pending.get(key) || []) { try { await pc.addIceCandidate(c); } catch { } } this.pending.delete(key); }

  async offerTo(peer) {
    const old = this.send.get(peer); if (old) old.close();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.send.set(peer, pc);
    this.local.getTracks().forEach(t => pc.addTrack(t, this.local));
    pc.onicecandidate = e => e.candidate && this.post({ t: 'ice', dir: 's', to: peer, c: e.candidate.toJSON() });
    await pc.setLocalDescription(await pc.createOffer());
    this.post({ t: 'offer', to: peer, sdp: pc.localDescription.toJSON() });
  }
  async acceptOffer(m) {
    const old = this.recv.get(m.from); if (old) old.close();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.recv.set(m.from, pc);
    pc.ontrack = e => { this.streams.set(m.player, e.streams[0]); this.onRemote(m.player, e.streams[0], m.from); };
    pc.onicecandidate = e => e.candidate && this.post({ t: 'ice', dir: 'r', to: m.from, c: e.candidate.toJSON() });
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) { this.streams.delete(m.player); this.onRemoteGone(m.player, m.from); } };
    await pc.setRemoteDescription(m.sdp);
    this.flush(`r:${m.from}`, pc);
    await pc.setLocalDescription(await pc.createAnswer());
    this.post({ t: 'answer', to: m.from, sdp: pc.localDescription.toJSON() });
  }

  close() {
    this.post({ t: 'bye' });
    this.closed = true;
    this.stopSharing(false);
    for (const pc of this.recv.values()) pc.close();
    this.recv.clear();
    if (this.ch) getSupabase().removeChannel(this.ch);
    if (this.bc) this.bc.close();
  }
}

export async function listWebcams() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch { return []; }
}
