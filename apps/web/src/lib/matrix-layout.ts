/**
 * Layout da matriz de materialidade: junta temas com a mesma posição num ponto só e escolhe,
 * para cada rótulo, um lado livre (sem cobrir outro rótulo ou ponto). Usado na tela e no PDF.
 */
export interface MatrixItem<T> { cx: number; cy: number; items: T[]; label: string; lx: number; ly: number; anchor: 'start' | 'end'; leader: boolean }

type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function layoutMatrix<T>(
  points: { item: T; cx: number; cy: number; code: string }[],
  opts: { r: number; charW: number; lineH: number; bounds: Box; maxCodes?: number },
): MatrixItem<T>[] {
  const { r, charW, lineH, bounds } = opts;
  const maxCodes = opts.maxCodes ?? 3;
  // 1) Mesma posição (até 1/4 do raio): um ponto só, com os códigos juntos.
  const groups: { cx: number; cy: number; items: T[]; codes: string[] }[] = [];
  for (const p of [...points].sort((a, b) => a.code.localeCompare(b.code))) {
    const g = groups.find((x) => Math.abs(x.cx - p.cx) < r / 4 && Math.abs(x.cy - p.cy) < r / 4);
    if (g) { g.items.push(p.item); g.codes.push(p.code); } else groups.push({ cx: p.cx, cy: p.cy, items: [p.item], codes: [p.code] });
  }
  // 2) Rótulos: tenta direita-acima, direita-abaixo, esquerda-acima, esquerda-abaixo, direita, esquerda, acima, abaixo.
  const taken: Box[] = groups.map((g) => ({ x: g.cx - r, y: g.cy - r, w: 2 * r, h: 2 * r }));
  const gap = r + 2;
  return groups
    .map((g) => ({ g, n: g.codes.length }))
    .sort((a, b) => b.n - a.n || a.g.cy - b.g.cy)
    .map(({ g }) => {
      const label = g.codes.length > maxCodes ? `${g.codes.slice(0, maxCodes).join(' · ')} +${g.codes.length - maxCodes}` : g.codes.join(' · ');
      const w = label.length * charW;
      // Anéis cada vez mais longe do ponto; do segundo em diante o rótulo ganha uma linha até o ponto.
      const tries: { t: [number, number, 'start' | 'end']; ring: number }[] = [];
      for (let ring = 0; ring < 4; ring++) {
        const d = gap + ring * lineH;
        const up = g.cy - d * 0.6, down = g.cy + d * 0.6 + lineH * 0.7, mid = g.cy + lineH * 0.35;
        for (const t of [[g.cx + d, up, 'start'], [g.cx + d, down, 'start'], [g.cx - d, up, 'end'], [g.cx - d, down, 'end'], [g.cx + d, mid, 'start'], [g.cx - d, mid, 'end'], [g.cx - w / 2, g.cy - d - 2, 'start'], [g.cx - w / 2, g.cy + d + lineH, 'start']] as [number, number, 'start' | 'end'][]) tries.push({ t, ring });
      }
      const boxOf = ([lx, ly, a]: [number, number, 'start' | 'end']): Box => ({ x: a === 'start' ? lx : lx - w, y: ly - lineH * 0.8, w, h: lineH });
      const inside = (b: Box) => b.x >= bounds.x && b.y >= bounds.y && b.x + b.w <= bounds.x + bounds.w && b.y + b.h <= bounds.y + bounds.h;
      const isOwnDot = (o: Box) => o.x === g.cx - r && o.y === g.cy - r && o.w === 2 * r;
      const cost = (b: Box) => taken.reduce((n, o) => n + (!isOwnDot(o) && hit(o, b) ? 1 : 0), 0);
      // Primeiro lugar livre; sem nenhum livre, o que cobre menos coisas.
      let best = tries[0], bestCost = Infinity;
      for (const c of tries) {
        const b = boxOf(c.t);
        if (!inside(b)) continue;
        const k = cost(b);
        if (k === 0) { best = c; bestCost = 0; break; }
        if (k < bestCost) { best = c; bestCost = k; }
      }
      const free = best.t;
      taken.push(boxOf(free));
      return { cx: g.cx, cy: g.cy, items: g.items, label, lx: free[0], ly: free[1], anchor: free[2], leader: best.ring > 0 };
    });
}
