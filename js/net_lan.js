// Връзката у дома: страницата е пусната от робота (http://robot.local/m), затова говори направо с него:
// WebSocket /mon (двоичните рамки и командите) и картината на порт 81.
import { state } from './state.js';
import { decode, bodyParams } from './proto.js';

const base = `${location.protocol}//${location.host}`;
let ws = null;
let pingTimer = 0;
let retry = 500;
let posl = 0;                    // кога е дошло нещо или е почнал опитът
const TIHO_MS = 2000;            // главата праща 50 пъти/s; толкова мълчание = връзката е мъртва, макар браузърът да я мисли за отворена
const RETRY_MAX = 1500;          // стане ли роботът пак достижим, страницата е там до секунда-две (docs/42-vrazka.md)

export function send(obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

async function loadParams() {
  try {
    const r = await fetch(`${base}/api/params`, { cache: 'no-store' });
    const j = await r.json();
    for (const p of (j.p || [])) {          // {"p":[{"n":"enc_cpr","v":2800,...}]}; празно, докато тялото не ги прати
      if (p && p.n in bodyParams && typeof p.v === 'number' && p.v > 0) bodyParams[p.n] = p.v;
    }
  } catch (e) { /* остават стойностите по подразбиране */ }
}

async function connect() {
  state.link.mode = 'lan';
  let key = '';
  try {
    const r = await fetch(`${base}/api/k`, { cache: 'no-store', signal: AbortSignal.timeout(TIHO_MS) });
    key = (await r.json()).k;
  } catch (e) {
    state.link.connected = false;
    setTimeout(connect, retry = Math.min(retry * 2, RETRY_MAX));
    return;
  }
  const w = ws = new WebSocket(`${base.replace(/^http/, 'ws')}/mon`);
  posl = performance.now();
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    if (ws !== w) return;
    retry = 500; posl = performance.now();
    ws.send(JSON.stringify({ hi: 1, k: key }));
    state.link.connected = true;
    clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ ping: performance.now() }), 1000);
  };
  ws.onmessage = (ev) => {
    posl = performance.now();
    if (typeof ev.data !== 'string') { decode(ev.data); return; }
    try {
      const j = JSON.parse(ev.data);
      if (j.t === 'pong') state.link.rtt_ms = performance.now() - j.ping;
    } catch (e) { /* друго съобщение */ }
  };
  ws.onclose = () => { if (ws === w) padna(); };
}

function padna() {
  ws = null;
  state.link.connected = false;
  clearInterval(pingTimer);
  setTimeout(connect, retry = Math.min(retry * 2, RETRY_MAX));
}

// Телефон, който губи пътя до робота (друга мрежа, друга стая), не получава вест, че връзката е умряла: onclose не идва с минути.
// Скритата страница се бави сама, там не се съди.
let tik = 0;
function pazach() {
  const t = performance.now(), kasno = t - tik > 1500;
  tik = t;
  if (!ws || kasno || document.hidden || t - posl < TIHO_MS) return;
  const s = ws;
  s.onopen = s.onmessage = s.onclose = null;
  try { s.close(); } catch (e) { /* виси */ }
  padna();
}

export function startLan() {
  state.camera.url = `http://${location.hostname}:81/kamera`;
  loadParams();
  connect();
  setInterval(pazach, 500);
}
