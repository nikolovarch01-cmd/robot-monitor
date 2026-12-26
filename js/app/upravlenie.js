// Частите на „Управление“, които са и плочки на Табло: джойстикът за движение, джойстикът за главата, режимите,
// профилът. Един код за двете места; командите са едни (net_ws.js). Всяко make*() връща { el, destroy() }.
// Стрелките карат, докато се вижда джойстик за движение: в Управление, или плочка на Табло, видима поне наполовина и
// не в „Подреди“. Иначе стрелките превъртат страницата. Space е СТОП (stopbar.js).
import { net, on, sendOrWarn, driveSet, driveRelease, headSet, onStop, cancelPendingStop, prastat } from '../net_ws.js';
import { stick } from './joystick.js';
import { os } from './kriva.js';
import { fx, setT, toast } from './ui.js';
import { isLive, konzola } from './api.js';
import { state } from '../state.js';
import { setClass } from '../ui/util.js';
import { vkl } from '../ui/klyuche.js';
import { lockDemo } from './lock.js';
import { initNrav } from './nrav.js';
import { initChasti } from './chasti.js';
import { initGlas } from './glas.js';

/* Целият джойстик е за избрания режим (Михаил, 2026-12-24: „не виждам почти никаква разлика между бавен и пъргав“):
 * преди пращаше еднакво и режимът само режеше върха. Същите тавани като calm_/normal_/agile_v_max и _yaw_max в тялото. */
const REZHIMI = [[150, 2090], [550, 7330], [750, 7330]];       // mm/s, mrad/s
let VMAX = 350, WMAX = 4360;
on('st', (s) => { const r = REZHIMI[(s.d || {}).prof]; if (r) { [VMAX, WMAX] = r; [KEY_V, KEY_W] = KEYS[s.d.prof]; } });
// стрелките: каква част от режима дават (Михаил, 2026-12-24: „да ускоряват повече, при пъргав режим особено“; преди 0.6/0.45)
// 2026-12-25: Нормален е старият Пъргав, а Пъргав е по-бърз
const KEYS = [[0.6, 0.45], [1, 0.55], [1, 0.75]];
let KEY_V = 0.8, KEY_W = 0.5;
const r1 = (v) => Math.round(v * 10) / 10;

const drives = new Set(), heads = new Set();
let srvCap = [7.5, 7.5];                   // ходът на главата от h.cap (±7.5° за първите тестове)
let lastH = {};

export const servoAllOn = (h) => !!(h && h.sm === 'on' && !(h.cut || []).some(Boolean));
// Таванът на хода като текст: „±7.5°“ (зададеният, ако го има)
export function capText(h) {
  return '±' + fx(h.capset !== undefined ? h.capset : Math.max(srvCap[0], srvCap[1]), 1) + '°';
}

on('st', (s) => {
  const h = s.h || {};
  lastH = h;
  if (Array.isArray(h.cap) && h.cap.length === 2 && h.cap.every((v) => v > 0)) srvCap = h.cap;
  for (const x of heads) x.render(h);
});

// ── клавиатура: само докато се вижда джойстик за движение ──
const keys = new Set();
const typing = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
// джойстикът взима стрелките: показан е; плочката на Табло освен това е видима наполовина и не е в „Подреди“
const vzima = (d) => d.el.offsetParent !== null && (!d.plocha || (d.vidim && !d.el.closest('.podredi')));
const shown = () => [...drives].filter(vzima);
function applyKeys() {
  let v = 0, w = 0;
  if (keys.has('ArrowUp')) v += KEY_V * VMAX;
  if (keys.has('ArrowDown')) v -= KEY_V * VMAX;
  if (keys.has('ArrowLeft')) w += KEY_W * WMAX;      // + е наляво
  if (keys.has('ArrowRight')) w -= KEY_W * WMAX;
  if (v < 0) w = -w;                                  // назад завива като кола: → праща задницата надясно (Михаил, 2026-12-24)
  if (v || w) driveSet(v, w, true); else driveRelease();
  for (const d of drives) { d.s.place(v || w ? (v < 0 ? w : -w) / WMAX : 0, v || w ? -v / VMAX : 0); d.stick.classList.toggle('held', !!(v || w)); }
}
// Пуска движението: стрелките и хванатия джойстик (скрит раздел, махната плочка)
export function releaseDrive() {
  keys.clear();
  for (const d of drives) { d.s.release(); d.s.place(0, 0); d.stick.classList.remove('held'); }
  driveRelease();
}
document.addEventListener('keydown', (ev) => {
  if (!net.live || typing(ev.target) || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.code === 'Space') return;        // СТОП: stopbar.js, на всеки раздел (onStop изчиства стрелките)
  if (!/^Arrow(Up|Down|Left|Right)$/.test(ev.key)) return;
  // задържан клавиш, който още не кара, превърта страницата: не тръгва насред превъртането, когато джойстикът
  // стане видим (иначе ↓ за превъртане завършва с каране назад)
  if (ev.repeat && !keys.has(ev.key)) return;
  if (!shown().length) return;
  ev.preventDefault();
  if (!keys.has(ev.key)) { keys.add(ev.key); applyKeys(); }
});
document.addEventListener('keyup', (ev) => { if (keys.delete(ev.key)) applyKeys(); });
window.addEventListener('blur', () => { if (keys.size) { keys.clear(); applyKeys(); } });
onStop(() => {
  keys.clear();
  for (const d of drives) { d.s.release(); d.s.place(0, 0); d.stick.classList.remove('held'); }
  for (const x of heads) x.s.release();
});

function wrap(cls, lbl) {
  const el = document.createElement('div');
  el.className = 'stick-wrap';
  el.innerHTML = `<div class="stick ${cls}"><div class="knob"></div></div><div class="stick-lbl">${lbl}</div>`;
  return el;
}

// Джойстик за движение: пуснат, спира (връща се в средата). plocha: на Табло (виж vzima)
export function makeDrive(plocha) {
  const el = wrap('', 'движение'), st = el.querySelector('.stick');
  const d = { el, stick: st, plocha: !!plocha, vidim: false, io: null };
  let ox = os(), oy = os();
  d.s = stick(st, (x, y) => { prastat('f', x, y); driveSet(Math.round(-oy(y) * VMAX), Math.round(-ox(x) * WMAX)); }, () => { ox = os(); oy = os(); driveRelease(); }, true);
  if (d.plocha) {
    // видимата част се мери под горната лента (тя е залепена и закрива); под половината движението спира
    const top = (document.getElementById('topbar') || {}).offsetHeight || 0;
    d.io = new IntersectionObserver((en) => {
      d.vidim = en[en.length - 1].intersectionRatio >= 0.5;
      if (!d.vidim && (keys.size || d.s.held())) releaseDrive();
    }, { threshold: [0, 0.5, 1], rootMargin: `-${top}px 0px 0px 0px` });
    d.io.observe(st);
  }
  drives.add(d);
  // махнат джойстик винаги спира движението (стрелки или пръст), дори да има друг в Управление
  return { el, destroy() { if (d.io) d.io.disconnect(); d.s.release(); drives.delete(d); releaseDrive(); el.remove(); } };
}

// pan: + е надясно, tilt: + е нагоре (SERVO_PAN_DIR в board_pins.h; Михаил, 2026-12-24: „върти огледално“)
/* Главата: целият ход на джойстика е таванът (h.cap от главата). Таванът и плавността (до 20°/s) са в драйвера на P4;
 * тук само се мащабира, за да стига ръката точно до тавана. Пуснат, главата се връща напред, плавно (Михаил, 2026-12-26; преди оставаше
 * където е). Блед, докато сервата са изкл. */
const VRASHTA_DPS = 90;      // от края до средата: около секунда
export function makeHead() {
  const el = wrap('headst dim', 'глава'), st = el.querySelector('.stick'), lbl = el.querySelector('.stick-lbl');
  const x = { el, stick: st };
  x.s = stick(st, (a, b) => { prastat('g', a, b); x.drazhi = [r1(a * srvCap[0]), r1(-b * srvCap[1])]; headSet(...x.drazhi); }, () => { x.drazhi = null; headSet(0, 0, VRASHTA_DPS); }, true);
  x.render = (h) => {
    st.classList.toggle('dim', !servoAllOn(h));
    const t = 'глава ' + capText(h);
    if (lbl.textContent !== t) lbl.textContent = t;
  };
  x.render(lastH);
  heads.add(x);
  return { el, destroy() { x.s.release(); heads.delete(x); el.remove(); } };
}
/* Ръката има предимство: 3 s след последната команда главата пак почва да следи очите (eyes_head_ruka на P4). Държан
 * неподвижно, джойстикът не праща нищо, затова докато е хванат, мястото се праща пак всяка секунда. */
setInterval(() => { for (const x of heads) if (x.drazhi) headSet(...x.drazhi); }, 1000);
// „Глава в центъра“: джойстиците за главата отиват в средата
export function centerHeads() { for (const x of heads) x.s.place(0, 0); }

// Режимите: Баланс, Паркирай, Изправи, Покой, Разходка, Приспи. Редът отдолу казва какво прави или защо не може.
const RAZH_CHAKA_MS = 4000;                // пусната, пита мониторите около секунда, преди да тръгне
let razhOt = 0, razhNe = null;             // кога е пусната; отказът на P4 {t, at}: общи за всички плочки
// Бутон за режим: един код за Управление, плочката на Табло и „Каране“ на телефона
export function pratiRezhim(mode) {
  if (mode !== 'idle') cancelPendingStop();                 // нов режим отменя чакащия СТОП
  sendOrWarn({ mode });
}
// Разходката: „vkl razh on|off“ на P4 (razhodki.c). Докато върви, остава жива само с отворен монитор. narisuvay: пак показва бутона
export const razhodkaTragva = () => Date.now() - razhOt < RAZH_CHAKA_MS;
export async function smeniRazhodka(narisuvay) {
  const spri = !!state.razh || razhodkaTragva();
  razhNe = null;
  razhOt = spri ? 0 : Date.now();
  narisuvay();
  try { await vkl('vkl razh ' + (spri ? 'off' : 'on')); }
  catch (e) {
    razhOt = 0;
    const t = String(e.message || e).replace(/^Разхожда се сам[^:]*:\s*/, '');
    razhNe = { t: spri ? 'Разходката не прие „спри“. Натисни СТОП' : 'Разходката не тръгна: ' + t, at: Date.now() };
    toast(razhNe.t, true);
    narisuvay();
  }
}
export function makeRezhimi() {
  const el = document.createElement('div');
  el.className = 'rezhimi';
  el.innerHTML = `
    <div class="modes">
      <button class="btn go big" type="button" data-mode="balance">Баланс</button>
      <button class="btn big" type="button" data-mode="park">Паркирай</button>
      <button class="btn big" type="button" data-mode="standup">Изправи</button>
      <button class="btn big" type="button" data-mode="idle">Покой</button>
      <button class="btn big" type="button" data-a="razh" title="Разхожда се сам, бавно. Спира и със СТОП или с джойстика">Разходка</button>
      <button class="btn big" type="button" data-a="san" title="Ляга, ако балансира, и заспива. Буди се от две пляскания, побутване или тук">Приспи</button>
    </div>
    <div class="small dim rez-msg" role="status">&nbsp;</div>`;
  const bRazh = el.querySelector('[data-a="razh"]'), bSan = el.querySelector('[data-a="san"]'), msg = el.querySelector('.rez-msg');

  const razh = () => smeniRazhodka(() => render(net.st || {}));
  // Сънят: „pokoy spi|budi“ на P4 (pokoy.c). Събуждането не го изправя.
  async function san() {
    razhNe = null;
    cancelPendingStop();                   // повторенията на СТОП биха прекъснали лягането
    try {
      const m = /\{.*\}/.exec(await konzola(lastH.spi ? 'pokoy budi' : 'pokoy spi'));
      if (!m) throw new Error('P4 още не познава „pokoy“ (идва с новия фърмуер)');
      const j = JSON.parse(m[0]);
      if (j.err) throw new Error(j.err);
    } catch (e) { toast(e.message || String(e), true); }
  }
  el.addEventListener('click', (ev) => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.a === 'razh') razh();
    else if (t.dataset.a === 'san') san();
    else pratiRezhim(t.dataset.mode);
  });

  function render(s) {
    const b = s.b || {}, h = s.h || {}, spi = h.spi || 0, rz = state.razh;     // spi: 1 ляга, 2 заспива, 3 спи
    if (rz || spi || b.st !== 'BALANCING') razhOt = 0;
    const tragva = Date.now() - razhOt < RAZH_CHAKA_MS;
    setT(bRazh, rz || tragva ? 'Спри разходката' : 'Разходка');
    setClass(bRazh, 'btn big' + (rz || tragva ? ' acc' : ''));
    setT(bSan, spi ? 'Събуди' : 'Приспи');
    setClass(bSan, 'btn big' + (spi ? ' acc' : ''));
    const ne = razhNe && Date.now() - razhNe.at < 10000 ? razhNe.t : null;
    setT(msg, !net.linkOk && isLive() ? 'Няма връзка с робота'
      : rz ? 'Разхожда се сам, още ' + rz.ostava_s + ' s. Спира и със СТОП или с джойстика'
      : tragva ? 'Разходката тръгва…'
      : spi ? ['', 'Ляга…', 'Заспива…', 'Спи. Буди се от две пляскания, побутване или „Събуди“'][spi]
      : !b.on ? 'Тялото мълчи'
      : ne || (b.st !== 'BALANCING' ? 'За разходка първо да балансира'
      : (b.fl || 0) & 0x2000 ? 'За разходка батерията е слаба'
      : 'Разходката е бавна и спира сама след 2 min'));
    setClass(msg, 'small rez-msg' + (ne && b.on && !rz && !tragva && !spi ? ' warnc' : ' dim'));
  }
  const off = [on('st', render), on('link', () => render(net.st || {}))];
  render(net.st || {});
  return { el, destroy() { for (const f of off) f(); el.remove(); } };
}

// Профилът на движението: Бавен, Нормален, Пъргав (избраният от телеметрията)
export function makeProfil() {
  const el = document.createElement('div');
  el.className = 'seg';
  el.innerHTML = '<button type="button" data-p="0" title="Бавно и меко: за първи проби и тесни места">Бавен</button><button type="button" data-p="1">Нормален</button><button type="button" data-p="2">Пъргав</button>';
  el.addEventListener('click', (ev) => {
    const t = ev.target.closest('button[data-p]');
    if (t) sendOrWarn({ prof: +t.dataset.p });
  });
  const off = on('st', (s) => {
    const p = (s.d || {}).prof;
    for (const x of el.children) x.classList.toggle('on', +x.dataset.p === p);
  });
  return { el, destroy() { off(); el.remove(); } };
}

// ── плочките на Табло (js/dash/plochki.js): init(host) → { update?, show?, hide?, destroy } ──
function plocha(host, part) {
  host.appendChild(part.el);
  lockDemo(host, !isLive());
  return { destroy: part.destroy };
}
export const plDvizh = (host) => ({ ...plocha(host, makeDrive(true)), hide: releaseDrive });
export const plGlava = (host) => plocha(host, makeHead());
export const plRezhimi = (host) => plocha(host, makeRezhimi());
export const plProfil = (host) => plocha(host, makeProfil());
export function plNrav(host) {
  const n = initNrav(host);
  n.show();
  return { update: n.update, show: n.show };
}
export function plGlas(host) {
  const g = initGlas(host);
  lockDemo(host, !isLive());
  g.show();
  return { show: g.show, destroy: g.destroy };
}
export function plChasti(host) {
  const c = initChasti(host);
  c.show();
  return { update: c.update, show: c.show, destroy: c.destroy };
}
