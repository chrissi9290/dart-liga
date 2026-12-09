// Dekoratives Dartboard für die Bühne der Startseite (Ringe und Spinnennetz als Linien-Grafik)
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const R = { bull: 6.35, outerBull: 16, tIn: 99, tOut: 107, dIn: 162, dOut: 170, num: 192 };

const pt = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [r * Math.cos(a), r * Math.sin(a)]; };
function arc(r1, r2, a1, a2) {
  const [x1, y1] = pt(r2, a1), [x2, y2] = pt(r2, a2), [x3, y3] = pt(r1, a2), [x4, y4] = pt(r1, a1);
  return `M${x1.toFixed(2)},${y1.toFixed(2)} A${r2},${r2} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${x3.toFixed(2)},${y3.toFixed(2)} A${r1},${r1} 0 0 0 ${x4.toFixed(2)},${y4.toFixed(2)}Z`;
}

export function boardArt() {
  let rings = '', singles = '', wires = '', nums = '';
  ORDER.forEach((n, i) => {
    const a1 = i * 18 - 9, a2 = a1 + 18, even = i % 2 === 0;
    singles += `<path class="ba-s ${even ? 'dark' : 'light'}" d="${arc(R.outerBull, R.tIn, a1, a2)} ${arc(R.tOut, R.dIn, a1, a2)}"/>`;
    rings += `<path class="ba-r ${even ? 'red' : 'green'}" style="--i:${i}" d="${arc(R.tIn, R.tOut, a1, a2)}"/><path class="ba-r ${even ? 'red' : 'green'}" style="--i:${i}" d="${arc(R.dIn, R.dOut, a1, a2)}"/>`;
    const [x1, y1] = pt(R.outerBull, a1), [x2, y2] = pt(R.dOut, a1);
    wires += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    const [nx, ny] = pt(R.num, i * 18);
    nums += `<text x="${nx.toFixed(1)}" y="${ny.toFixed(1)}">${n}</text>`;
  });
  const circles = [R.outerBull, R.tIn, R.tOut, R.dIn, R.dOut].map(r => `<circle r="${r}"/>`).join('');
  return `<svg class="boardart" viewBox="-215 -215 430 430" aria-hidden="true" focusable="false">
    <circle class="ba-back" r="212"/>
    <g class="ba-singles">${singles}</g>
    <g class="ba-rings">${rings}</g>
    <circle class="ba-ob" r="${R.outerBull}"/><circle class="ba-bull" r="${R.bull}"/>
    <g class="ba-wires">${wires}${circles}</g>
    <g class="ba-nums">${nums}</g>
  </svg>`;
}
