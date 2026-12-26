// Раздел „Управление“: камера с HUD, профил, два джойстика (движение и глава), режими, серви, наклон на главата,
// състояние. Всичко от раздел „Управление“ на телефонното приложение; поведението и текстовете са същите.
import { net, on, sendOrWarn, headSet } from '../net_ws.js';
import { fx, STATE_BG, FLAGS, faultInfo, toast, DEMO_NOTE, setT, setH, setC, setW } from './ui.js';
import { konzola, url, isLive } from './api.js';
import { camApi } from '../ui/camera.js';
import { distCss } from '../ui/util.js';
import { lockDemo } from './lock.js';
import { centrStart, centrDone } from './actions.js';
import { initNrav } from './nrav.js';
import { initGlas } from './glas.js';
import { initGost } from './gost.js';
// джойстиците, режимите и профилът са общи с плочките на Табло
import { makeDrive, makeHead, makeRezhimi, makeProfil, centerHeads, releaseDrive, servoAllOn, capText } from './upravlenie.js';

const TILT_STEP_US = 4, US_PER_DEG = 3.57;  // всяко натискане мести средата с 4 µs (около 1°)

export function init(root) {
  root.innerHTML = `
  ${DEMO_NOTE}
  <div class="ctl">
    <div class="ctl-col ctl-l">
      <div class="card c-cstate">
        <div class="ct"><span>Състояние</span><span class="ct-r"><span class="chip off" data-r="state">—</span><span class="chip bad" data-r="fault" hidden></span></span></div>
        <div class="tiles">
          <div class="tile"><span class="k">наклон</span><b data-r="pitch">—</b><u>°</u></div>
          <div class="tile"><span class="k">скорост</span><b data-r="speed">—</b><u>mm/s</u></div>
          <div class="tile"><span class="k">батерия</span><b data-r="vbat">—</b><u>V</u></div>
          <div class="tile"><span class="k">ток</span><b data-r="cur">—</b><u>A</u></div>
        </div>
        <div class="riskrow"><span class="k">риск</span><span class="rbar"><i data-r="risk"></i></span><b class="num" data-r="riskv">0%</b></div>
        <div class="flags" data-r="flags"></div>
        <div class="kv">
          <div><span class="k">глава наклон</span><b data-r="hPitch">—</b></div>
          <div><span class="k">глава roll</span><b data-r="hRoll">—</b></div>
          <div><span class="k">компас</span><b data-r="hHead">—</b></div>
          <div><span class="k">ток серва</span><b data-r="iSrv">—</b></div>
          <div><span class="k">GPS</span><b data-r="gps">—</b></div>
          <div><span class="k">връзка с тялото</span><b data-r="lAge">—</b></div>
        </div>
      </div>
      <div class="card c-tof">
        <div class="ct"><span>ToF 8×8</span><span class="ct-r">червено близо, синьо далеч</span></div>
        <div class="tofgrid" data-r="tof"></div>
      </div>
      <div class="card c-srv">
        <div class="ct"><span>Серви на главата</span><span class="ct-r"><span class="chip off" data-r="srvChip">—</span></span></div>
        <div class="srv-st" data-r="srvSt">—</div>
        <div class="srv-cut" data-r="cutBox" hidden>
          <div><b>СПРЯНО</b> <span data-r="cutWhich"></span><div class="small">пазачът е спрял сервата</div></div>
          <button class="btn bad" type="button" data-act="srvAgain">Пусни пак</button>
        </div>
        <div class="btnrow">
          <button class="btn" type="button" data-act="srv">Серва: вкл</button>
          <button class="btn" type="button" data-act="center">Глава в центъра</button>
          <button class="btn" type="button" data-act="centr">Центриране</button>
          <button class="btn" type="button" data-act="krai">Краища</button>
        </div>
        <div class="cz" data-r="krBox" hidden>
          <div class="cpad">
            <span></span><button class="btn" type="button" data-krai="0,1" title="Нагоре (задръж)">▲</button><span></span>
            <button class="btn" type="button" data-krai="-1,0" title="Наляво (задръж)">◀</button>
            <button class="btn" type="button" data-krai="0,-1" title="Надолу (задръж)">▼</button>
            <button class="btn" type="button" data-krai="1,0" title="Надясно (задръж)">▶</button>
          </div>
          <div class="small dim" data-r="krMsg">—</div>
          <div class="btnrow">
            <button class="btn acc" type="button" data-act="krTuk">Това е краят</button>
            <button class="btn" type="button" data-act="krStop">Готово</button>
          </div>
        </div>
        <div class="cz" data-r="czBox" hidden>
          <div class="cpad">
            <span></span><button class="btn" type="button" data-nudge="0,1" title="Главата нагоре с 1°">▲</button><span></span>
            <button class="btn" type="button" data-nudge="-1,0" title="Главата наляво с 1°">◀</button>
            <button class="btn" type="button" data-nudge="0,-1" title="Главата надолу с 1°">▼</button>
            <button class="btn" type="button" data-nudge="1,0" title="Главата надясно с 1°">▶</button>
          </div>
          <div class="small dim" data-r="czMsg">—</div>
          <div class="btnrow">
            <button class="btn acc" type="button" data-act="czSave">Това е центърът</button>
            <button class="btn" type="button" data-act="czCancel">Отказ</button>
          </div>
        </div>
        <div class="follow">
          <span class="k">Главата следи очите</span>
          <span class="seg seg-sm"><button type="button" data-follow="da">Да</button><button type="button" data-follow="ne">Не</button></span>
          <span class="small dim" data-r="followMsg">—</span>
        </div>
      </div>
    </div>

    <div class="ctl-col ctl-c">
      <div class="card c-ctlcam">
        <div class="ct cam-head"><span>Камера</span><span class="ct-r"><span class="small" data-r="camInfo">—</span><button class="btn mini" type="button" data-act="camcfg">⚙ Камера</button></span></div>
        <div class="ctl-cam" data-r="camHost"></div>
        <div class="camcfg" data-r="camCfg" hidden>
          <div class="follow"><span class="k">Размер</span><span class="seg seg-sm" data-r="segRez"><button type="button" data-rez="shirok" title="Целият изглед на обектива, 640×480">Широк</button><button type="button" data-rez="640x480">640×480</button><button type="button" data-rez="800x640">800×640</button><button type="button" data-rez="1280x960">1280×960</button><button type="button" data-rez="1920x1080">1920×1080</button></span></div>
          <div class="follow"><span class="k">Мащаб</span><span class="seg seg-sm" data-r="segZoom"><button type="button" data-zoom="1">1×</button><button type="button" data-zoom="2">2×</button><button type="button" data-zoom="4">4×</button></span>
            <span class="k kq">Качество</span><span class="seg seg-sm" data-r="segQ"><button type="button" data-q="40">40</button><button type="button" data-q="60">60</button><button type="button" data-q="80">80</button></span></div>
          <div class="follow"><span class="k">Стабилизатор</span><button class="klyuche" type="button" role="switch" data-act="stab" data-r="stab" aria-label="Стабилизатор на картината"><i></i></button><span class="small dim" data-r="stabInfo">—</span></div>
          <div class="follow"><span class="k">Бяло</span><span class="seg seg-sm" data-r="segBb"><button type="button" data-bb="auto">Авто</button><button type="button" data-bb="den">Дневна</button><button type="button" data-bb="oblak">Облачно</button><button type="button" data-bb="krushka">Крушка</button><button type="button" data-bb="lum">Луминесц.</button></span>
            <span class="btnrow"><button class="btn mini" type="button" data-warm="-1" title="Малко повече синьо">по-студено</button><button class="btn mini" type="button" data-warm="1" title="Малко повече червено">по-топло</button></span>
            <span class="small dim" data-r="bbInfo">—</span></div>
        </div>
      </div>
      <div class="card c-prof" data-r="profCard"></div>
    </div>

    <div class="ctl-col ctl-r">
      <div class="card c-sticks">
        <div class="sticks" data-r="sticks"></div>
        <div class="keyhint small dim">Клавиатура: стрелките карат · Space = СТОП</div>
      </div>
      <div class="card c-nrav" data-r="nravCard"></div>
      <div class="card c-glas" data-r="glasCard"></div>
      <div class="card c-gost" data-r="gostCard"></div>
      <div class="card c-misc">
        <button class="btn off" type="button" data-act="off">Изключи робота</button>
      </div>
    </div>

    <div class="ctl-col ctl-a">
      <div class="card c-act">
        <div class="act-row" data-r="actRow">
          <div class="trim">
            <button class="btn big" type="button" data-act="tiltUp" title="Средата на наклона: −4 µs">Глава ▲ 1°</button>
            <button class="btn big" type="button" data-act="tiltDn" title="Средата на наклона: +4 µs">Глава ▼ 1°</button>
          </div>
        </div>
        <div class="small dim trimmsg"><span data-r="tiltMsg">средата на наклона: мести се с ▲ ▼ и се записва сама (4 µs ≈ 1°)</span> <span class="trimnote">· „надолу“ = повече µs (изведено, не е потвърдено на око)</span></div>
      </div>
    </div>
  </div>`;

  const R = {};
  for (const e of root.querySelectorAll('[data-r]')) R[e.dataset.r] = e;
  const tofCells = [];
  for (let i = 0; i < 64; i++) { const d = document.createElement('i'); R.tof.appendChild(d); tofCells.push(d); }

  let visible = false;
  let last = null;
  const lastH = () => (net.st && net.st.h) || {};

  // ── джойстици, режими, профил (js/app/upravlenie.js; стрелките карат, докато джойстикът се вижда) ──
  R.sticks.append(makeDrive().el, makeHead().el);
  R.actRow.prepend(makeRezhimi().el);
  R.profCard.append(makeProfil().el);

  // ── камерата, сервата, следенето ──
  root.addEventListener('click', async (ev) => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.rez || t.dataset.zoom) {          // размер или мащаб: камерата се прави наново за около половин секунда
      setT(R.camInfo, 'сменям...');
      try {
        const o = await (await fetch(url('/api/cam?' + (t.dataset.rez ? 'rez=' + t.dataset.rez : 'zoom=' + t.dataset.zoom)), { method: 'POST' })).json();
        if (o.ok && !o.meni) toast(t.dataset.rez === 'shirok' ? 'Главата още не познава широкия изглед: иска нов фърмуер' : 'Главата не прие размера', true);
      } catch (e) { /* пак */ }
      setTimeout(() => { const c = camApi(); if (c) c.restart(); }, 1200);
    } else if (t.dataset.bb) {                             // баланс на бялото: готов режим
      fetch(url('/api/cam?bb=' + t.dataset.bb), { method: 'POST' }).catch(() => {});
    } else if (t.dataset.warm) {                           // по-топло/по-студено: червеното и синьото в обратни посоки от сегашното
      const c = (last && last.c) || {};
      if (!c.gr || !c.gb) return;
      const k = 1 + 0.05 * +t.dataset.warm, lim = (v) => Math.min(3.99, Math.max(0.5, v));
      fetch(url('/api/cam?gr=' + lim(c.gr * k).toFixed(2) + '&gb=' + lim(c.gb / k).toFixed(2)), { method: 'POST' }).catch(() => {});
    } else if (t.dataset.q) {
      fetch(url('/api/cam?q=' + t.dataset.q), { method: 'POST' }).catch(() => {});
    } else if (t.dataset.follow) {
      setFollow(t.dataset.follow);
    } else if (t.dataset.nudge) {
      czNudge(...t.dataset.nudge.split(',').map(Number));
    } else if (t.dataset.act) {
      act(t.dataset.act);
    }
  });

  // ── сервата ──
  let tiltBusy = false;
  /* Средата на наклона на главата: всяко натискане мести средата с 4 µs (около 1°), записва я (servo trim, в паметта
   * на главата) и праща главата там (servo center). През конзолата по мрежата. Повече µs: главата надолу. */
  async function tiltNudge(dir) {
    if (tiltBusy) return;
    tiltBusy = true;
    try {
      const m = /tilt:.*?център (\d+)/.exec(await konzola('servo'));
      if (!m) throw new Error('средата на наклона не се разбра');
      const t = /= (\d+) us/.exec(await konzola('servo trim tilt ' + (+m[1] + dir * TILT_STEP_US)));
      const c = await konzola('servo center');
      if (!/към центъра/.test(c)) toast(c.trim(), true);
      if (t) R.tiltMsg.textContent = 'средата на наклона: ' + t[1] + ' µs (' + fx((t[1] - 1500) / US_PER_DEG, 1) + '° от 1500), записана';
    } catch (e) { toast('' + e, true); }
    tiltBusy = false;
  }
  /* Центровка с рамената на място (Михаил, 2026-11-27: „бутончета за центровка, цъкам малко по малко да мърдат
   * главата и накрая, като е в центъра, да кажа, че това е центърът“). Стрелките местят главата с по 1° около
   * записаната среда (както джойстика); „Това е центърът“ записва мястото като среда на двете серва (servo trim, в
   * паметта на главата). Ако главата е забравила центрирането, сервата се пускат направо на 1500 µs. Докато трае,
   * главата не следи очите; после следенето се връща, както е било. */
  let cz = null, czBusy = false;           // cz: {dp, dt, follow, seen}: отместването в градуси, следеше ли очите, видени ли са вкл.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function czShow() {
    R.czBox.hidden = !cz;
    if (!cz) return;
    const a = [];
    if (cz.dp) a.push((cz.dp > 0 ? 'надясно ' : 'наляво ') + Math.abs(cz.dp) + '°');
    if (cz.dt) a.push((cz.dt > 0 ? 'нагоре ' : 'надолу ') + Math.abs(cz.dt) + '°');
    setT(R.czMsg, a.length ? a.join(' · ') + ' от старата среда' : 'стрелките местят главата с по 1°, докато гледа право напред');
  }
  async function czRun(fn) {
    if (czBusy) return;
    czBusy = true;
    try { await fn(); } catch (e) { toast(String(e.message || e), true); }
    czBusy = false;
  }
  const czStart = () => czRun(async () => {
    if (!isLive()) { toast('Демо: няма робот', true); return; }
    const h = lastH();
    if (!servoAllOn(h)) {
      if (!h.cal) {                        // забравеното центриране: направо на 1500 µs, без сваляне на рамената
        await konzola('servo centrirane da');
        const r = await konzola('servo centrirani da');
        if (!/записано/.test(r)) throw new Error(r.trim() || 'сервата не тръгнаха');
      } else {
        const r = await konzola('servo on');
        if (!/пуснати/.test(r)) throw new Error(r.trim() || 'сервата не тръгнаха');
      }
    }
    const f = /главата следи: (да|не)/.exec(await konzola('oci'));
    const follow = !!f && f[1] === 'да';
    if (follow) await konzola('oci glava ne');
    cz = { dp: 0, dt: 0, follow };
    headSet(0, 0);
    centerHeads();
    czShow();
    readFollow();
  });
  function czNudge(dx, dy) {
    if (!cz) return;
    cz.dp += dx;
    cz.dt += dy;
    headSet(cz.dp, cz.dt);
    czShow();
  }
  async function czEnd() {
    const f = cz && cz.follow;
    cz = null;
    czShow();
    if (f) await konzola('oci glava da');
    readFollow();
  }
  const czSave = () => czRun(async () => {
    if (!cz) return;
    await sleep(250);                      // последната стрелка да е стигнала до главата
    const s = await konzola('servo');
    const p = /pan\s*:\s*импулс \d+ us \(цел (\d+)\)/.exec(s), t = /tilt\s*:\s*импулс \d+ us \(цел (\d+)\)/.exec(s);
    if (!p || !t) throw new Error('мястото на сервата не се разбра');
    await konzola('servo trim pan ' + p[1]);
    await konzola('servo trim tilt ' + t[1]);
    await konzola('servo center');
    centerHeads();
    await czEnd();
    toast('Записано: това е центърът (pan ' + p[1] + ' µs, tilt ' + t[1] + ' µs)');
  });
  const czCancel = () => czRun(async () => {
    if (!cz) return;
    headSet(0, 0);                         // обратно на старата среда
    centerHeads();
    await czEnd();
  });

  /* Краищата (Михаил, 2026-12-24: „да го движа с някакви стрелки до края и да ти кажа това е края“). Задържана, стрелката
   * местят главата с по 1° и извън досегашния таван; „Това е краят“ го записва за тази посока (servo krai) и главата се
   * връща в центъра за следващата. Докато трае, главата нито следи, нито се държи хоризонтално (в самата глава). */
  const KRAI_US = 4;                       // около 1°
  const KR_IME = { '0,1': 'нагоре', '0,-1': 'надолу', '-1,0': 'наляво', '1,0': 'надясно' };
  let kr = null, krDarzhi = null, krBusy = false;     // kr: {pos: последната посока, us, center, gotovi}
  function krShow(t) {
    R.krBox.hidden = !kr;
    if (!kr) return;
    const g = kr.gotovi.size ? ' Записани: ' + [...kr.gotovi].join(', ') + '.' : '';
    setT(R.krMsg, (t || (kr.pos ? KR_IME[kr.pos] + ' ' + Math.round(Math.abs(kr.us - kr.center[kr.pos[0] === '0' ? 'tilt' : 'pan']) / US_PER_DEG) + '° от центъра'
      : 'задръж стрелка, докато главата опре почти докрай')) + '.' + g);
  }
  async function krStart() {
    if (!isLive()) { toast('Демо: няма робот', true); return; }
    if (cz) { toast('Първо завърши центрирането', true); return; }
    if (!servoAllOn(lastH())) { toast('Първо „Серва: вкл“', true); return; }
    const b = (net.st && net.st.b) || {};
    if (b.st === 'BALANCING') { toast('Първо „Покой“: докато балансира, главата не бива да стига до края', true); return; }
    try {
      const t = await konzola('servo krai');
      const p = /pan: .*център (\d+)/.exec(t), q = /tilt: .*център (\d+)/.exec(t);
      if (!p || !q) { toast('Главата още няма тази възможност: иска новата програма', true); return; }
      kr = { pos: null, us: 0, center: { pan: +p[1], tilt: +q[1] }, gotovi: new Set() };
      krShow();
    } catch (e) { toast('' + e, true); }
  }
  async function krMesti(pos) {
    if (!kr || krBusy) return;
    krBusy = true;
    const [dx, dy] = pos.split(',').map(Number), os = dy ? 'tilt' : 'pan';
    try {
      if (kr.pos && (kr.pos[0] === '0') !== (pos[0] === '0')) await konzola('servo krai stop');    // друга ос: първо в центъра
      do {
        const m = /място: \w+ (\d+) us/.exec(await konzola('servo krai ' + os + ' ' + (-(dx || dy) * KRAI_US)));
        if (!m) { toast('Сервото е спряно: опряло е или пазачът го е спрял. Натисни „Пусни пак“', true); krDarzhi = null; break; }
        if (!kr) break;
        kr.us = +m[1];
        // минала ли е през центъра, посоката е другата
        const g = (kr.center[os] - kr.us) * (dx || dy) >= 0 ? pos : dx ? (-dx) + ',0' : '0,' + (-dy);
        kr.pos = g;
        krShow();
        await sleep(60);
      } while (krDarzhi === pos && kr);
    } catch (e) { toast('' + e, true); krDarzhi = null; }
    krBusy = false;
  }
  async function krTuk() {
    if (!kr || !kr.pos) { toast('Първо стигни до край със стрелките', true); return; }
    try {
      const t = await konzola('servo krai ' + (kr.pos[0] === '0' ? 'tilt' : 'pan') + ' tuk');
      if (!/край записан/.test(t)) { toast(t.trim() || 'не се записа', true); return; }
      kr.gotovi.add(KR_IME[kr.pos]);
      kr.pos = null;
      krShow('записано, главата се връща; следващата посока');
    } catch (e) { toast('' + e, true); }
  }
  async function krStop() {
    krDarzhi = null;
    kr = null;
    krShow();
    try { await konzola('servo krai stop'); } catch (e) { /* главата сама се връща след 2 минути */ }
  }
  for (const k of R.krBox.querySelectorAll('[data-krai]')) {
    k.addEventListener('pointerdown', (ev) => { ev.preventDefault(); krDarzhi = k.dataset.krai; krMesti(krDarzhi); });
    for (const n of ['pointerup', 'pointerleave', 'pointercancel']) k.addEventListener(n, () => { krDarzhi = null; });
  }

  function act(a) {
    const h = lastH();
    switch (a) {
      case 'srv':
        if (h.sm === 'cent') { sendOrWarn({ cmd: 'servooff' }); return; }            // отказ от центрирането
        if (!servoAllOn(h) && !h.cal) { toast('Първо „Центриране“: без него сервата са без импулси', true); return; }
        sendOrWarn({ cmd: servoAllOn(h) ? 'servooff' : 'servoon' });
        break;
      case 'krai': if (kr) krStop(); else krStart(); break;
      case 'krTuk': krTuk(); break;
      case 'krStop': krStop(); break;
      case 'srvAgain':
        if (!h.cal) { toast('Първо „Центриране“: без него сервата са без импулси', true); return; }
        sendOrWarn({ cmd: 'servoon' });
        break;
      case 'center': centerHeads(); sendOrWarn({ cmd: 'center' }); break;
      case 'centr': if (h.sm === 'cent') centrDone(); else if (!cz) czStart(); break;
      case 'czSave': czSave(); break;
      case 'czCancel': czCancel(); break;
      case 'tiltUp': tiltNudge(-1); break;
      case 'tiltDn': tiltNudge(+1); break;
      case 'off': if (confirm('Да изключа ли робота?')) sendOrWarn({ cmd: 'off' }); break;
      case 'camcfg': R.camCfg.hidden = !R.camCfg.hidden; break;
      case 'stab': { const k = camApi(); if (k) { k.stabilizator.smeni(!k.stabilizator.vklyuchen()); renderStab(); } break; }     // само в екрана, на робота не се праща нищо
      default: break;
    }
  }

  // ── следене на главата (oci glava da|ne), записано в паметта на главата ──
  async function readFollow() {
    if (!isLive()) { setT(R.followMsg, '—'); return; }
    try {
      const m = /главата следи: (да|не)/.exec(await konzola('oci'));
      markFollow(m ? m[1] : null);
    } catch (e) { setT(R.followMsg, 'не се прочете'); }
  }
  function markFollow(v) {                 // v: „да“ | „не“ (както го печата конзолата) | null
    const k = v === 'да' ? 'da' : v === 'не' ? 'ne' : null;
    for (const b of root.querySelectorAll('[data-follow]')) b.classList.toggle('on', b.dataset.follow === k);
    setT(R.followMsg, v ? (v === 'да' ? 'следи (записано в паметта на главата)' : 'не следи (записано в паметта на главата)') : '—');
  }
  async function setFollow(v) {
    try {
      const t = (await konzola('oci glava ' + v)).trim().split('\n')[0];
      toast(t || ('oci glava ' + v));
    } catch (e) { toast('' + e, true); }
    readFollow();
  }

  // ── показване ──
  function renderServo(h) {
    const sm = h.sm || (h.srv ? 'on' : 'off');
    const cut = (h.cut || []).map((x, i) => x ? (i ? 'tilt' : 'pan') : '').filter(Boolean);
    const cap = capText(h);
    let st, cls = 'off';
    if (sm === 'cent') { st = 'центриране: ' + (h.us || [1500, 1500]).join(' / ') + ' µs; сложи рамената, после „Рамената са сложени“'; cls = 'warn'; }
    else if (sm === 'on') { st = 'ограничени ' + cap; cls = 'accent'; }
    else if (sm === 'park') { st = 'към центъра, после без импулси'; cls = 'warn'; }
    else { st = h.cal ? 'без импулси' : 'без импулси: първо „Центриране“'; cls = h.cal ? 'off' : 'warn'; }
    if (cut.length) cls = 'bad';
    let line = st;
    if (h.wd > 0) line += ' · пазачът на IMU следи';
    /* пазачът на тока без верен ток или научен покой не работи: сервата са пуснати, а запънато не се вижда */
    if ((sm === 'on' || sm === 'cent') && h.gr === false) {
      line += ' · пазачът на тока НЕ Е ГОТОВ' + (h.grs ? ' (' + h.grs + ')' : '');
      if (cls !== 'bad') cls = 'warn';
    }
    setT(R.srvSt, line);
    R.srvSt.classList.toggle('bad', cls === 'bad');
    setT(R.srvChip, cut.length ? 'СПРЯНО' : sm === 'on' ? 'ВКЛ' : sm === 'cent' ? 'ЦЕНТЪР' : sm === 'park' ? 'ПАРК' : 'ИЗКЛ');
    setC(R.srvChip, 'chip ' + cls);
    R.cutBox.hidden = !cut.length;
    setT(R.cutWhich, cut.join(' и '));
    const on = servoAllOn(h);
    const btn = (a) => root.querySelector('[data-act="' + a + '"]');
    setT(btn('srv'), sm === 'cent' ? 'Спри центрирането' : on ? 'Серва: изкл' : 'Серва: вкл');
    setT(btn('centr'), sm === 'cent' ? 'Рамената са сложени' : 'Центриране');
    btn('centr').classList.toggle('acc', !cz && (sm === 'cent' || !h.cal));
    if (isLive()) btn('centr').disabled = !!cz;
    /* сервата изключени отвън: центровката свършва без запис. Телеметрията закъснява: първо трябва да ги е видяла вкл. */
    if (cz && sm === 'on') cz.seen = true;
    else if (cz && cz.seen && !czBusy && sm === 'off') czRun(czEnd);
    if (isLive()) btn('center').disabled = sm !== 'on';
    return sm === 'on' ? 'ограничени ' + cap + (cut.length ? ', СПРЯНО' : '') : sm === 'cent' ? 'центриране' : sm === 'park' ? 'към центъра' : (h.cal ? 'без импулси' : 'не са центрирани');
  }

  // Стабилизаторът (docs/35): ключето и какво прави сега
  const STAB = { izkl: 'изключен: картината е, както идва', raboti: 'маха люлеенето, картината е увеличена 15%', chaka: 'чака кадър', bez: 'не работи: главата иска нов фърмуер', brauzar: 'не работи: този браузър не може' };
  function renderStab() {
    const k = camApi();
    if (!k) return;
    const on = k.stabilizator.vklyuchen(), t = 'Стабилизатор: ' + (on ? 'включен, натисни за изкл.' : 'изключен, натисни за вкл.');
    setC(R.stab, 'klyuche' + (on ? ' on' : ''));
    if (R.stab.title !== t) { R.stab.title = t; R.stab.setAttribute('aria-checked', on ? 'true' : 'false'); }
    setT(R.stabInfo, STAB[k.stabilizator.sast()]);
  }
  function render(s) {
    last = s;
    if (!visible) return;
    const b = s.b || {};
    const linkOk = net.linkOk;
    const stText = !linkOk ? 'няма връзка' : b.on ? (STATE_BG[b.st] || b.st || '—') : 'тялото мълчи';
    const spi = (linkOk && s.h && s.h.spi) || 0;         // 1 ляга, 2 заспива, 3 спи
    setT(R.state, spi ? ['', 'Ляга', 'Заспива', 'Спи'][spi] : stText);
    setC(R.state, 'chip ' + (!linkOk || !b.on ? 'bad' : b.st === 'BALANCING' ? 'accent' : (b.st === 'FALLEN' || b.st === 'LOW_BATTERY') ? 'bad' : 'off'));
    const fi = faultInfo(b.fault);
    R.fault.hidden = !fi;
    if (fi) { setT(R.fault, fi.text); setC(R.fault, 'chip ' + fi.cls); R.fault.title = fi.hint; }
    const vb = b.vb ? (b.vb > 6 ? fx(b.vb, 2) : 'USB') : '—';
    setT(R.vbat, vb);
    setT(R.cur, (s.cur === null || s.cur === undefined) ? '—' : fx(s.cur, 2));
    setT(R.pitch, fx(b.p, 1));
    setT(R.speed, b.v === undefined ? '—' : String(b.v));
    const risk = b.risk || 0;
    setW(R.risk, risk * 100);
    R.risk.style.background = risk > 0.6 ? 'var(--bad)' : risk > 0.3 ? 'var(--warn)' : 'var(--good)';
    setT(R.riskv, Math.round(risk * 100) + '%');
    setH(R.flags, FLAGS.filter((f) => (b.fl || 0) & f[0]).map((f) => '<span class="chip warn">' + f[1] + '</span>').join(''));
    setT(R.lAge, b.on ? ('ок' + (b.lost ? ', изп. ' + b.lost + '/s' : '')) : (b.age ? b.age + ' ms' : 'няма'));

    const c = s.c || {};
    setT(R.camInfo, c.ok ? c.w + '×' + c.h + ' · ' + fx(c.fps, 0) + ' прави / ' + fx(c.net, 1) + ' стигат · ' + c.kb + ' kB · к' + c.q : 'няма камера');
    // сегашните избори в менюто на камерата
    for (const x of R.segRez.children) x.classList.toggle('on', x.dataset.rez === c.rz);
    for (const x of R.segZoom.children) x.classList.toggle('on', +x.dataset.zoom === c.z);
    for (const x of R.segBb.children) x.classList.toggle('on', x.dataset.bb === c.bb);
    for (const x of R.segQ.children) x.classList.toggle('on', +x.dataset.q === c.q);
    renderStab();
    setT(R.bbInfo, c.gr ? (c.bb === 'auto' ? 'автоматичен' : c.bb === 'ruchno' ? 'ръчен' : 'готов') + ' · червено ' + fx(c.gr, 2) + ' · синьо ' + fx(c.gb, 2) : '—');

    const h = s.h || {};
    setT(R.hPitch, h.imu ? fx(h.p, 1) + '°' : '—');
    setT(R.hRoll, h.imu ? fx(h.roll, 1) + '°' : '—');
    setT(R.hHead, h.imu ? Math.round(h.hd) + '°' : '—');
    renderServo(h);
    setT(R.iSrv, s.isv >= 0 ? fx(s.isv, 2) + ' A' : '—');
    const g = s.g || {};
    setT(R.gps, g.fix ? (fx(g.lat, 5) + ', ' + fx(g.lon, 5) + ' (' + g.sats + ')') : (g.n ? 'търси, ' + g.sats + ' сат.' : 'няма'));
    if (s.tof && s.tof.mm) {
      const mm = s.tof.mm;
      for (let i = 0; i < 64; i++) tofCells[i].style.background = mm[i] < 0 ? '#16202c' : distCss(mm[i]);
    }
  }
  on('st', render);
  on('link', () => { if (last) render(last); });

  const camHost = R.camHost;
  const nrav = initNrav(R.nravCard), glas = initGlas(R.glasCard), gost = initGost(R.gostCard);
  lockDemo(root, !isLive());

  return {
    camHost,
    show() {
      visible = true;
      nrav.show();
      glas.show();
      gost.show();
      if (last) render(last);
      readFollow();
    },
    hide() { visible = false; gost.hide(); releaseDrive(); if (kr) krStop(); },
    update(ctx) { nrav.update(ctx); },
  };
}
