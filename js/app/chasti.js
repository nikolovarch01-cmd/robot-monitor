// Карта „Части“ (Настройка и плочка на Табло): включване и изключване на датчиците и другите части на главата.
// Всяка част е ред с име и ключе (ui/klyuche.js, командата „vkl“ на P4); изборът се пази на робота и след рестарт.
// Изключеното се вижда в лентата със здравето като сиво „изкл.“ (rates.js), не като повреда.
import { vkl, klyuche } from '../ui/klyuche.js';
import { esc, toast } from './ui.js';
import { konzola, isLive } from './api.js';

export function initChasti(card) {
  card.innerHTML = `
    <div class="ct"><span>Части</span><span class="ct-r"><span class="dim">пази се и след рестарт</span></span></div>
    <div class="small dim">Изключената част не мери, не грее и не пие ток. Горе в лентата е сива „изкл.“.</div>
    <div class="parts" data-keep></div>`;
  const list = card.querySelector('.parts');
  let keys = [];

  function draw(parts) {
    for (const k of keys) k.destroy();
    keys = [];
    list.innerHTML = parts.map((p) => `
      <div class="part${p.e ? '' : ' none'}">
        <span class="part-n">${esc(p.ime)}${p.e ? '' : ' <i class="dim">няма я</i>'}</span>
      </div>`).join('');
    [...list.children].forEach((row, i) => {
      const k = klyuche(parts[i].id, parts[i].ime);
      if (parts[i].id === 'zvuk' && parts[i].e) row.appendChild(sila());
      row.appendChild(k.el);
      keys.push(k);
    });
  }

  /* Колко силен е звукът (Михаил, 2026-12-24): плъзгач до ключето. При пускане се записва (zvuk sila) и роботът
   * казва нещо, за да се чуе. */
  function sila() {
    const el = document.createElement('span');
    el.className = 'part-sila';
    el.innerHTML = '<input class="rng" type="range" min="0" max="100" step="5" value="40" aria-label="Сила на звука"><output class="num">—</output>';
    const inp = el.querySelector('input'), out = el.querySelector('output');
    const show = () => { out.textContent = inp.value + '%'; inp.style.setProperty('--p', inp.value + '%'); };
    inp.disabled = true;
    if (isLive()) konzola('zvuk').then((t) => {
      const m = /сила (\d+)/.exec(t);
      if (m) { inp.value = m[1]; inp.disabled = false; show(); }
    }).catch(() => {});
    inp.addEventListener('input', show);
    inp.addEventListener('change', async () => {
      try { await konzola('zvuk sila ' + inp.value); if (+inp.value) await konzola('zvuk radost'); }
      catch (e) { toast('' + e, true); }
    });
    return el;
  }

  async function load() {
    try { draw((await vkl('vkl')).filter((p) => p.id !== 'razh')); }      // разходката е режим: бутонът ѝ е в Управление
    catch (e) { for (const k of keys) k.destroy(); keys = []; list.innerHTML = `<div class="small warnc">${esc(e.message || e)}</div>`; }
  }

  return {
    show: load,
    // състоянието идва и от честотите (веднъж в секунда): ключетата се сверяват с тях
    update(ctx) { if (ctx.slow) for (const k of keys) k.update(); },
    destroy() { for (const k of keys) k.destroy(); keys = []; },
  };
}
