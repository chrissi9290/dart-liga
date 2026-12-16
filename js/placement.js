// Einstufungsspiel: Hinweis-Karte für Ligen- und Trainingsseite
import { auth, players } from './store.js';
import { num } from './ui.js';
import { PLACEMENT } from './bot.js';

export const myPlacement = () => {
  const p = auth.user && players.get(auth.user.id);
  return p?.placement_avg != null ? +p.placement_avg : null;
};

export function placementCard() {
  if (!auth.user) return '';
  const avg = myPlacement();
  if (avg != null) return `<div class="card plc-card done"><div class="plc-ico">🧭</div><div><b>Deine Einstufung: <span style="color:var(--gold)">Ø ${num(avg)}</span></b>
    <div class="muted">Danach richtet sich, in welche Liga du bei der nächsten Saison kommst.</div></div></div>`;
  return `<div class="card plc-card"><div class="plc-ico">🧭</div><div style="flex:1;min-width:220px"><h2 class="mb0">Einstufungsspiel</h2>
    <p class="muted" style="margin:6px 0 0">Bevor du in einer Liga spielst, zeigt ein Spiel gegen den Computer, welche Liga zu dir passt:
    501 Double-Out, Best of ${PLACEMENT.legs * 2 - 1}, Gegner mit Ø ${PLACEMENT.avg}. Dein Average entscheidet – so spielst du gegen Gegner auf deinem Niveau.</p></div>
    <a class="btn primary" href="#/lokal/placement=1">Einstufungsspiel spielen</a></div>`;
}
