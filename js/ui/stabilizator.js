// Цифровият стабилизатор на картината (docs/35-stabilizator.md): само сметката, без екран. camera.js я ползва за всеки кадър.
// Идеята: главата праща ъглите си 50 пъти в секунда, а кадърът носи часа, в който е сниман. „Гладката“ посока изостава от
// истинската с TAU секунди: бързото люлеене остава извън нея, бавното завъртане с джойстика влиза. Кадърът се рисува така, все едно
// камерата е гледала в гладката посока. За да има какво да влезе от ръба, картината е увеличена UVEL пъти.
// Нарочното завъртане се знае: главата праща командата към сервата (без гимбала) и искания завой на тялото. Докато има такава, гладката
// посока върви плътно след истинската.
// Ъгли в градуси: завой + надясно, наклон + нагоре, крен + дясната страна надолу. Главата дава наклона с + НАДОЛУ (naklon.h; сверено с
// истински снимки, docs/35): обръща се само в agli(). Часове в секунди по часовника на главата.

export const TAU = 0.6;          // s: колко изостава гладката посока. По-голямо = по-спокойно, но ръбът се изчерпва по-бързо
export const UVEL = 1.15;        // увеличението: вижда се 1 / 1.15 = 87% от ширината, по 6.5% отрязани от всеки край
export const OTMESTVANE = 0;     // s, добавя се към часа на кадъра. Мери се на робота с tools/proba/stabilizator_chas.py
const VLACHI = 1.5;              // °: най-много толкова изостава показаното при нарочно завъртане, колкото и да е бързо
const DARZHI = 0.25;             // s: командата важи още толкова, главата я догонва със закъснение (80–100 ms по записа)
const STAR = 0.15;               // s без нови ъгли: поправката угасва, вместо да клати по стари числа
const DYAL_KREN = 0.5;           // най-много толкова от ръба горе и долу отива за крена, другото е за наклона

// Фокусът и точката, в която сочи обективът, за всеки размер (tools/proba/kamera_izgledi.py, по регистрите на сензора)
const OBEKTIV = {
  shirok: { w: 640, h: 480, f: 643, cx: 320, cy: 242 },
  '640x480': { w: 640, h: 480, f: 1286, cx: 568, cy: 408 },         // изрез от средата на 800x640
  '800x640': { w: 800, h: 640, f: 1286, cx: 648, cy: 488 },
  '800x800': { w: 800, h: 800, f: 1286, cx: 648, cy: 488 },
  '1280x960': { w: 1280, h: 960, f: 1286, cx: 640, cy: 480 },
  '1920x1080': { w: 1920, h: 1080, f: 2571, cx: 960, cy: 540 },
};

// Обективът за кадър w × h при размер rz. Мащабът 2× и 4× е изрез от средата: фокусът в точки е същият. null = не се познава.
export function obektiv(rz, w, h) {
  const o = OBEKTIV[rz];
  if (!o || ![1, 2, 4].some((z) => Math.abs(o.w / z - w) <= 8 && Math.abs(o.h / z - h) <= 8)) return null;
  return { w, h, f: o.f, cx: o.cx - (o.w - w) / 2, cy: o.cy - (o.h - h) / 2 };
}

const D = Math.PI / 180;
const kray = (a) => { a %= 360; return a > 180 ? a - 360 : a < -180 ? a + 360 : a; };
// Меко ограничаване: малкото минава цяло, голямото клони към L и никога не го стига
const meko = (x, L) => (L <= 0 ? 0 : x / Math.pow(1 + Math.pow(Math.abs(x) / L, 4), 0.25));

// Завъртането напред-дясно-надолу (завой, наклон, крен) като 9 числа по редове
export function posoka(z, n, k) {
  const a = Math.cos(z * D), b = Math.sin(z * D), c = Math.cos(n * D), d = Math.sin(n * D), e = Math.cos(k * D), f = Math.sin(k * D);
  return [a * c, a * d * f - b * e, a * d * e + b * f, b * c, b * d * f + a * e, b * d * e - a * f, -d, c * f, c * e];
}
// Къде отива точка (x, y) от кадър, сниман в посока Q, ако камерата гледаше в посока V; und: и как се мени наоколо
export function premesti(o, Q, V, x, y) {
  const q = [1, (x - o.cx) / o.f, (y - o.cy) / o.f];
  const r = [];                              // V' · Q: от снимащата камера към гладката
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(V[i] * Q[j] + V[3 + i] * Q[3 + j] + V[6 + i] * Q[6 + j]);
  const p = r[0] + r[1] * q[1] + r[2] * q[2], u = (r[3] + r[4] * q[1] + r[5] * q[2]) / p, v = (r[6] + r[7] * q[1] + r[8] * q[2]) / p;
  return { x: o.cx + o.f * u, y: o.cy + o.f * v, a: (r[4] - u * r[1]) / p, c: (r[5] - u * r[2]) / p, b: (r[7] - v * r[1]) / p, d: (r[8] - v * r[2]) / p };
}

export class Stabilizator {
  constructor() { this.nulirai(); }
  nulirai() { this.p = []; this.v = null; this.sila = 0; this.tk = null; this.gr = [5, 4, 4]; this.kom = null; this.nar = [0, 0]; }

  // Нови ъгли от главата (всяка рамка). Рамка с повторени ъгли значи, че датчикът мълчи: не се брои за нова.
  // naklon: както го дава главата, + надолу. kom: { pan, tilt } ъгълът по командата, °, и zavoy: исканият завой на тялото, °/s
  agli(t, zavoy, naklon, kren, kom = null) {
    naklon = -naklon;
    const p = this.p, n = p.length, l = n ? p[n - 1] : null;
    if (l && t < l.t - 1) { this.nulirai(); return this.agli(t, zavoy, -naklon, kren, kom); }     // главата е рестартирала
    if (l && (t <= l.t || (zavoy === l.surov && naklon === l.q[1] && kren === l.q[2]))) return;
    const q = [l ? l.q[0] + kray(zavoy - l.surov) : zavoy, naklon, kren];
    if (!this.v || t - l.t > 1) { this.v = q.slice(); this.sila = 0; }
    else {
      const dt = t - l.t, st = kom && this.kom ? [Math.abs(kom.pan - this.kom.pan) / dt + Math.abs(kom.zavoy), Math.abs(kom.tilt - this.kom.tilt) / dt] : [0, 0];
      for (let i = 0; i < 2; i++) this.nar[i] = st[i] < 1 ? this.nar[i] * Math.exp(-dt / DARZHI) : Math.max(st[i], this.nar[i] * Math.exp(-dt / DARZHI));
      for (let i = 0; i < 3; i++) {
        const k = 1 - Math.exp(-dt * (1 / TAU + (i < 2 ? this.nar[i] / VLACHI : 0)));
        const e = (q[i] - this.v[i]) * (1 - k), g = 1.5 * this.gr[i];       // повече от ръба не се трупа: след голямо завъртане се връща бързо
        this.v[i] = q[i] - (e > g ? g : e < -g ? -g : e);
      }
    }
    this.kom = kom;
    p.push({ t, surov: zavoy, q, v: this.v.slice() });
    if (n > 100) p.splice(0, 50);            // 1–2 s назад стигат: кадърът закъснява под половин секунда
  }

  // Матрицата [a, b, c, d, e, f] за canvas: точка от кадъра → точка на екрана, и посоката, в която гледа показаното.
  // t: средата на снимането. Без вярна поправка (стари ъгли, непознат размер) е само увеличението: картината не скача.
  kadar(t, o) {
    const w = o.w, h = o.h, p = this.p, n = p.length, X = w / 2, Y = h / 2;
    const Mx = X * (1 - 1 / UVEL) * 0.98, My = Y * (1 - 1 / UVEL) * 0.98, Kr = Math.asin(DYAL_KREN * My / X) / D;
    this.gr = [Mx / o.f / D, My / o.f / D, Kr];
    t += OTMESTVANE;
    const ima = n > 1 && t > p[0].t && t < p[n - 1].t + STAR;
    const dt = this.tk === null ? 0 : Math.min(Math.max(t - this.tk, 0), 0.2);
    this.tk = t;
    this.sila += ((ima ? 1 : 0) - this.sila) * (1 - Math.exp(-dt / 0.15));
    if (!n || this.sila < 0.002) return { m: [UVEL, 0, 0, UVEL, X * (1 - UVEL), Y * (1 - UVEL)], ima: false, naklon: n ? -p[n - 1].q[1] : 0, kren: n ? p[n - 1].q[2] : 0 };
    let i = n - 1;
    while (i > 1 && p[i - 1].t > t) i--;
    const A = p[Math.max(i - 1, 0)], B = p[i], k = B.t > A.t ? Math.min(Math.max((t - A.t) / (B.t - A.t), 0), 1.5) : 1;      // кадър, по-нов от ъглите: най-много половин стъпка напред
    const q = A.q.map((x, j) => x + (B.q[j] - x) * k), v = A.v.map((x, j) => x + (B.v[j] - x) * Math.min(k, 1));
    // колко да се поправи: първо кренът, после каквото остане от ръба за завоя и наклона, всяко отделно
    const kr = meko(q[2] - v[2], Kr), s = Math.abs(Math.sin(kr * D)), Q = posoka(...q);
    const c = premesti(o, Q, posoka(v[0], v[1], q[2] - kr), X, Y);
    const dx = c.x - X, dy = c.y - Y, kx = dx ? meko(dx, Mx - Y * s) / dx : 1, ky = dy ? meko(dy, My - X * s) / dy : 1, S = this.sila;
    const g = [q[0] - (q[0] - v[0]) * kx * S, q[1] - (q[1] - v[1]) * ky * S, q[2] - kr * S];
    const r = premesti(o, Q, posoka(...g), X, Y);
    // Матрицата е точна в средата на кадъра. Ако в някой ъгъл пак не стига картина, поправката се намалява, докато стигне.
    let M;
    for (let j = 0, S2 = 1; j < 8; j++, S2 *= 0.85) {
      const a = (1 + (r.a - 1) * S2) * UVEL, b = r.b * S2 * UVEL, cc = r.c * S2 * UVEL, d = (1 + (r.d - 1) * S2) * UVEL;
      M = [a, b, cc, d, X + (r.x - X) * S2 * UVEL - a * X - cc * Y, Y + (r.y - Y) * S2 * UVEL - b * X - d * Y];
      if (pokriva(M, w, h)) break;
    }
    return { m: M, ima, naklon: -g[1], kren: g[2] };        // за хоризонта: пак със знака на главата
  }
}

// Покрива ли нарисуваният кадър целия екран (четирите ъгъла на екрана да са вътре в кадъра)
export function pokriva(m, w, h) {
  const det = m[0] * m[3] - m[1] * m[2];
  for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
    const X = x - m[4], Y = y - m[5], u = (m[3] * X - m[2] * Y) / det, v = (m[0] * Y - m[1] * X) / det;
    if (u < -0.01 || v < -0.01 || u > w + 0.01 || v > h + 0.01) return false;
  }
  return true;
}

export const stab = new Stabilizator();       // един за приложението: proto.js му дава ъглите, camera.js кадрите
