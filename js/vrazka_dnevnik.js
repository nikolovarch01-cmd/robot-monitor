// Защо страницата е изгубила робота: казва го тя, щом се върне, защото роботът вижда само, че телефонът си е отишъл (docs/42-vrazka.md).
// Един ред от латински букви и числа, до 100 знака; главата го пази и го показва в „mrezha“. Нищо не се показва на екрана.
//   tel 58s wifi>cellular hid 0s stop 0s code 1006     връзката беше паднала 58 s; мрежата на телефона; колко е била скрита и колко е стояла страницата
//   new 12s                                            страницата е отворена наново, предишната е затворена преди 12 s
const K = 'monitor.vrazka';
const mrezha = () => { const c = navigator.connection; return (navigator.onLine ? '' : 'off:') + ((c && c.type) || '?'); };      // type го има само на телефон
let ot = 0, kod = 0, mrezhi = [], skritaOt = document.hidden ? Date.now() : 0, skrita = 0, stoya = 0, tik = Date.now(), nova = '';
try { const t = +localStorage.getItem(K); nova = t ? `new ${Math.round((Date.now() - t) / 1000)}s` : 'new'; } catch (e) { nova = 'new'; }

const zapishiMrezha = () => { if (!ot) return; const m = mrezha(); if (mrezhi[mrezhi.length - 1] !== m && mrezhi.length < 5) mrezhi.push(m); };
if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', zapishiMrezha);
addEventListener('online', zapishiMrezha); addEventListener('offline', zapishiMrezha);
addEventListener('pagehide', () => { try { localStorage.setItem(K, Date.now()); } catch (e) { /* без памет */ } });
document.addEventListener('visibilitychange', () => { const t = Date.now(); if (document.hidden) skritaOt = t; else if (skritaOt) { if (ot) skrita += t - Math.max(skritaOt, ot); skritaOt = 0; } });
setInterval(() => { const t = Date.now(); if (ot && t - tik > 3000) stoya += t - tik; tik = t; }, 1000);       // телефонът е спрял страницата

// Връзката падна (кодът от затварянето, 0 = замлъкна). Вика се при всеки неуспешен опит; важи първият.
let predi = mrezha();
export function padna(k) { if (ot) return; ot = Date.now(); kod = k || 0; skrita = stoya = 0; mrezhi = [predi]; zapishiMrezha(); }
// Пак е тук: редът за главата или '' (нищо за казване). Къса дупка под 2 s не се разказва.
export function varna() {
  const t = Date.now(); let r = nova;
  if (!nova && ot && t - ot > 2000) {
    zapishiMrezha();
    r = `tel ${Math.round((t - ot) / 1000)}s ${mrezhi.join('>')} hid ${Math.round((skrita + (skritaOt ? t - Math.max(skritaOt, ot) : 0)) / 1000)}s stop ${Math.round(stoya / 1000)}s code ${kod}`;
  }
  nova = ''; ot = 0; predi = mrezha();
  return r.slice(0, 100);
}
