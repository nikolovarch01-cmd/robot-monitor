// „Каране“ за телефона (Михаил, 2026-12-24: „режим с два джойстика, един за тялото, един за главата, и всичко останало да
// е камера, да мога да го завъртя на една страна“). Цял екран: камерата, ляв палец тялото, десен палец главата, СТОП, „Баланс“ и ×.
// Отваря се с бутона до камерата в Управление (само на екран с допир) или само, когато телефонът се завърти настрани. Страницата под него е
// закована: докато пръстът води джойстик, нищо не се плъзга.
import { doStop, net, on, stopPending, stopRecent } from '../net_ws.js';
import { makeDrive, makeHead, pratiRezhim, razhodkaTragva, releaseDrive, smeniRazhodka } from './upravlenie.js';
import { state } from '../state.js';
import { toast } from './ui.js';
import { camApi } from '../ui/camera.js';

const NASTRANI = '(pointer: coarse) and (orientation: landscape) and (max-height: 560px)';
let box = null;
export const karaneOtvoreno = () => !!box;

export function initTelefon(vrashtaneKamera) {
  let sticks = [], slusha = [];
  const stoy = (ev) => { if (ev.cancelable) ev.preventDefault(); };       // iOS: без него гумено плъзгане и мащаб с два пръста
  function otvori() {
    if (box) return;
    box = document.createElement('div');
    box.className = 'karane';
    box.innerHTML = `
      <div class="kar-cam"></div>
      <div class="kar-l"></div><div class="kar-r"></div>
      <span class="stopbar kar-stop"><button type="button" class="stopb">СТОП</button></span>
      <button type="button" class="btn go kar-bal">Баланс</button>
      <button type="button" class="btn kar-razh">Разходка</button>
      <button type="button" class="btn kar-x" aria-label="Затвори">×</button>`;
    document.body.appendChild(box);
    document.documentElement.classList.add('karane-on');
    box.addEventListener('touchmove', stoy, { passive: false });
    for (const g of ['gesturestart', 'dblclick', 'contextmenu']) box.addEventListener(g, stoy);
    const d = makeDrive(), h = makeHead();
    sticks = [d, h];
    box.querySelector('.kar-l').append(d.el);
    box.querySelector('.kar-r').append(h.el);
    const st = box.querySelector('.kar-stop .stopb');
    st.addEventListener('pointerdown', (ev) => { ev.preventDefault(); doStop(); });
    st.addEventListener('click', () => { if (!stopRecent()) doStop(); });
    // „Баланс“ (Михаил, 2026-12-26): при пускане на пръста върху бутона, не при допир като СТОП, за да не тръгне от случаен пръст
    const bal = box.querySelector('.kar-bal');
    bal.addEventListener('click', () => pratiRezhim('balance'));
    // докато балансира, казва го и е в акцент; без връзка не твърди нищо
    const pokazhi = () => {
      const da = net.linkOk && ((net.st || {}).b || {}).st === 'BALANCING', t = da ? 'Балансира' : 'Баланс';
      if (bal.textContent !== t) { bal.textContent = t; bal.classList.toggle('acc', da); bal.classList.toggle('go', !da); }
    };
    // „Разходка“ (Михаил, 2026-12-26: „искам също бутон за самостоятелна разходка“, „не виждам бутон за разходка“): вижда се винаги; докато не
    // балансира, е блед и казва какво иска. Същият бутон я спира, както и СТОП и джойстикът
    const rz = box.querySelector('.kar-razh'), balansira = () => net.linkOk && ((net.st || {}).b || {}).st === 'BALANCING';
    const pokazhiR = () => {
      const varvi = !!state.razh || razhodkaTragva(), t = varvi ? 'Спри' : 'Разходка';
      if (rz.textContent !== t) { rz.textContent = t; rz.classList.toggle('acc', varvi); }
      rz.classList.toggle('bled', !varvi && !balansira());
    };
    rz.addEventListener('click', () => { if (state.razh || razhodkaTragva() || balansira()) smeniRazhodka(pokazhiR); else toast(net.linkOk ? 'Първо „Баланс“, после „Разходка“' : 'Няма връзка с робота', true); });
    // роботът не се чува: бутоните избледняват, без надпис; натиснатият СТОП чака и го казва в бутона
    const pokazhiV = () => {
      const bez = !!box && net.live && !net.linkOk, t = bez && stopPending() ? 'СТОП чака' : 'СТОП';
      if (!box) return;
      box.classList.toggle('bez-robot', bez);
      if (st.textContent !== t) st.textContent = t;
    };
    slusha = [on('st', pokazhi), on('link', pokazhi), on('st', pokazhiR), on('link', pokazhiR), on('link', pokazhiV), on('stop', () => setTimeout(pokazhiV))];
    pokazhiV();
    pokazhi();
    pokazhiR();
    box.querySelector('.kar-x').addEventListener('click', zatvori);
    const cam = camApi();
    if (cam) { cam.mount(box.querySelector('.kar-cam')); cam.setActive(true); }
  }
  function zatvori() {
    if (!box) return;
    releaseDrive();
    for (const s of sticks) s.destroy();
    sticks = [];
    for (const f of slusha) f();
    slusha = [];
    const b = box;
    box = null;
    vrashtaneKamera();                       // рамката на камерата се маха оттук, преди да изчезне
    b.remove();
    document.documentElement.classList.remove('karane-on');
  }
  const mq = window.matchMedia(NASTRANI);
  const obarnat = () => { if (mq.matches) otvori(); else zatvori(); };
  mq.addEventListener('change', obarnat);
  if (window.matchMedia('(pointer: coarse)').matches) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn mini acc kar-otvori';
    b.textContent = 'Каране';
    b.addEventListener('click', otvori);
    const glava = document.querySelector('#tab-ctl .cam-head .ct-r');      // до „⚙ Камера“ в Управление
    if (glava) glava.prepend(b);
  }
  if (mq.matches) otvori();
}
