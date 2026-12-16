// DartPulse-Urkunde als PDF (A4 quer). Läuft in der Edge Function (Deno) und lokal in Node.
// pdf-lib wird hereingereicht; die Schrift kommt als Vektorformen (fonts/cert-glyphs.json),
// dadurch braucht es kein Schrift-Einbetten und die Urkunde sieht überall gleich aus.
//
// data: { place: 1|2|3, name, kind: 'tournament'|'league', event, dateText, stats: [[wert, label], …], code, site }

const W = 842, H = 595;
const NUMS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const METAL = {
  1: { name: 'Gold', hi: [1, .9, .62], mid: [.91, .74, .38], lo: [.55, .4, .16] },
  2: { name: 'Silber', hi: [.96, .97, 1], mid: [.78, .81, .87], lo: [.42, .45, .52] },
  3: { name: 'Bronze', hi: [1, .78, .58], mid: [.83, .54, .32], lo: [.45, .26, .13] },
};

export async function buildCertificate(lib, glyphs, data) {
  const { PDFDocument, rgb } = lib;
  const doc = await PDFDocument.create();
  doc.setTitle(`Urkunde – ${data.place}. Platz – ${data.event}`);
  doc.setAuthor('DartPulse'); doc.setCreator('DartPulse'); doc.setSubject(`Urkunde für ${data.name}`);
  const page = doc.addPage([W, H]);
  const C = a => rgb(a[0], a[1], a[2]);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const M = METAL[data.place] || METAL[3];
  const INK = [.043, .051, .075], WHITE = [.96, .96, .98], MUTED = [.55, .58, .66];
  const RED = [1, .30, .37], ORANGE = [1, .54, .36];

  /* ---------- Text als Vektorformen ---------- */
  const width = (txt, font, size, track = 0) => {
    const g = glyphs[font]; let w = 0;
    for (const ch of String(txt)) w += ((g[ch] || g['?'])[0]) * size / 1000 + track;
    return w - (txt.length ? track : 0);
  };
  const text = (txt, x, y, font, size, color, { track = 0, opacity = 1, align = 'left' } = {}) => {
    const g = glyphs[font]; let px = x;
    if (align !== 'left') px -= width(txt, font, size, track) / (align === 'center' ? 2 : 1);
    for (const ch of String(txt)) {
      const gl = g[ch] || g['?'];
      if (gl[1]) page.drawSvgPath(gl[1], { x: px, y, scale: size / 1000, color: C(color), opacity, borderWidth: 0 });
      px += gl[0] * size / 1000 + track;
    }
    return px;
  };
  const fit = (txt, font, size, max, min = 14) => { while (size > min && width(txt, font, size) > max) size -= 1; return size; };
  const circle = (x, y, r, color, opacity = 1, stroke) =>
    page.drawCircle({ x, y, size: r, color: color ? C(color) : undefined, opacity, borderColor: stroke ? C(stroke[0]) : undefined, borderWidth: stroke ? stroke[1] : 0, borderOpacity: stroke ? stroke[2] ?? 1 : 1 });
  const rect = (x, y, w, h, color, opacity = 1) => page.drawRectangle({ x, y, width: w, height: h, color: C(color), opacity });
  const line = (x1, y1, x2, y2, color, th = .6, opacity = 1) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color: C(color), thickness: th, opacity });
  // Ringsegment (Winkel in Grad, 0 = oben, im Uhrzeigersinn) als Pfad um (cx, cy)
  const wedge = (cx, cy, r1, r2, a1, a2, color, opacity = 1) => {
    const P = (r, a) => { const t = (a - 90) * Math.PI / 180; return `${(r * Math.cos(t)).toFixed(2)} ${(r * Math.sin(t)).toFixed(2)}`; };
    const d = `M ${P(r2, a1)} A ${r2} ${r2} 0 0 1 ${P(r2, a2)} L ${P(r1, a2)} A ${r1} ${r1} 0 0 0 ${P(r1, a1)} Z`;
    page.drawSvgPath(d, { x: cx, y: cy, color: C(color), opacity, borderWidth: 0 });
  };

  /* ---------- Hintergrund ---------- */
  rect(0, 0, W, H, INK);
  // weicher Lichtschein in Metallfarbe hinter der Scheibe
  const BX = 694, BY = 300, R = 210;
  for (let i = 0; i < 60; i++) circle(BX, BY, 470 - i * 6.5, mix(INK, M.mid, .5), .0075);
  // feine Lichtkante oben links in Markenfarben
  for (let i = 0; i < 30; i++) circle(-40, H + 40, 280 - i * 8, mix(INK, RED, .6), .006);

  /* ---------- Dartscheibe ---------- */
  const r = f => R * f / 170;
  circle(BX, BY, R * 1.25, [.07, .08, .11]);                  // Zahlenring
  circle(BX, BY, R * 1.25, null, 1, [M.mid, 1.2, .55]);
  circle(BX, BY, R * 1.25 + 7, null, 1, [M.mid, .4, .3]);
  const S1 = [.075, .085, .115], S2 = [.12, .135, .17];
  const RD = mix([.25, .05, .08], RED, .35), GR = mix([.04, .17, .13], [.18, .86, .6], .28);
  for (let i = 0; i < 20; i++) {
    const a1 = i * 18 - 9, a2 = a1 + 18, even = i % 2 === 0;
    wedge(BX, BY, r(15.9), r(99), a1, a2, even ? S1 : S2);
    wedge(BX, BY, r(99), r(107), a1, a2, even ? RD : GR);
    wedge(BX, BY, r(107), r(162), a1, a2, even ? S1 : S2);
    wedge(BX, BY, r(162), r(170), a1, a2, even ? RD : GR);
  }
  // Drähte
  for (const f of [15.9, 99, 107, 162, 170]) circle(BX, BY, r(f), null, 1, [M.mid, .5, .45]);
  for (let i = 0; i < 20; i++) {
    const t = (i * 18 - 9 - 90) * Math.PI / 180;
    line(BX + r(15.9) * Math.cos(t), BY - r(15.9) * Math.sin(t), BX + r(170) * Math.cos(t), BY - r(170) * Math.sin(t), M.mid, .5, .45);
  }
  // Zahlen
  for (let i = 0; i < 20; i++) {
    const t = (i * 18 - 90) * Math.PI / 180, rr = R * 1.125, s = 13;
    const x = BX + rr * Math.cos(t), y = BY - rr * Math.sin(t) - s * .36;
    text(String(NUMS[i]), x, y, 'um', s, M.mid, { align: 'center', opacity: .75 });
  }

  /* ---------- Medaille im Bull ---------- */
  const MR = 62;
  // Bänder
  const ribbon = (dx, col) => page.drawSvgPath(`M ${dx - 17} 0 L ${dx + 17} 0 L ${dx + 17 + dx * .25} 92 L ${dx + dx * .25} 78 L ${dx - 17 + dx * .25} 92 Z`,
    { x: BX, y: BY - MR * .55, color: C(col), borderWidth: 0 });
  ribbon(-24, mix(RED, INK, .15)); ribbon(24, mix(RED, INK, .32));
  circle(BX + 2, BY - 4, MR + 4, [0, 0, 0], .45);              // Schatten
  for (let i = 0; i <= 18; i++) circle(BX, BY, MR - i * 1.1, mix(M.lo, M.hi, i / 18));
  circle(BX, BY, MR - 9, mix(M.lo, M.mid, .35));
  for (let i = 0; i <= 12; i++) circle(BX - i * .35, BY + i * .35, MR - 11 - i * 1.3, mix(M.mid, M.hi, i / 12 * .8));
  circle(BX, BY, MR - 9, null, 1, [M.lo, 1.2, .9]);
  circle(BX, BY, MR, null, 1, [M.hi, .8, .8]);
  // Glanzlicht
  const pn = String(data.place);
  text(pn, BX, BY - 19, 'ub', 54, mix(M.lo, INK, .45), { align: 'center' });
  text('PLATZ', BX, BY - 33, 'is', 8, mix(M.lo, INK, .4), { align: 'center', track: 2.2 });

  /* ---------- Rahmen ---------- */
  page.drawRectangle({ x: 18, y: 18, width: W - 36, height: H - 36, borderColor: C(M.mid), borderWidth: .9, borderOpacity: .7, opacity: 0 });
  page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: C(M.mid), borderWidth: .3, borderOpacity: .45, opacity: 0 });
  for (const [x, y, sx, sy] of [[18, 18, 1, 1], [W - 18, 18, -1, 1], [18, H - 18, 1, -1], [W - 18, H - 18, -1, -1]]) {
    line(x, y, x + 46 * sx, y, M.hi, 2.2); line(x, y, x, y + 46 * sy, M.hi, 2.2);
  }

  /* ---------- Textspalte ---------- */
  const L = 62, MAXW = 360;
  // Logo
  circle(L + 9, 528, 9, RED); circle(L + 9, 528, 5.5, INK); circle(L + 9, 528, 2.4, ORANGE);
  const lx = text('Dart', L + 26, 522, 'um', 15, WHITE);
  text('Pulse', lx, 522, 'ub', 15, RED);

  text('Urkunde', L - 2, 436, 'ub', 58, M.mid);
  line(L, 418, L + 64, 418, M.mid, 2);
  text(data.kind === 'league' ? 'Ligawertung' : 'Turnierwertung', L + 76, 414.5, 'is', 10, M.mid, { track: 1.2, opacity: .9 });

  text('verliehen an', L, 372, 'ir', 13, MUTED);
  const ns = fit(data.name, 'ub', 40, MAXW, 18);
  text(data.name, L - 1, 330, 'ub', ns, WHITE);

  const placeTxt = `${data.place}. Platz`;
  const px = text(placeTxt, L, 276, 'ub', 26, M.hi);
  text(data.place === 1 ? (data.kind === 'league' ? '  · Ligasieg' : '  · Turniersieg') : '', px, 276, 'um', 14, M.mid, { opacity: .85 });
  const ev = `${data.kind === 'league' ? 'in der Liga' : 'beim Turnier'} „${data.event}“`;
  text(ev, L, 248, 'is', fit(ev, 'is', 15, MAXW, 10), WHITE, { opacity: .92 });
  if (data.dateText) text(data.dateText, L, 228, 'ir', 11.5, MUTED);

  // Werte
  const st = (data.stats || []).slice(0, 4);
  let sx = L;
  st.forEach(([v, lab], i) => {
    if (i) line(sx - 14, 132, sx - 14, 172, M.mid, .5, .45);
    text(String(v), sx, 150, 'ub', 21, WHITE);
    text(lab, sx, 135, 'ir', 9.5, MUTED);
    sx += Math.max(width(String(v), 'ub', 21), width(lab, 'ir', 9.5)) + 30;
  });

  // Aussteller und Datum
  const lead = data.kind === 'league' ? 'Ligaleitung' : 'Turnierleitung';
  text('DartPulse', L, 90, 'um', 13, M.mid);
  line(L, 82, L + 170, 82, M.mid, .6, .8);
  text(`${lead} DartPulse`, L, 68, 'ir', 9, MUTED);
  text(data.issued || '', L + 210, 90, 'um', 13, M.mid);
  line(L + 210, 82, L + 320, 82, M.mid, .6, .8);
  text('Ausgestellt am', L + 210, 68, 'ir', 9, MUTED);

  // Fußzeile rechts
  const foot = `${(data.site || 'dartpulse.de').replace(/^https?:\/\//, '').replace(/\/$/, '')}${data.code ? '  ·  Nr. ' + data.code : ''}`;
  text(foot, W - 40, 34, 'ir', 8, MUTED, { align: 'right', opacity: .8 });

  return await doc.save();
}
