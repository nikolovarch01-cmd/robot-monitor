// Карта „Глас“ (Управление и плочка на Табло): думи с глас, които роботът казва (glas.c на P4). Михаил, 2026-12-25: „ако
// трябва и викай куче, куче от робота“. Натискане казва думата; роботът сам пази 5 s пауза, за да не се стресне кучето.
// Свой запис: файл от телефона (Android предлага и записвачката) или 3 s в микрофона на главата. Телефонът прави от него
// чист WAV тук, в браузъра; роботът маха тишината и го пази в себе си, и след рестарт.
import { konzola, isLive, url } from './api.js';
import { esc, setT, toast } from './ui.js';
import { state } from '../state.js';

const HZ = 22050, NAY_S = 10;             // роботът реже на 5 s след като махне тишината
const kav = (ime) => '"' + ime + '"';
const cakai = (ms) => new Promise((r) => setTimeout(r, ms));

// „kazhi …“: един ред JSON {"dumi":[...],"sila":25,"chaka":3.2,"stava":"","greshka":"","svobodni":7} или {"err":"..."}
async function kazhi(ostatak) {
  const m = /\{.*\}/.exec(await konzola('kazhi' + (ostatak ? ' ' + ostatak : '')));
  if (!m) throw new Error('P4 още не познава „kazhi“ (идва с новия фърмуер)');
  const j = JSON.parse(m[0]);
  if (j.err) throw new Error(j.err);
  return j;
}

// Какъвто и да е звуков файл, който браузърът разбира → WAV, 16 бита, моно
export async function vWav(buf) {
  const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
  let a;
  try { a = await ac.decodeAudioData(buf); }
  catch (e) { throw new Error('Телефонът не разчете този файл. Пробвай друг запис (m4a, mp3, wav)'); }
  finally { if (ac.close) ac.close(); }
  const n = Math.ceil(Math.min(a.duration, NAY_S) * HZ), of = new OfflineAudioContext(1, Math.max(1, n), HZ), src = of.createBufferSource();
  src.buffer = a; src.connect(of.destination); src.start();
  const x = (await of.startRendering()).getChannelData(0), d = new DataView(new ArrayBuffer(44 + x.length * 2));
  const s = (o, t) => { for (let i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); d.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, HZ, true); d.setUint32(28, HZ * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) d.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return d.buffer;
}

export function initGlas(card) {
  card.innerHTML = `
    <div class="ct"><span>Глас</span><span class="ct-r"><span class="dim" data-r="st">—</span></span></div>
    <div class="nravi" data-r="dumi"></div>
    <div class="small dim glas-msg" data-r="msg" role="status">&nbsp;</div>
    <details class="glas-nov">
      <summary>Нов запис и сила</summary>
      <label class="small dim">Дума<input class="inp" data-r="ime" type="text" maxlength="24" value="Лея" autocomplete="off"></label>
      <div class="nravi">
        <label class="btn" role="button" tabindex="0">От телефона<input type="file" accept="audio/*" data-r="fayl" hidden></label>
        <button class="btn" type="button" data-a="mik">От робота, 3 s</button>
      </div>
      <div class="follow"><span class="k">Сила</span><span class="part-sila"><input class="rng" type="range" min="0" max="100" step="5" value="25" data-r="sila" aria-label="Сила на гласа"><output class="num" data-r="silaV">—</output></span></div>
      <div data-r="svoi"></div>
    </details>`;
  const R = {};
  for (const e of card.querySelectorAll('[data-r]')) R[e.dataset.r] = e;
  let j = null, doMs = 0, busy = false, msgDo = 0, potv = null, spryan = false;

  const chaka = () => Math.max(0, Math.ceil((doMs - performance.now()) / 1000));
  function kazhiMi(t, losho, ms = 8000) {
    setT(R.msg, t);
    R.msg.className = 'small glas-msg ' + (losho ? 'warnc' : 'dim');
    msgDo = performance.now() + ms;
  }
  function vreme() {                       // паузата и надписите, няколко пъти в секунда
    const c = chaka(), govori = state.sound.playing && state.sound.name === 'glas', zab = busy || !!(j && j.stava);
    for (const b of R.dumi.children) if (isLive()) b.disabled = zab || c > 0;
    setT(R.st, zab && j && j.stava ? j.stava + '…' : govori ? 'говори' : c > 0 ? 'пак след ' + c + ' s' : j ? 'готов' : '—');
    if (performance.now() > msgDo) {
      R.msg.className = 'small glas-msg dim';
      setT(R.msg, 'Казва го тихо, най-често на 5 s');
    }
  }
  function draw(n) {
    j = n;
    doMs = performance.now() + (n.chaka || 0) * 1000;
    R.dumi.innerHTML = n.dumi.map((d) => `<button class="btn" type="button" data-ime="${esc(d.ime)}">${esc(d.ime)}</button>`).join('');
    const svoi = n.dumi.filter((d) => d.svoy);
    R.svoi.innerHTML = svoi.map((d) => `<div class="part"><span class="part-n">${esc(d.ime)} <i class="dim">${d.s} s</i></span><button class="btn mini bad" type="button" data-iz="${esc(d.ime)}">Изтрий</button></div>`).join('');
    if (document.activeElement !== R.sila) { R.sila.value = n.sila; pokSila(); }
    vreme();
  }
  const pokSila = () => { setT(R.silaV, R.sila.value + '%'); R.sila.style.setProperty('--p', R.sila.value + '%'); };

  async function rabota(fn) {
    if (busy) return;
    busy = true;
    vreme();
    try { await fn(); } catch (e) { kazhiMi(String(e.message || e), true); toast(String(e.message || e), true); }
    busy = false;
    vreme();
  }
  // Записът се пази от робота; тук се чака да свърши и се казва станал ли е
  async function dokraj(ime) {
    for (let i = 0; i < 40 && !spryan; i++) {
      await cakai(400);
      draw(await kazhi());
      if (!j.stava) {
        if (j.greshka) throw new Error('Записът не стана: ' + j.greshka);
        kazhiMi('„' + ime + '“ е записано. Натисни го, за да го чуеш');
        return;
      }
      if (j.stava === 'пази') kazhiMi('Пази се…');
    }
    if (!spryan) throw new Error('Роботът не каза, че е готов');
  }
  function ime() {
    const t = R.ime.value.trim();
    if (!t) throw new Error('Напиши думата');
    if (/["\\<>&']/.test(t) || new TextEncoder().encode(t).length > 31) throw new Error('Думата е дълга или има кавички');
    return t;
  }

  card.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.ime) rabota(async () => draw(await kazhi(kav(b.dataset.ime))));
    else if (b.dataset.a === 'mik') {
      rabota(async () => {
        const t = ime();
        draw(await kazhi('zapis ' + kav(t) + ' 3'));
        kazhiMi('Говори до главата на робота, след сигнала', false, 5000);
        await dokraj(t);
      });
    } else if (b.dataset.iz) {
      if (potv !== b) {                    // второ натискане (1.3): записът не се връща
        potv = b; b.classList.add('armed'); b.textContent = 'Наистина?';
        setTimeout(() => { if (potv === b) { potv = null; b.classList.remove('armed'); b.textContent = 'Изтрий'; } }, 3000);
        return;
      }
      potv = null;
      rabota(async () => { draw(await kazhi('iztriy ' + kav(b.dataset.iz))); await cakai(300); draw(await kazhi()); if (j.greshka) throw new Error(j.greshka); });
    }
  });
  R.fayl.addEventListener('change', () => {
    const f = R.fayl.files[0];
    R.fayl.value = '';
    if (!f) return;
    rabota(async () => {
      const t = ime();
      if (f.size > 20e6) throw new Error('Файлът е много голям: трябва запис до няколко секунди');
      kazhiMi('Приготвям записа…');
      const wav = await vWav(await f.arrayBuffer());
      const r = await (await fetch(url('/api/glas?ime=' + encodeURIComponent(t)), { method: 'POST', body: wav })).json();
      if (!r.ok) throw new Error('Записът не стана: ' + r.err);
      await dokraj(t);
    });
  });
  card.querySelector('label.btn').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); R.fayl.click(); } });
  R.sila.addEventListener('input', pokSila);
  R.sila.addEventListener('change', () => rabota(async () => draw(await kazhi('sila ' + R.sila.value))));

  const tik = setInterval(() => { if (card.offsetParent) vreme(); }, 250);
  return {
    async show() { try { draw(await kazhi()); } catch (e) { kazhiMi(String(e.message || e), true, 3600e3); } },
    destroy() { spryan = true; clearInterval(tik); },
  };
}
