// Video- und Sprachchat per Webcam im Online-Spiel.
// Eigener WebRTC-Raum (neben der Board-Kamera), Mikrofon und Kamera lassen sich jederzeit abschalten.
import { CamLink } from './camera.js';
import { pname } from './store.js';
import { esc, toast } from './ui.js';

export class FaceChat {
  constructor({ room, playerId, opponentId }) {
    this.room = `${room}-face`; this.playerId = playerId; this.opponentId = opponentId;
    this.link = null; this.local = null; this.remote = null; this.mic = true; this.camOn = true; this.oppMuted = false; this.min = false;
    this.el = document.createElement('div');
    this.el.className = 'facechat';
    document.body.appendChild(this.el);
    this.render();
  }
  async ensureLink() {
    if (this.link) return;
    this.link = new CamLink({
      room: this.room, playerId: this.playerId,
      onRemote: (pid, stream) => { this.remote = stream; this.render(); },
      onRemoteGone: () => { this.remote = null; this.render(); },
    });
    await this.link.join();
  }
  async start() {
    try {
      await this.ensureLink();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.local = stream;
      this.link.setLocal(stream, () => stream.getTracks().forEach(t => t.stop()));
      this.mic = true; this.camOn = true;
      this.render();
    } catch (e) {
      toast(e?.name === 'NotAllowedError' ? 'Kamera oder Mikrofon wurde nicht erlaubt. Erlaube den Zugriff in der Adresszeile des Browsers.' : 'Webcam oder Mikrofon nicht gefunden', true);
    }
  }
  async watch() { await this.ensureLink(); } // nur Gegner sehen und hören, ohne selbst zu senden
  stop() { if (this.link) this.link.stopSharing(); this.local = null; this.render(); }
  toggleMic() { this.mic = !this.mic; this.local?.getAudioTracks().forEach(t => { t.enabled = this.mic; }); this.render(); }
  toggleCam() { this.camOn = !this.camOn; this.local?.getVideoTracks().forEach(t => { t.enabled = this.camOn; }); this.render(); }
  render() {
    const opp = esc(pname(this.opponentId));
    this.el.classList.toggle('min', this.min);
    this.el.innerHTML = `<div class="fc-head"><span>Video-Chat</span><button class="fc-x" data-fc="min" aria-label="${this.min ? 'Video-Chat aufklappen' : 'Video-Chat einklappen'}">${this.min ? '▴' : '▾'}</button></div>
      <div class="fc-body">
        <div class="fc-remote">${this.remote ? '<video autoplay playsinline></video>' : `<div class="fc-wait">${opp} hat die Kamera noch nicht an</div>`}<span class="fc-name">${opp}</span>
          ${this.remote ? `<button class="fc-btn fc-corner" data-fc="oppmute" aria-label="${this.oppMuted ? 'Ton des Gegners einschalten' : 'Gegner stumm schalten'}">${this.oppMuted ? 'Ton an' : 'Stumm'}</button>` : ''}</div>
        ${this.local ? '<video class="fc-self" autoplay playsinline muted></video>' : ''}
        <div class="fc-bar">${this.local ? `
          <button class="fc-btn ${this.mic ? '' : 'off'}" data-fc="mic">${this.mic ? 'Mikro an' : 'Mikro aus'}</button>
          <button class="fc-btn ${this.camOn ? '' : 'off'}" data-fc="cam">${this.camOn ? 'Kamera an' : 'Kamera aus'}</button>
          <button class="fc-btn danger" data-fc="stop">Beenden</button>` : '<button class="fc-btn go" data-fc="start">Kamera und Mikro einschalten</button>'}</div>
      </div>`;
    const rv = this.el.querySelector('.fc-remote video');
    if (rv) { rv.srcObject = this.remote; rv.muted = this.oppMuted; rv.play().catch(() => { rv.muted = true; this.oppMuted = true; rv.play().catch(() => {}); this.renderMuteHint(); }); }
    const sv = this.el.querySelector('.fc-self'); if (sv) sv.srcObject = this.local;
    this.el.querySelectorAll('[data-fc]').forEach(b => b.onclick = () => {
      const a = b.dataset.fc;
      if (a === 'start') this.start();
      if (a === 'stop') this.stop();
      if (a === 'mic') this.toggleMic();
      if (a === 'cam') this.toggleCam();
      if (a === 'oppmute') { this.oppMuted = !this.oppMuted; this.render(); }
      if (a === 'min') { this.min = !this.min; this.render(); }
    });
  }
  // Browser blockiert Ton ohne Klick: Hinweis-Knopf zeigen
  renderMuteHint() { const b = this.el.querySelector('[data-fc="oppmute"]'); if (b) { b.textContent = 'Ton an'; b.classList.add('go'); } }
  destroy() { try { this.link?.close(); } catch { } this.el.remove(); }
}
