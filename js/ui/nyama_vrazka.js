// Надписът върху картината, когато роботът не се чува или картината стои: иначе на цял екран замръзналата картина изглежда като жива
// (docs/42-vrazka.md). Не хваща пръста и стои под СТОП, „Баланс“, × и джойстиците.
import { setText } from './util.js';
import { net, stopPending } from '../net_ws.js';

const TIHO_MS = 1000;           // толкова без телеметрия или без нов кадър
const RYADKO_MS = 1500;         // старата глава казва скоростта на картината веднъж в секунда

export function nadpis(stage) {
  const el = document.createElement('div');
  el.className = 'cam-nv';
  el.hidden = true;
  el.setAttribute('role', 'status');
  el.innerHTML = '<div class="cam-nv-t"></div><div class="cam-nv-s"></div><div class="cam-nv-s" hidden>СТОП чака: тръгва пръв, щом се свърже</div>';
  stage.appendChild(el);
  const [ime, vreme, stop] = el.children;
  // k: null, ако на екрана няма картина (там е заместителят), иначе { ot: кога е последният кадър, promezh: ms между последните два,
  // bayt: кога е последният байт, chesto: главата казва всеки кадър }
  return {
    update(k) {
      const t = Date.now(), tiho = t - net.stAt, robot = net.live && net.stAt > 0 && tiho > TIHO_MS;      // stAt 0: още не е имало връзка
      const stoi = k && net.live ? t - k.ot : 0, prag = k && k.chesto ? TIHO_MS : RYADKO_MS;
      const bavna = !robot && k && k.chesto && Math.max(stoi, k.promezh) > TIHO_MS && t - k.bayt < TIHO_MS;
      const da = robot || bavna || stoi > prag;
      if (el.hidden === da) { el.hidden = !da; stage.classList.toggle('bez-vrazka', da); }
      el.classList.toggle('bavna', !!bavna);
      if (!da) return;
      setText(ime, robot ? 'Няма връзка с робота' : bavna ? 'Камера: бавна връзка' : 'Камера: няма връзка');
      setText(vreme, robot ? `мълчи от ${Math.floor(tiho / 1000)} s` : bavna ? `нов кадър през ${(Math.max(stoi, k.promezh) / 1000).toFixed(1)} s` : `картината стои от ${Math.floor(stoi / 1000)} s`);
      const s = robot && stopPending();
      if (stop.hidden === s) stop.hidden = !s;
    },
  };
}
