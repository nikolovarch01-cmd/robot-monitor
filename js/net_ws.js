// JSON каналът към робота: WebSocket /ws, точно като телефонното приложение
// (firmware/p4-head/main/www/index.html, команди и съобщения: началото на firmware/p4-head/main/web.c).
//   ключът от GET /api/k → {"hi":1,"k":...}; после главата праща телеметрия "st" на 10 Hz
//   движение {"v","w"} важи 300 ms → джойстикът го праща на 50 ms; пускане → v=0,w=0
//   СТОП {"stop":1}: три рамки, после се повтаря, докато телеметрията не покаже покой
// Пуска се само на живо (window.ROBOT_LAN или ?lan), не в демото.
import { wsBase, url } from './app/api.js';
import { toast, STATE_BG } from './app/ui.js';
import { state } from './state.js';
import { padna, varna } from './vrazka_dnevnik.js';

const STALE_MS = 1000;          // по-стара телеметрия = няма връзка (сокетът може да е още „отворен“ след рестарт на P4)
const OPEN_GRACE_MS = 1500;     // след ново свързване още толкова за ключа и първата телеметрия

export const net = {
  live: false,
  ws: null, wsOk: false, linkOk: false,
  st: null,                     // последната телеметрия „st“
  stAt: 0,                      // кога (Date.now) е дошла
  hello: null,                  // {fw, proto, params}
};

// ── абонаменти ──
const subs = {};
export function on(type, fn) {
  (subs[type] = subs[type] || []).push(fn);
  return () => { subs[type] = subs[type].filter((f) => f !== fn); };
}
function emit(type, m) {
  for (const f of (subs[type] || [])) { try { f(m); } catch (e) { console.error('[net_ws ' + type + ']', e); } }
}
export const getSt = () => net.st;

// ── изпращане ──
export function send(o) {
  if (net.ws && net.wsOk && net.ws.readyState === 1) { net.ws.send(JSON.stringify(o)); return true; }
  return false;
}
// Движение и глава: само когато предишното вече е излязло. Иначе опашката расте при бавна връзка, а СТОП чака зад нея.
export function sendLive(o) {
  if (net.ws && net.wsOk && net.ws.readyState === 1 && net.ws.bufferedAmount === 0) { net.ws.send(JSON.stringify(o)); return true; }
  return false;
}
export function sendOrWarn(o) {
  if (!net.live) { toast('Демо: няма робот', true); return false; }
  if (!send(o)) { toast('Няма връзка с главата', true); return false; }
  if (!net.linkOk) toast('Връзката не отговаря: командата може да не е стигнала', true);
  return true;
}

// ── пръстът ── за записа на картата: къде точно е бил и кога, по часовника на телефона. Командата е след кривата на джойстика и от нея не личи.
// Точки [ms, x, y]: ms по модул 100 s, x и y в хилядни (−1000..1000, + надясно и надолу). Тръгват с командата; главата не ги гледа, само ги записва.
const PRAST_NAY = 5;                     // най-много толкова на команда (50 ms): редът остава под 240 байта, повече главата не пише
const prast = { f: [], g: [], t: 0 };    // f: движението, g: главата
export function prastat(koy, x, y) {
  const a = prast[koy], ms = Math.round(performance.now());
  if (ms - prast.t > 2000) prast.f.length = prast.g.length = 0;      // останали от прекъсната връзка или след СТОП
  prast.t = ms;
  a.push([ms % 100000, Math.round(x * 1000), Math.round(y * 1000)]);
  if (a.length > PRAST_NAY) a.splice(a.length - 2, 1);      // първата и последната остават, маха се предпоследната
}
function sPrasta(o, koy) {               // точките излизат само ако и командата излезе
  const a = prast[koy];
  return a.length ? { ...o, [koy]: a.slice() } : o;
}

// ── движение ──
export const drive = { v: 0, w: 0, active: false, str: false };
const PREKASNATO_MS = 1000;     // толкова без пратена команда: движението не продължава само, иска ново хващане
let driveAt = 0;                // кога за последно е излязла команда (или кога е хванат)
export function driveSet(v, w, str = false) {      // str: от стрелките, само за тях е точната стъпка
  if (net.live && !net.linkOk) return;             // хванат, докато връзката я няма, не кара; при връщането се пуска (setLink)
  if (!drive.active) driveAt = Date.now();
  drive.v = v; drive.w = w; drive.active = true; drive.str = str;
}
export function driveRelease() {
  const was = drive.active;
  drive.active = false; drive.v = 0; drive.w = 0;
  if (was && send(sPrasta({ v: 0, w: 0 }, 'f'))) prast.f.length = 0;
}
let headCmd = null;
// Пуска всичко хванато (джойстиците, стрелките): човекът трябва да хване пак. Преди държаният джойстик тръгваше сам 2-3 s след връщането на
// връзката (docs/42-vrazka.md); роботът сам спира 300 ms след последната команда, тук само не бива да тръгне пак.
function pusniVsichko() {
  driveRelease();
  for (const f of stopHooks) { try { f(); } catch (e) { console.error(e); } }
  headCmd = null;
}
export function headSet(pan, tilt, plavno = 0) { headCmd = plavno ? { pan, tilt, pl: plavno } : { pan, tilt }; }      // plavno: най-много толкова °/s (старата глава го пренебрегва и отива веднага)

// ── СТОП ──
// Праща се при допира (pointerdown), не при пускането: пръст, който се плъзне, не го отменя. Три рамки през 80 ms
// (една изгубена не е СТОП, който не е станал); хванатите джойстици се пускат. После, докато телеметрията не покаже,
// че тялото не движи (stopTick/checkStop), се праща пак и пише предупреждение. Без връзка чака, колкото и да трае, и е първото, което
// тръгва при връщането ѝ.
let stopReq = null;       // {t, sent, warned, ot}: СТОП е поискан и още не е потвърден; ot: откога има връзка (0 = няма)
let stopAt = 0;
let stopTimers = [];
const stopHooks = [];
export const onStop = (fn) => stopHooks.push(fn);
export const stopPending = () => !!stopReq;
function cancelStopFrames() { for (const t of stopTimers) clearTimeout(t); stopTimers = []; }
function sendStopFrames() {
  send({ stop: 1 });
  cancelStopFrames();     // рамките на по-стар СТОП не се трупат върху новия
  stopTimers = [80, 160].map((ms) => setTimeout(() => send({ stop: 1 }), ms));
}
export function doStop() {
  drive.active = false; drive.v = 0; drive.w = 0; headCmd = null;
  for (const f of stopHooks) { try { f(); } catch (e) { console.error(e); } }
  headCmd = null;         // пуснатият от СТОП джойстик на главата не я връща: след СТОП нищо не тръгва само
  stopAt = Date.now();
  stopReq = { t: stopAt, sent: stopAt, warned: false, ot: 0 };
  if (!net.wsOk || !net.linkOk) toast('Няма връзка с главата: СТОП ще се прати, щом се свърже', true);
  sendStopFrames();
  emit('stop', null);
}
export const stopRecent = () => Date.now() - stopAt < 400;
// нов избор на режим (не покой) отменя чакащия СТОП и закъснелите му рамки (до 160 ms): иначе „Баланс“ би бил спрян от тях.
// Без връзка изборът не стига до робота, затова и СТОП не се отменя: иначе не остава нито едното, нито другото.
export function cancelPendingStop() { if (net.live && !net.linkOk) return; stopReq = null; cancelStopFrames(); }
function checkStop(b) {   // от телеметрията: тялото вече не движи, СТОП е изпълнен
  /* CALIBRATING не е покой: калибровката може да върти колело, а краят ѝ е точно MODE_IDLE на СТОП */
  if (stopReq && b.on && b.st && b.st !== 'BALANCING' && b.st !== 'STANDING_UP' && b.st !== 'CALIBRATING') stopReq = null;
}
function stopTick(now) {  // на всеки 250 ms
  if (!stopReq) return;
  if (!net.linkOk) stopReq.ot = 0;
  else if (!stopReq.ot) { stopReq.ot = now; stopReq.warned = false; }      // върна се: оттук се чака потвърждение
  const age = now - (stopReq.ot || stopReq.t);
  if (net.wsOk && now - stopReq.sent >= 600) { stopReq.sent = now; send({ stop: 1 }); }
  if (age > 1500 && !stopReq.warned) {
    stopReq.warned = true;
    const b = (net.st && net.st.b) || {};
    toast(!net.wsOk || !net.linkOk ? 'СТОП не е изпратен: няма връзка с главата. Ще се прати щом се свърже'
      : !b.on ? 'СТОП не е потвърден: тялото не отговаря'
      : 'СТОП не е потвърден: тялото още е „' + (STATE_BG[b.st] || b.st) + '“. Натисни пак', true);
  }
  if (stopReq.ot && age > 20000) { stopReq = null; toast('СТОП: без потвърждение 20 s. Провери робота', true); }      // пращан е 20 s по жива връзка
}

// ── връзката ──
let rcTimer = 0, connAt = 0, lastSt = 0, retry = 500;
let tickAt = performance.now(), bufSince = 0;

function setLink(ok) {
  if (ok === net.linkOk) return;
  net.linkOk = ok;
  pusniVsichko();                  // паднала: каквото се държи, се пуска; върнала се: пуска се и хванатото междувременно
  emit('link', ok);
}

/* Нов сокет; старият, ако още виси, се оставя (след рестарт на P4 няма FIN и затварянето му не свършва). */
function connect() {
  clearTimeout(rcTimer);
  if (net.ws) { const o = net.ws; o.onopen = o.onclose = o.onerror = o.onmessage = null; try { o.close(); } catch (e) { /* виси */ } }
  net.wsOk = false;
  connAt = Date.now();
  let w;
  const later = () => { rcTimer = setTimeout(connect, retry); retry = Math.min(Math.round(retry * 1.6), 1500); };   // нарастващ интервал; таванът е малък, за да е тук до секунда, щом роботът пак се вижда
  try { w = new WebSocket(wsBase + '/ws'); } catch (e) { net.ws = null; later(); return; }
  net.ws = w;
  w.onopen = () => {
    if (net.ws !== w) return;
    net.wsOk = true;
    lastSt = Date.now() + OPEN_GRACE_MS;   // от тук ключът и първата телеметрия имат OPEN_GRACE_MS + STALE_MS да дойдат
    if (stopReq) { stopReq.sent = Date.now(); sendStopFrames(); }      // СТОП, натиснат без връзка, тръгва пръв (СТОП минава и без ключ)
    authWs(w);                             // ключът от главата; с него тя праща телеметрия и приема команди
    emit('open', null);                    // потокът на камерата е умрял заедно със старата връзка
  };
  w.onclose = (e) => { if (net.ws !== w) return; net.wsOk = false; padna(e.code); setLink(false); later(); };
  w.onerror = () => { try { w.close(); } catch (e) { /* няма значение */ } };
  w.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    switch (m.t) {
      case 'st':
        lastSt = Date.now(); net.st = m; net.stAt = lastSt; retry = 500;
        state.camera.rz = (m.c && m.c.rz) || '';           // името на размера: „shirok“ и изрезът са еднакво големи
        setLink(true);
        checkStop(m.b || {});
        break;
      case 'hello': net.hello = m; toast('Тялото: ' + m.fw); break;
      case 'ev': toast(m.s, !m.ok); break;
      default: break;
    }
    if (m.t) emit(m.t, m);
  };
}

/* Ключът на главата (GET /api/k, виж key_handler в web.c) се взема при всяко свързване, защото се сменя с рестарта
 * на P4. С него сокетът получава телеметрия и може да командва; без него приема само СТОП. Чужда страница може да
 * отвори сокета, но не може да прочете ключа. Опитва се най-много 20 пъти през 500 ms; ако не успее, часовникът
 * (по-долу) свързва наново, след като телеметрията не дойде. */
async function authWs(w) {
  for (let i = 0; i < 20; i++) {
    if (net.ws !== w || w.readyState !== 1) return;
    try {
      const r = await fetch(url('/api/k'), { cache: 'no-store' });
      if (r.ok) {
        const k = (await r.json()).k;
        if (k && net.ws === w && w.readyState === 1) {
          send({ hi: 1, k, z: state.camera.z });   // главата праща телеметрия веднага; z: по него знае коя картина е нашата
          const vr = varna();
          if (vr) send({ vr });  // защо ни е нямало; старата глава го пренебрегва
        }
        return;
      }
    } catch (e) { /* пак */ }
    if (i === 3 && !net.linkOk) toast('Няма ключ от главата: управлението още не работи. Опитвам пак', true);
    await new Promise((res) => setTimeout(res, 500));
  }
}

/* Връзката е жива само ако телеметрията е свежа. Сокетът може да казва „отворен“, а P4 да е рестартирал (няма FIN):
 * тогава връзката е „няма“ и се свързваме наново. Ако самата страница се е забавила (late), това не е вина на връзката. */
function watchdog() {
  const nowp = performance.now(), late = nowp - tickAt > 800;
  tickAt = nowp;
  const now = Date.now();
  if (net.ws && net.ws.readyState === 0 && now - connAt > 2000) { connect(); return; }      // свързването виси (P4 се рестартира)
  if (net.wsOk && !late) {
    const age = now - lastSt;
    if (age > STALE_MS) setLink(false);
    if (age > STALE_MS + 500) { padna(0); connect(); }
    else if (bufSince && now - bufSince > 1500) connect();                                 // P4 не приема: опашката не мърда
  }
  if (net.ws && net.ws.bufferedAmount > 0) { if (!bufSince) bufSince = now; } else bufSince = 0;
  stopTick(now);
}

export function start() {
  if (net.live) return;
  net.live = true;
  connect();
  setInterval(watchdog, 250);
  setInterval(() => {              // главата спира сама след 300 ms без команда
    if (!drive.active) return;
    const t = Date.now();
    if (t - driveAt > PREKASNATO_MS) { pusniVsichko(); return; }      // страницата е стояла или опашката не мърда
    if (sendLive(sPrasta(drive.str ? { v: drive.v, w: drive.w, str: 1 } : { v: drive.v, w: drive.w }, 'f'))) { driveAt = t; prast.f.length = 0; }
  }, 50);
  setInterval(() => { if (headCmd && sendLive(sPrasta(headCmd, 'g'))) { headCmd = null; prast.g.length = 0; } }, 25);   // 40 пъти/s: сервото взима ново място 50 пъти/s; на 60 ms сечеше
  // скритата страница не бива да кара: пуска се и се спира
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && drive.active) { drive.active = false; drive.v = drive.w = 0; send({ v: 0, w: 0 }); for (const f of stopHooks) { try { f(); } catch (e) { /* няма значение */ } } }
  });
}

// Демо: телеметрия, направена от измисленото състояние (js/app/demo_st.js)
export function injectDemo(m) {
  net.st = m; net.stAt = Date.now(); net.linkOk = true;
  emit('st', m);
}
