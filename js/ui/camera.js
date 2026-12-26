// Камера: поток (img) или заместител, отгоре HUD като при FPV дрон: хоризонт по наклона на главата и лента с курса.
import { setText, setAttr, setStyle, fmt, wrap360 } from './util.js';
import { stab, obektiv, UVEL } from './stabilizator.js';
import { chetiPotok, mozhe } from './potok81.js';
import { state } from '../state.js';

const KH_OBIKN = 8.6;      // px на градус по вертикала (640×480, ~56° вертикално поле)
const KH_SHIROK = 11.2;    // целият изглед: обективът е 3.6 mm, точката 5.6 µm, значи 643 точки за 45° (docs/33-shiroka-kartina.md)
const KT = 5.6;            // px на градус по лентата на курса
const CARD = { 0: 'С', 90: 'И', 180: 'Ю', 270: 'З' };

function tapeSvg() {
  let ticks = '', labels = '';
  for (let a = -90; a <= 450; a += 5) {
    const x = a * KT, l = a % 15 === 0 ? 10 : 5;
    ticks += `M${x} 0v${l}`;
    if (a % 15 === 0) {
      const n = ((a % 360) + 360) % 360;
      const c = CARD[n];
      labels += `<text x="${x}" y="${c ? 27 : 24}" class="${c ? (n === 0 ? 'cam-tn' : 'cam-tc') : 'cam-td'}">${c || n}</text>`;
    }
  }
  return { ticks, labels };
}

function horizonSvg(withText, KH) {
  let g = '';
  const seg = (y, len, gap, lab) => {
    let s = `<path d="M${-gap - len} ${y} h${len} M${gap} ${y} h${len}"/>`;
    if (lab && withText) s += `<text x="${-gap - len - 6}" y="${y + 3.5}" text-anchor="end">${lab}</text><text x="${gap + len + 6}" y="${y + 3.5}" text-anchor="start">${lab}</text>`;
    return s;
  };
  g += seg(0, 150, 56, '');
  for (const p of [10, 20, 30]) { g += seg(-p * KH, 34, 34, p); g += seg(p * KH, 34, 34, p); }
  return g;
}

// Ключето „Стабилизатор“ се пази в браузъра: само показва другояче, на робота не се праща нищо. Без запис е
// изключено, докато не мине първата проба на робота (docs/35).
const KLYUCH = 'monitor.stabilizator';
function pomni() { try { return localStorage.getItem(KLYUCH) === '1'; } catch (e) { return false; } }

let api = null;
// За приложните раздели: { stage, mount(host), setActive(bool), restart(), streaming() } (след init)
export function camApi() { return api; }

export function init(root) {
  const tape = tapeSvg();
  root.innerHTML = `
    <div class="cam-stage">
      <img class="cam-img" alt="" decoding="async" hidden>
      <canvas class="cam-img" aria-hidden="true" hidden></canvas>
      <div class="cam-ph">
        <svg viewBox="0 0 64 64" width="54" height="54" aria-hidden="true">
          <rect x="6" y="18" width="40" height="30" rx="6" fill="none" stroke="currentColor" stroke-width="3"/>
          <path d="M46 28l12-7v22l-12-7z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
          <path d="M10 54L54 10" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
        </svg>
        <div class="cam-ph-t">Камера: няма връзка</div>
        <div class="cam-ph-s">само HUD от IMU на главата</div>
      </div>
      <svg class="cam-hud" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs><clipPath id="camTapeClip"><rect x="170" y="8" width="300" height="38" rx="6"/></clipPath>
          <clipPath id="camHorClip"><rect x="36" y="92" width="568" height="322"/></clipPath></defs>
        <g clip-path="url(#camHorClip)"><g id="camHor" transform="translate(320 240)" class="cam-hor"><g class="cam-sh">${horizonSvg(false, KH_OBIKN)}</g><g class="cam-fg">${horizonSvg(true, KH_OBIKN)}</g></g></g>
        <g class="cam-ret"><circle cx="320" cy="240" r="3.5"/><path d="M296 240h14M330 240h14M320 216v10"/></g>
        <rect x="170" y="8" width="300" height="38" rx="6" class="cam-tapebg"/>
        <g clip-path="url(#camTapeClip)"><g id="camTape" transform="translate(320 12)">
          <path d="${tape.ticks}" class="cam-tick"/>${tape.labels}</g></g>
        <path d="M320 47 l-6 9 h12 z" class="cam-caret"/>
        <text x="320" y="72" text-anchor="middle" class="cam-hdg" id="camHdg">000°</text>
        <text x="16" y="462" class="cam-info" id="camInfo">— к/с</text>
        <text x="624" y="462" text-anchor="end" class="cam-info" id="camSpd">0.00 м/с</text>
        <text x="16" y="34" class="cam-info dim">ГЛАВА</text>
      </svg>
      <svg class="cam-leya" aria-hidden="true" hidden><rect class="cam-leya-s"/><rect class="cam-leya-l"/></svg>
    </div>`;
  const stage = root.querySelector('.cam-stage');
  const img = root.querySelector('img.cam-img'), plat = root.querySelector('canvas.cam-img'), g2 = plat.getContext('2d', { alpha: false }), ph = root.querySelector('.cam-ph');
  const phT = root.querySelector('.cam-ph-t'), phS = root.querySelector('.cam-ph-s');
  const hor = root.querySelector('#camHor'), tp = root.querySelector('#camTape');
  const hdg = root.querySelector('#camHdg'), info = root.querySelector('#camInfo'), spd = root.querySelector('#camSpd');
  const lSvg = root.querySelector('.cam-leya'), lR = [...lSvg.children];
  // Зеленият правоъгълник около Лея (Михаил, 2026-12-26). Отделно от HUD-а: има го и в „Каране“, където HUD-ът е скрит, и
  // е в точките на самия кадър, който на Табло се вижда цял, а в Управление е изрязан (object-fit).
  function leya(s, now) {
    const l = s.leya, da = !!l && now - l.koga < 1000 && !(img.hidden && plat.hidden);      // без нови рамки от робота (прекъсната връзка) също го няма
    if (da) {
      const ot = plat.hidden ? img : plat, w = (plat.hidden ? img.naturalWidth : plat.width) || 800, h = (plat.hidden ? img.naturalHeight : plat.height) || 640, [x0, y0, x1, y1] = l.r;
      setAttr(lSvg, 'viewBox', `0 0 ${w} ${h}`);
      setAttr(lSvg, 'preserveAspectRatio', 'xMidYMid ' + (getComputedStyle(ot).objectFit === 'contain' ? 'meet' : 'slice'));
      const m = plat.hidden || !pokazano ? 'translate(0)' : `matrix(${pokazano.m.map((x) => x.toFixed(4)).join(' ')})`;      // рамката се мести заедно с картината
      for (const e of lR) {
        setAttr(e, 'transform', m);
        setAttr(e, 'x', (x0 * w).toFixed(1)); setAttr(e, 'y', (y0 * h).toFixed(1));
        setAttr(e, 'width', ((x1 - x0) * w).toFixed(1)); setAttr(e, 'height', ((y1 - y0) * h).toFixed(1));
      }
    }
    if (lSvg.hasAttribute('hidden') === da) lSvg.toggleAttribute('hidden', !da);
  }
  let KH = KH_OBIKN;
  const horSh = hor.querySelector('.cam-sh'), horFg = hor.querySelector('.cam-fg');
  let url = null;          // адресът на потока (от state.camera.url)
  let shown = null;        // какво е поискано от <img> в момента (адрес или null = нищо)
  let active = true;       // потокът е нужен: раздел Табло или Управление
  let off = false;         // изключена с ключето (плочката или Настройка → Части): потокът не се отваря
  let retryT = 0;
  let holdUntil = 0;       // докато старата връзка се затваря, нова не се отваря (сървърът на робота я забелязва на следващия кадър)
  // Камерата на робота (порт 81) дава картина на ЕДИН зрител. Затова в цялото приложение има само един <img>:
  // тази рамка (stage) се премества между Табло и Управление, а в другите раздели потокът се спира.
  // Два начина да се покаже потокът. С ключето „Стабилизатор“: кадрите се четат един по един, с часа на снимане, и се рисуват в
  // canvas, преместени срещу люлеенето (stabilizator.js). Изключено, или главата не дава час: <img>, точно както преди.
  let iska = pomni();      // ключето; помни се на това устройство
  let bezChas = 0;         // толкова пъти подред потокът не се е прочел или е бил без час: от 2 нататък <img>
  let chete = null;        // AbortController на четенето; null = не се чете
  let pokazano = null;     // последното нарисувано от стабилизатора: {m, ima, naklon, kren}
  function skriy() { img.hidden = true; plat.hidden = true; ph.hidden = false; pokazano = null; }
  function spri() { if (chete) { chete.abort(); chete = null; } img.src = BLANK; skriy(); }
  function pak(ms) { clearTimeout(retryT); retryT = setTimeout(() => { shown = null; }, ms); }
  function narisuvay(bmp, chas) {
    const w = bmp.width, h = bmp.height;
    if (plat.width !== w || plat.height !== h) { plat.width = w; plat.height = h; }
    const o = obektiv(state.camera.rz, w, h);
    pokazano = o ? stab.kadar(chas, o) : null;           // непознат размер (още се сменя): кадърът както е
    if (pokazano) g2.setTransform(...pokazano.m); else g2.setTransform(1, 0, 0, 1, 0, 0);
    g2.drawImage(bmp, 0, 0);
    bmp.close();
    if (plat.hidden) { plat.hidden = false; img.hidden = true; ph.hidden = true; }
  }
  function cheti(adres) {
    if (chete) chete.abort();
    const c = chete = new AbortController();
    if (img.src !== BLANK) img.src = BLANK;        // камерата дава картина на един: старата връзка се пуска
    let sChas = false;
    chetiPotok(adres, c.signal, (bmp, chas) => {
      if (chete !== c) { bmp.close(); return; }
      if (!chas) { bmp.close(); if (sChas) return; throw new Error('кадър без час'); }      // един изпуснат час не спира потока
      sChas = true; bezChas = 0;
      narisuvay(bmp, chas);
    }).catch(() => {}).then(() => {
      if (chete !== c) return;                 // спряно от нас
      c.abort(); chete = null; skriy();
      if (!sChas) bezChas++;
      if (sChas) pak(3000); else { holdUntil = performance.now() + 400; shown = null; }
    });
  }
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  function sync() {
    const want = active && url && !off ? url : null;
    if (want === shown) return;
    if (want && performance.now() < holdUntil) return;      // още не: старият поток се затваря
    shown = want;
    clearTimeout(retryT);                    // отложеното отваряне е за стария адрес
    if (want) {
      const adres = want + (want.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now();     // свеж адрес: нова връзка
      if (iska && mozhe() && bezChas < 2) cheti(adres); else img.src = adres;
    } else spri();                           // така браузърът затваря връзката към потока
  }
  img.addEventListener('load', () => { if (shown && !chete) { img.hidden = false; ph.hidden = true; } });
  img.addEventListener('error', () => {
    if (!shown || chete) return;
    skriy();
    bezChas = 0;                             // главата може да е с нов фърмуер: часът се пробва пак
    pak(3000);                               // пак след 3 s, като в телефона
  });
  api = {
    stage,
    home: root,
    // host: елемент, в който да седне рамката (null = обратно в Табло)
    mount(host) { const to = host || root; if (stage.parentNode !== to) to.insertBefore(stage, to.firstChild); },
    setActive(v) {
      v = !!v;
      if (v === active) return;
      active = v;
      if (!v) holdUntil = performance.now() + 400;           // пак пуснат веднага: пауза, докато старата връзка се затвори
      sync();
    },
    // нов поток със свеж адрес: първо се затваря старият, нов се отваря след кратка пауза
    restart() {
      if (shown) spri();
      clearTimeout(retryT);
      shown = null; holdUntil = performance.now() + 400;
    },
    streaming() { return !!shown; },
    // Ключето „Стабилизатор“ (Управление → ⚙ Камера). sast: 'izkl' | 'raboti' | 'bez' (главата не дава час на кадъра) | 'brauzar' (не може) | 'chaka'
    stabilizator: {
      vklyuchen() { return iska; },
      smeni(v) { iska = !!v; bezChas = 0; try { localStorage.setItem(KLYUCH, iska ? '1' : '0'); } catch (e) { /* без памет */ } api.restart(); },
      sast() { return !iska ? 'izkl' : !mozhe() ? 'brauzar' : bezChas >= 2 ? 'bez' : pokazano && pokazano.ima ? 'raboti' : 'chaka'; },
    },
  };

  return {
    update(ctx) {
      const s = ctx.state, h = s.head, c = s.camera;
      if (c.url !== url) url = c.url;
      if (!!s.izk.kam !== off) {
        off = !!s.izk.kam;
        setText(phT, off ? 'Камерата е изключена' : 'Камера: няма връзка');
        setText(phS, off ? 'включва се с ключето на Табло или в Настройка → Части' : 'само HUD от IMU на главата');
      }
      sync();
      leya(s, performance.now());
      const st = pokazano;       // хоризонтът е към показаното: стои ли картината, стои и той
      const kh = (c.rz === 'shirok' ? KH_SHIROK : KH_OBIKN) * (st ? UVEL : 1);
      if (kh !== KH) { KH = kh; horSh.innerHTML = horizonSvg(false, KH); horFg.innerHTML = horizonSvg(true, KH); }
      const pitch = Math.max(-40, Math.min(40, st ? st.naklon : h.pitch));
      setAttr(hor, 'transform', `translate(320 240) rotate(${(-(st ? st.kren : h.roll)).toFixed(1)}) translate(0 ${(pitch * KH).toFixed(1)})`);
      const hd = wrap360(h.heading);
      setAttr(tp, 'transform', `translate(${(320 - hd * KT).toFixed(1)} 12)`);
      if (ctx.slow) {
        setText(hdg, String(Math.round(hd) % 360).padStart(3, '0') + '°');
        setText(info, off ? 'изкл.' : c.ok ? `${fmt(c.hz, 0)} к/с · ${c.w}×${c.h}` : `няма поток · ${c.w || 640}×${c.h || 480}`);
        setText(spd, fmt(s.body.speed / 1000, 2, true) + ' м/с');
      }
    },
  };
}
