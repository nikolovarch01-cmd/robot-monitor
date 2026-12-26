// Карта „Гост“ (Управление): линк, с който приятел в същата мрежа гледа камерата и мести двата джойстика (docs/36-gost.md).
// Командата „gost“ на P4 през /api/konzola. Границите са в робота (gost.c); тук се пуска, спира, взима и дава.
import { konzola, isLive, getJson } from './api.js';
import { toast, setT, setC } from './ui.js';

const ZA = [[15, '15 min'], [60, '1 h'], [240, '4 h']];
const PITAY_MS = 2000;
const SEGA = { kara: 'гостът кара', sreda: 'гостът е вътре', izkl: 'гостът мести само главата', vzeto: 'взето: сега ти караш', monitor: 'гостът чака монитора',
  razhodka: 'гостът чака: разхожда се сам', balans: 'гостът чака: роботът не е изправен' };

async function kom(red) {
  const t = await konzola(red), a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('P4 още не познава „gost“ (идва с новия фърмуер)');
  return JSON.parse(t.slice(a, b + 1));
}
// navigator.clipboard го няма на http://: по стария начин
function kopiray(t) {
  const x = document.createElement('textarea');
  x.value = t; x.readOnly = true; x.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(x); x.select();
  const ok = document.execCommand('copy');
  x.remove();
  return ok;
}

export function initGost(card) {
  card.innerHTML = `
    <div class="ct"><span>Гост</span><span class="ct-r"><span class="chip off" data-r="chip">изкл.</span><button type="button" class="klyuche" role="switch" aria-checked="false" aria-label="Линк за гост" data-r="kl"><i></i></button></span></div>
    <div data-r="izkl">
      <div class="small dim">Приятел в твоята мрежа гледа камерата и мести джойстиците, бавно.</div>
      <div class="ct sp-top"><span>За колко</span></div>
      <div class="seg" data-r="za" data-keep>${ZA.map(([m, t]) => `<button type="button" data-m="${m}"${m === 60 ? ' class="on"' : ''}>${t}</button>`).join('')}</div>
    </div>
    <div data-r="vkl" hidden>
      <div class="gost-link num" data-r="link"></div>
      <div class="nravi" data-keep>
        <button class="btn" type="button" data-r="kop">Копирай линка</button>
        <button class="btn" type="button" data-r="vz">Поеми</button>
      </div>
      <div class="ct sp-top"><span>Звук от робота</span><span class="ct-r"><button type="button" class="klyuche" role="switch" aria-checked="false" aria-label="Гостът чува звука от робота" data-r="zv"><i></i></button></span></div>
      <div class="small dim gost-red" data-r="red" role="status">—</div>
    </div>`;
  const R = {};
  for (const e of card.querySelectorAll('[data-r]')) R[e.dataset.r] = e;
  let j = null, zaet = false, vidim = false, chas = 0, min = 60, host = location.host;

  function pokazhi() {
    const on = !!(j && j.gost);
    R.kl.classList.toggle('on', on);
    R.kl.classList.toggle('busy', zaet);
    R.kl.setAttribute('aria-checked', on ? 'true' : 'false');
    R.izkl.hidden = on;
    R.vkl.hidden = !on;
    setT(R.chip, !on ? 'изкл.' : j.vatre ? (j.kara ? 'кара' : 'вътре') + (j.zvuk ? ' · звук' : '') : 'чака');
    setC(R.chip, 'chip ' + (!on ? 'off' : j.vatre ? 'accent' : 'off'));
    if (!on) return;
    setT(R.link, `http://${host}/gost#${j.k}`);
    setT(R.vz, j.dadeno ? 'Поеми' : 'Дай му пак');
    R.vz.classList.toggle('acc', !j.dadeno);
    R.zv.classList.toggle('on', !!j.zvuk);
    R.zv.classList.toggle('busy', zaet);
    R.zv.setAttribute('aria-checked', j.zvuk ? 'true' : 'false');
    const ost = Math.max(1, Math.round(j.ost_s / 60));
    setT(R.red, (j.vatre ? SEGA[j.dadeno ? j.s : 'vzeto'] || 'гостът е вътре' : 'никой не е влязъл') + ` · още ${ost} min` + (j.dadeno && j.vatre && j.karane ? '. Пипнеш ли джойстика, поемаш веднага' : ''));
  }
  async function pravi(red) {
    if (zaet) return;
    zaet = true; pokazhi();
    try { j = await kom(red); } catch (e) { toast(e.message || String(e), true); }
    zaet = false; pokazhi(); chakay();
  }
  // пита се само докато картата се вижда и линкът е пуснат
  function chakay() {
    clearTimeout(chas);
    if (vidim && j && j.gost) chas = setTimeout(async () => { try { j = await kom('gost'); } catch (e) { /* пак след малко */ } pokazhi(); chakay(); }, PITAY_MS);
  }
  R.kl.addEventListener('click', () => pravi(j && j.gost ? 'gost spri' : 'gost pusni ' + min));
  R.vz.addEventListener('click', () => pravi(j && j.dadeno ? 'gost vzemi' : 'gost day'));
  R.zv.addEventListener('click', () => pravi('gost zvuk ' + (j && j.zvuk ? 'ne' : 'da')));
  R.kop.addEventListener('click', () => { const ok = kopiray(R.link.textContent); toast(ok ? 'Линкът е копиран' : 'Не се копира: задръж линка и го избери', !ok); });
  R.za.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-m]');
    if (!b) return;
    min = +b.dataset.m;
    for (const x of R.za.children) x.classList.toggle('on', x === b);
  });
  return {
    async show() {
      vidim = true;
      // телефонът на госта може да не намира robot.local: в линка е адресът
      if (isLive()) getJson('/api/sys').then((s) => { const ip = /\b\d{1,3}(?:\.\d{1,3}){3}\b/.exec((s && s.wifi) || ''); if (ip) { host = ip[0]; pokazhi(); } }).catch(() => {});
      try { j = await kom('gost'); } catch (e) { j = null; }
      pokazhi(); chakay();
    },
    hide() { vidim = false; clearTimeout(chas); },
  };
}
