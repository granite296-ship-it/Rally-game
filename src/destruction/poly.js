// Операции над выпуклыми 2D-многоугольниками. Формат: плоский массив [x0,y0,x1,y1,...], обход CCW.

export function polyArea(p) {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return a * 0.5;
}

export function polyCentroid(p) {
  let a = 0, cx = 0, cy = 0;
  // считаем относительно первой вершины — так точнее для мелких кусков
  const ox = p[0], oy = p[1];
  for (let i = 2, n = p.length; i + 2 < n + 0; i += 2) {
    const x0 = p[i] - ox, y0 = p[i + 1] - oy, x1 = p[i + 2] - ox, y1 = p[i + 3] - oy;
    const k = x0 * y1 - x1 * y0;
    a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
  }
  if (Math.abs(a) < 1e-12) return [ox, oy];
  return [ox + cx / (3 * a), oy + cy / (3 * a)];
}

/** Отсечь полуплоскостью: остаётся часть, где nx*x + ny*y <= d. Вернёт null, если ничего не осталось. */
export function clipHalfPlane(p, nx, ny, d) {
  const n = p.length;
  let anyOut = false, anyIn = false;
  for (let i = 0; i < n; i += 2) {
    if (nx * p[i] + ny * p[i + 1] - d > 1e-9) anyOut = true; else anyIn = true;
  }
  if (!anyOut) return p;
  if (!anyIn) return null;
  const out = [];
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    const da = nx * p[i] + ny * p[i + 1] - d, db = nx * p[j] + ny * p[j + 1] - d;
    if (da <= 1e-9) out.push(p[i], p[i + 1]);
    if ((da > 1e-9 && db < -1e-9) || (da < -1e-9 && db > 1e-9)) {
      const t = da / (da - db);
      out.push(p[i] + (p[j] - p[i]) * t, p[i + 1] + (p[j + 1] - p[i + 1]) * t);
    }
  }
  return dedupe(out);
}

function dedupe(p) {
  const out = [];
  for (let i = 0; i < p.length; i += 2) {
    const k = out.length;
    if (k && Math.abs(out[k - 2] - p[i]) < 1e-5 && Math.abs(out[k - 1] - p[i + 1]) < 1e-5) continue;
    out.push(p[i], p[i + 1]);
  }
  const k = out.length;
  if (k > 2 && Math.abs(out[k - 2] - out[0]) < 1e-5 && Math.abs(out[k - 1] - out[1]) < 1e-5) out.length = k - 2;
  return out.length >= 6 ? out : null;
}

export function pointInPoly(p, x, y, eps = 1e-4) {
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    const ex = p[j] - p[i], ey = p[j + 1] - p[i + 1];
    const c = ex * (y - p[i + 1]) - ey * (x - p[i]);
    if (c < -eps * Math.hypot(ex, ey)) return false;
  }
  return true;
}

/** Расстояние от точки до многоугольника (0, если внутри). */
export function distToPoly(p, x, y) {
  let inside = true, best = Infinity;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    const ex = p[j] - p[i], ey = p[j + 1] - p[i + 1];
    const wx = x - p[i], wy = y - p[i + 1];
    if (ex * wy - ey * wx < 0) inside = false;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
    const dx = wx - ex * t, dy = wy - ey * t;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return inside ? 0 : Math.sqrt(best);
}

/**
 * Разрезать выпуклый многоугольник диаграммой Вороного по общему набору точек.
 * sites — [[x,y],...]. Один и тот же набор можно применять к соседним кускам: швы совпадут.
 */
export function voronoiSplit(poly, sites) {
  const res = [], m = poly.length;
  if (sites.length < 2) return [poly];
  // хозяином точки куска может быть только точка не дальше «ближайшая + два радиуса» от его середины: остальные не нужны
  let cx = 0, cy = 0, r = 0, d0 = 1e18; for (let i = 0; i < m; i += 2) { cx += poly[i]; cy += poly[i + 1]; } cx /= m / 2; cy /= m / 2;
  for (let i = 0; i < m; i += 2) r = Math.max(r, Math.hypot(poly[i] - cx, poly[i + 1] - cy));
  for (const s of sites) { const dx = s[0] - cx, dy = s[1] - cy, d = dx * dx + dy * dy; if (d < d0) d0 = d; }
  const lim = (Math.sqrt(d0) + 2 * r + 1e-6) ** 2, F = sites.filter((s) => (s[0] - cx) ** 2 + (s[1] - cy) ** 2 <= lim), n = F.length;
  if (n < 2) return [poly];
  // точки по клеткам: соседей ищем кольцами вокруг, а не сортировкой всех со всеми
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const s of F) { x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]); y0 = Math.min(y0, s[1]); y1 = Math.max(y1, s[1]); }
  const g = Math.max(0.05, Math.sqrt(Math.max(1e-4, (x1 - x0) * (y1 - y0)) / n) * 1.3), W = Math.min(64, Math.floor((x1 - x0) / g) + 1), H = Math.min(64, Math.floor((y1 - y0) / g) + 1), box = new Array(W * H);
  const ix = (x) => Math.min(W - 1, Math.floor((x - x0) / g)), iy = (y) => Math.min(H - 1, Math.floor((y - y0) / g));
  F.forEach((s, i) => { const k = iy(s[1]) * W + ix(s[0]); (box[k] ??= []).push(i); });
  for (let i = 0; i < n; i++) {
    const sx = F[i][0], sy = F[i][1], a = ix(sx), b = iy(sy), far = Math.max(a, W - 1 - a, b, H - 1 - b); let cell = poly;
    for (let ring = 0; ring <= far && cell; ring++) {
      let rm = 0; for (let q = 0; q < cell.length; q += 2) { const dx = cell[q] - sx, dy = cell[q + 1] - sy, d = dx * dx + dy * dy; if (d > rm) rm = d; }
      if (ring > 1 && ((ring - 1) * g) ** 2 > 4 * rm) break; // дальше биссектрисы уже не достают до куска
      for (let y = b - ring; y <= b + ring && cell; y++) { if (y < 0 || y >= H) continue; const edge = y === b - ring || y === b + ring;
        for (let x = a - ring; x <= a + ring && cell; x += edge || !ring ? 1 : 2 * ring) { if (x < 0 || x >= W) continue; const B = box[y * W + x]; if (!B) continue;
          for (const j of B) {
            if (j === i) continue; const tx = F[j][0], ty = F[j][1], nx = tx - sx, ny = ty - sy, l2 = nx * nx + ny * ny; if (l2 > 4 * rm || l2 < 1e-12) continue; const l = Math.sqrt(l2);
            cell = clipHalfPlane(cell, nx / l, ny / l, ((tx * tx + ty * ty) - (sx * sx + sy * sy)) / (2 * l)); if (!cell) break;
          } } }
    }
    if (cell) res.push(cell);
  }
  return res;
}

/** Прямоугольник с прямоугольными проёмами -> набор непересекающихся прямоугольников. */
export function rectWithHoles(w, h, holes) {
  const xs = new Set([0, w]);
  for (const o of holes) { xs.add(o.x); xs.add(o.x + o.w); }
  const xa = [...xs].filter((x) => x >= 0 && x <= w).sort((a, b) => a - b);
  const rects = [];
  let prev = [];
  for (let i = 0; i + 1 < xa.length; i++) {
    const x0 = xa[i], x1 = xa[i + 1];
    if (x1 - x0 < 1e-6) continue;
    const cut = holes.filter((o) => o.x < x1 - 1e-6 && o.x + o.w > x0 + 1e-6).sort((a, b) => a.y - b.y);
    const spans = [];
    let y = 0;
    for (const o of cut) { if (o.y > y + 1e-6) spans.push([y, o.y]); y = Math.max(y, o.y + o.h); }
    if (y < h - 1e-6) spans.push([y, h]);
    const cur = spans.map(([a, b]) => {
      const m = prev.find((r) => r.y0 === a && r.y1 === b);
      if (m) { m.x1 = x1; return m; }
      const r = { x0, x1, y0: a, y1: b };
      rects.push(r);
      return r;
    });
    prev = cur;
  }
  return rects.map((r) => [r.x0, r.y0, r.x1, r.y0, r.x1, r.y1, r.x0, r.y1]);
}
