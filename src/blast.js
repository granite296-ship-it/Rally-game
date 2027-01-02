// Что делает снаряд. R — дыра в бетоне, scar — сколько отделки отбито, rays — осколки, yard — волна по двору,
// glass — докуда волна бьёт окна (не дальше 200 м), vent — какой кусок стены выносит, если рвануло внутри,
// wave — докуда волна и осколки ломают стены внутри дома,
// nip — граната: 50–60 граммов взрывчатки кладку не ломают, а выкрашивают; сколько их нужно на пару кирпичей, решает DestructionWorld.nibble,
// frags — сколько тяжёлых осколков даёт корпус,
// fog — объёмный взрыв: облако затекает внутрь, низкие здания рядом складываются целиком,
// fire/fireR — шанс и радиус поджога; остальное см. DestructionWorld.explode
export const BLAST = {
  frag: { R: 0.8, jet: 0.25, glass: 28, wave: 1.3, vent: 0, decor: 1.05, props: 2.3, push: 1, rays: 120, scar: 3.5, soot: 2.3, fire: 0.03, fireR: 3.4, yard: 1, fx: 1, pit: 1.05 },
  heat: { R: 0.45, jet: 0.1, glass: 14, wave: 0.8, vent: 0, decor: 0.62, props: 1.2, push: 0.5, rays: 34, scar: 1.9, soot: 1.4, fire: 0.16, fireR: 2, yard: 0.65, fx: 0.62, pit: 0.6 },
  tbg: { R: 1.05, jet: 0, glass: 60, wave: 2.8, vent: 1.1, decor: 1.75, props: 4.2, push: 2.4, bias: 0.25, panels: 2.2, rays: 26, scar: 4.8, soot: 4.4, fire: 1, fireR: 7, yard: 1.7, fx: 1, pit: 0.9 },
  tank: { R: 0.8, jet: 0, glass: 22, wave: 2.6, vent: 1.7, decor: 0.9, props: 1.6, push: 0.9, rays: 20, scar: 2.4, soot: 2.2, fire: 0.9, fireR: 3.4, yard: 0.8, fx: 0.75, pit: 0.6 },
  charge: { R: 1, jet: 0.15, glass: 40, wave: 2, vent: 0.8, decor: 1, props: 2, push: 0.9, rays: 44, scar: 2.9, soot: 1.9, fire: 0.15, fireR: 2.4, yard: 0.9, fx: 0.85, pit: 1.2 },
  bit: { R: 0.55, jet: 0.15, glass: 16, wave: 0.8, vent: 0.35, decor: 0.8, props: 1.4, push: 0.6, rays: 12, scar: 2, soot: 1.3, fire: 0.1, fireR: 1.6, yard: 0.55, fx: 0.55, pit: 0.6 },
  s8: { frags: 900, R: 1.15, jet: 0.3, glass: 34, wave: 2.5, vent: 1.5, decor: 0.9, props: 1.8, push: 0.8, rays: 18, scar: 2.4, soot: 1.7, fire: 0.2, fireR: 2, yard: 0.7, fx: 0.7, pit: 0.8 },
  gsh: { R: 0.45, jet: 0.2, glass: 7, vent: 0, decor: 0.45, props: 0.8, push: 0.35, rays: 5, scar: 0.9, soot: 0.6, fire: 0.05, fireR: 1, yard: 0.3, fx: 0.32, pit: 0.35 },
  // стрелковое и ручное: подствольная граната, Ф-1, дрон с кумулятивной, снаряд до 122 мм
  vog: { nip: 1, R: 0.5, jet: 0, glass: 15, wave: 0, vent: 0, decor: 0.75, props: 1.5, push: 0.6, rays: 40, scar: 1.4, soot: 1.2, fire: 0.015, fireR: 1.6, yard: 0.55, fx: 0.5, pit: 0.45 },
  f1: { nip: 1, R: 0.5, jet: 0, glass: 14, wave: 0, vent: 0, decor: 0.7, props: 1.9, push: 0.7, rays: 110, scar: 1.5, soot: 1, fire: 0.012, fireR: 1.5, yard: 0.6, fx: 0.5, pit: 0.4 },
  fpv: { R: 0.7, jet: 0.35, glass: 30, wave: 1.2, vent: 0.4, decor: 0.95, props: 2, push: 0.9, rays: 44, scar: 2.6, soot: 1.8, fire: 0.4, fireR: 2.4, yard: 0.9, fx: 0.85, pit: 0.8 },
  tandem: { R: 0.65, jet: 0.3, glass: 28, wave: 1.3, vent: 0.5, decor: 1, props: 2.2, push: 1, rays: 50, scar: 2.8, soot: 1.9, fire: 0.3, fireR: 2.6, yard: 1, fx: 0.9, pit: 0.8 },
  shell: { frags: 3000, R: 1.75, jet: 0.2, glass: 75, wave: 5.2, vent: 2.5, decor: 1.2, props: 2.9, push: 1.3, rays: 110, scar: 3.9, soot: 2.6, fire: 0.25, fireR: 3.2, yard: 1.45, fx: 1.2, pit: 1.6 },
  he84: { frags: 1400, R: 1.2, jet: 0.25, glass: 45, wave: 2.6, vent: 1, decor: 1.15, props: 2.6, push: 1.1, rays: 90, scar: 3.6, soot: 2.3, fire: 0.1, fireR: 3.2, yard: 1.15, fx: 1.05, pit: 1.2 }, // фугас «Карла Густава», 84 мм
  s13: { frags: 1800, R: 1.5, jet: 0.35, glass: 50, wave: 3.6, vent: 2, decor: 1.1, props: 2.4, push: 1.1, rays: 40, scar: 3.2, soot: 2.2, fire: 0.2, fireR: 2.6, yard: 1.1, fx: 1, pit: 1.2 },
  odab: { frags: 900, wave: 17, vent: 5, fog: 1, bomb: { core: 1.9, R: 7.2, panels: 13, glass: 200, decor: 5, props: 15, push: 7 }, rays: 24, scar: 13, soot: 9, fire: 1, fireR: 15, yard: 5, fx: 0 },
  deep: { frags: 3500, wave: 9, vent: 3.2, bomb: { core: 4.3, R: 5.8, panels: 7, glass: 110, decor: 2.6, props: 7, push: 5.5 }, rays: 120, scar: 8, soot: 6, fire: 0.3, fireR: 7, yard: 3.8, fx: 0 },
  drone: { own: 1, frags: 1500, wave: 4.6, vent: 2.1, bomb: { core: 1.35, R: 2.2, panels: 2.2, glass: 78, decor: 1.7, props: 4.4, push: 2, flat: 0.35 }, rays: 90, scar: 4.4, soot: 3.4, fire: 0.45, fireR: 4.5, yard: 1.5, fx: 0 }, // боевая часть 50 кг: выносит один этаж, перекрытия держат
  b250: { own: 1, frags: 4200, wave: 6.4, vent: 2.6, bomb: { core: 1.9, R: 3, panels: 4, glass: 130, decor: 2.2, props: 6.2, push: 3, flat: 0.8 }, rays: 130, scar: 6, soot: 4.5, fire: 0.4, fireR: 5.5, yard: 2.5, fx: 0 }, // 250-килограммовая: сто килограммов взрывчатки — пролом на два этажа, дом стоит
  isk: { own: 1, frags: 15000, wave: 16.5, vent: 5, bomb: { core: 4.5, R: 7, panels: 12.5, glass: 200, decor: 3.9, props: 13, push: 8, lift: 1, raze: 8 }, rays: 230, scar: 11.5, soot: 8.5, fire: 0.5, fireR: 11.5, yard: 5.4, fx: 0 }, // «Искандер»: крышу и верхний этаж подбрасывает, фасады с обеих сторон выносит
  b3000: { own: 1, frags: 26000, wave: 30, vent: 6, bomb: { core: 7.5, R: 12, panels: 24, glass: 200, decor: 6.5, props: 22, push: 10, flat: 1, raze: 32 }, rays: 260, scar: 17, soot: 13, fire: 0.6, fireR: 16, yard: 9, fx: 0 }, // 1400 кг: шестьдесят метров дома до земли вместе с соседними секциями, дальше он стоит без фасадов
  b500: { own: 1, frags: 8500, wave: 12.5, vent: 3.8, bomb: { core: 3.4, R: 5.1, panels: 8.7, glass: 178, decor: 3.1, props: 10.2, push: 5.2, raze: 4.6 }, rays: 214, scar: 9.2, soot: 6.6, fire: 0.5, fireR: 9.2, yard: 4.3, fx: 0 }, // 200 кг взрывчатки: складывает подъезд от места удара до крыши
  b1000: { own: 1, frags: 15000, wave: 16, vent: 4.8, bomb: { core: 4.2, R: 6.4, panels: 10.8, glass: 200, decor: 3.8, props: 13, push: 8, raze: 8 }, rays: 240, scar: 11.5, soot: 8.3, fire: 0.5, fireR: 11.5, yard: 5.4, fx: 0 }, // 450 кг: подъезд целиком
  b1500: { own: 1, frags: 20000, wave: 18, vent: 5.3, bomb: { core: 4.9, R: 7.4, panels: 12.5, glass: 200, decor: 4.3, props: 14.5, push: 9, raze: 14 }, rays: 250, scar: 13, soot: 9.5, fire: 0.5, fireR: 13, yard: 6.4, fx: 0 }, // 676 кг: полдома
  kab: { frags: 8000, wave: 12.5, vent: 3.8, bomb: { core: 3.3, R: 5, panels: 8.5, glass: 175, decor: 3, props: 10, push: 5 }, rays: 210, scar: 9, soot: 6.5, fire: 0.5, fireR: 9, yard: 4.2, fx: 0 },
};

/**
 * Сколько взрывчатки в боеприпасе, кг в тротиловом эквиваленте: по ней считаются огненный шар и высота дыма.
 * У бомб, ракет и снарядов масса записана в арсенале, здесь — всё, чем стреляют с рук, и осколочные элементы.
 * ФАБ-250 — 100 кг, ФАБ-500 — 200, ФАБ-1500 — 676, ФАБ-3000 — 1400.
 */
export const TNT = { frag: 0.21, heat: 0.73, tandem: 1.43, tbg: 2.6, tank: 2, charge: 0.4, bit: 0.25, s8: 0.9, gsh: 0.05, vog: 0.05, f1: 0.06, fpv: 1.5, shell: 6.9, he84: 0.6, s13: 1.8 };
/** Докуда поднимается дым, м. Облако от обычной взрывчатки стабилизируется на высоте ~67·(фунты)^¼ (Church, Sandia, 1969): у ста килограммов это 260 м; дальше растёт круче, чтобы полторы тонны давали километр. */
export const plume = (kg) => 260 * Math.sqrt(kg / 100);
/** Докуда огненный шар обугливает фасады, м. */
export const scorch = (kg) => (kg < 3 ? 0 : 8.5 * (kg / 100) ** 0.42);
/** Размер взрыва для частиц и клубов: у ста килограммов огненный шар метров десять, у полутора тонн — под сорок. */
export const girth = (kg) => 0.6 * Math.sqrt(kg / 100);

/** Когда волна доходит до места в d метрах от взрыва, в секундах. Настоящая быстрее звука, и глаз её не видит; эта идёт так, чтобы было видно, как она ломает дом шаг за шагом. */
export const surge = (d) => (d > 0 ? d / 75 + (d / 60) ** 2 : 0);
/** То же для воздуха: стёкла лопаются рядами, пока волна бежит по кварталу. */
export const ripple = (d) => d / 120;

/** Числа для разрушений с поправкой на калибр k. */
export const scaled = (B, k) => {
  const o = B.bomb ? Object.fromEntries(Object.entries(B.bomb).map(([q, v]) => [q, q === 'flat' || q === 'lift' || q === 'raze' ? v : q === 'push' ? v * k * k : v * k]))
    : { R: B.R * k, jet: B.jet, glass: B.glass * k, decor: B.decor * k, push: B.push * k * k, bias: B.bias ?? 1.3, nip: B.nip || 0, props: B.props * k, panels: (B.panels || 0) * k };
  o.glass = Math.min(200, o.glass); return o;
};

const ROWS = [[100, 'b250'], [200, 'b500'], [450, 'b1000'], [676, 'b1500'], [1400, 'b3000']], CAP = { core: 12, R: 19, panels: 34, glass: 200, wave: 44, rays: 300, raze: 70, yard: 13, fireR: 26 }, NIL = { flat: 1 }, lerp = (a, b, t) => a + (b - a) * t;
/** Строка таблицы для боеприпаса с kg взрывчатки, которого в ней нет: между соседними массами — плавно, дальше края — по закону кубического корня. isk — рвётся внутри, как «Искандер». */
export function rated(kg, isk = false) {
  const id = `${isk ? 'i' : 'm'}${kg}`; if (BLAST[id]) return id; const at = (A, B, t) => { const o = {}; for (const k in A) o[k] = typeof A[k] === 'object' ? at(A[k], B[k] || {}, t) : A[k] + ((B[k] ?? NIL[k] ?? 0) - A[k]) * t; for (const k in B) if (!(k in A)) o[k] = typeof B[k] === 'object' ? at({}, B[k], t) : lerp(NIL[k] ?? 0, B[k], t); return o; };
  const grow = (A, f) => { const o = {}; for (const k in A) o[k] = typeof A[k] === 'object' ? grow(A[k], f) : k === 'own' || k === 'fx' || k === 'flat' || k === 'lift' || k === 'fire' ? A[k] : Math.min(CAP[k] ?? 1e9, A[k] * (k === 'frags' ? f ** 3 : k === 'raze' && f > 1 ? f ** 3.2 : f)); return o; };
  const last = ROWS.at(-1); let B; if (isk) B = grow(BLAST.isk, (kg / 480) ** (1 / 3)); else if (kg <= ROWS[0][0]) B = grow(BLAST.b250, (kg / 100) ** (1 / 3)); else if (kg >= last[0]) B = grow(BLAST[last[1]], (kg / last[0]) ** (1 / 3)); else { const i = ROWS.findIndex(([m]) => m > kg), [a, A] = ROWS[i - 1], [b, C] = ROWS[i]; B = at(BLAST[A], BLAST[C], Math.log(kg / a) / Math.log(b / a)); }
  if (B.bomb.raze < 3) delete B.bomb.raze; B.own = 1; BLAST[id] = B; return id;
}
