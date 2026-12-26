// Приложната част на монитора: раздели, СТОП, JSON каналът към робота, единствената камера.
// Вика се от main.js след като плочките на Табло са готови (tablo: js/dash/tablo.js).
import { initNav, onTab } from './nav.js';
import { setLive } from './api.js';
import * as net from '../net_ws.js';
import { initStopbar } from './stopbar.js';
import { makeSt } from './demo_st.js';
import { camApi } from '../ui/camera.js';
import { init as initControl } from './control.js';
import { init as initPlots } from './plots.js';
import { init as initSettings } from './settings.js';
import { init as initLogs } from './logs.js';
import { init as initSystem } from './system.js';
import { initTelefon, karaneOtvoreno } from './telefon.js';

const PANES = [['ctl', initControl], ['plot', initPlots], ['set', initSettings], ['log', initLogs], ['sys', initSystem]];

export function initApp({ live, ctx, state, params, tablo }) {
  setLive(live);
  document.body.classList.add(live ? 'is-live' : 'is-demo');
  initStopbar(live);

  const mods = {};
  for (const [id, init] of PANES) {
    const host = document.getElementById('tab-' + id);
    try { mods[id] = init(host, ctx); } catch (e) { console.error('[' + id + ']', e); host.innerHTML = '<div class="miss">„' + id + '“ не се зареди: ' + String(e && e.message || e).slice(0, 160) + '</div>'; }
  }

  // връзката се пуска чак сега: разделите вече слушат съобщенията
  if (live) net.start();
  else {
    // демо: телеметрия „st“ от измисленото състояние, 10 пъти в секунда
    let n = 0;
    net.injectDemo(makeSt(state, n++));
    setInterval(() => net.injectDemo(makeSt(state, n++)), 100);
  }

  // единствената камера: на Табло (в плочката „Камера“, ако я има) или на Управление (голяма); другаде потокът е спрян
  let camSeen = 0, camStart = Date.now(), poznava = false;
  let vrazka = -1, broy = '', kadri = 0, vidyana = false;      // нашият поток според главата: коя връзка, кадри и байтове, виждала ли я е
  function applyCam(t) {
    const cam = camApi();
    if (!cam || karaneOtvoreno()) return;        // „Каране“ на телефона държи камерата
    const dash = t === 'dash' && tablo ? tablo.camHost() : null;
    if (t === 'ctl' && mods.ctl) { cam.mount(mods.ctl.camHost); cam.setActive(true); }
    else if (dash) { cam.mount(dash); cam.setActive(true); }
    else { if (t === 'dash') cam.mount(null); cam.setActive(false); }
    camStart = camSeen = Date.now();
  }
  // Върви ли НАШАТА картина. Новата глава праща „gl“: кой колко кадъра и байта е взел. Брои се и по-малкото от кадър: на бавна мрежа кадърът
  // пътува над секунда, а потокът е жив. 1 s без нито един байт: отваря се наново; преди първия цял кадър 3 s (docs/42-vrazka.md).
  // Старата глава казва само обща скорост, която остава и след като картината е спряла, и на втория гледащ: там е 3 s, а преди първия кадър 5.
  net.on('st', (s) => {
    const cam = camApi();
    if (!live || !cam) return;
    const c = s.c || {}, now = Date.now(), nova = Array.isArray(c.gl);
    if (nova !== poznava) { poznava = nova; cam.poznava(nova); }
    if (!c.ok || !cam.streaming()) return;
    if (cam.otvoren() !== vrazka) { vrazka = cam.otvoren(); broy = ''; kadri = 0; vidyana = false; camSeen = now; }
    const nash = nova && c.gl.find((x) => x[0] === cam.moya), b = nash ? nash.slice(1).join() : '';
    if (nova ? nash && b !== broy : c.net > 0) { camSeen = now; cam.varvi(!nash || nash[1] !== kadri, nova); if (nash) { broy = b; kadri = nash[1]; } vidyana = true; }
    else if (now - Math.max(camSeen, camStart) > (!nova ? (vidyana ? 3000 : 5000) : vidyana && (kadri > 0 || !nash) ? 1000 : 3000)) { cam.restart(); camStart = camSeen = now; }
  });
  document.addEventListener('visibilitychange', () => { camStart = camSeen = Date.now(); });
  let opens = 0;
  net.on('open', () => {           // при НОВО свързване потокът може да е умрял със старата връзка; първото отваряне не го пипа
    if (opens++ === 0) return;
    const cam = camApi();
    if (cam && !poznava) cam.restart();      // новата глава сама казва върви ли картината: здравият поток не се къса
    camStart = camSeen = Date.now();
  });

  let active = null;
  onTab((t, prev) => {
    ctx.tab = t;
    if (prev && mods[prev] && mods[prev].hide) mods[prev].hide();
    if (tablo && prev === 'dash' && t !== 'dash') tablo.hide();
    if (tablo && t === 'dash' && prev !== 'dash') tablo.show();
    active = mods[t] || null;
    if (active && active.show) active.show();
    applyCam(t);
  });

  let start = 'dash';
  try { start = localStorage.getItem('monitor.tab') || 'dash'; } catch (e) { /* без памет */ }
  start = params.get('tab') || start;
  initNav(start);
  initTelefon(() => applyCam(ctx.tab));

  return {
    update(ctx2) { if (active && active.update) active.update(ctx2); },
  };
}
