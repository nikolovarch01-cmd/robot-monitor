// Потокът от камерата (порт 81), прочетен кадър по кадър. Нужен е на стабилизатора: <img> показва картината, но не казва кога е
// снимана. Всеки кадър е парче от multipart с Content-Length и X-Kadar-Us (средата на снимането, µs по часовника на главата; web.c).

// Може ли браузърът този път. Ако не, картината е обикновеният <img>.
export const mozhe = () => typeof createImageBitmap === 'function' && typeof ReadableStream === 'function' && typeof AbortController === 'function';

const NOV = new TextDecoder('latin1');

// Чете до край на връзката или до signal. kadar(bmp, chas): готовата картина и часът в секунди, 0 = главата не го дава. Който я получи, я затваря.
// Идват ли по-бързо, отколкото се разкодират, се показва най-новата: закъснението не се трупа.
export async function chetiPotok(adres, signal, kadar) {
  const r = await fetch(adres, { signal, cache: 'no-store' });
  if (!r.ok || !r.body) throw new Error('потокът: ' + r.status);
  const ch = r.body.getReader();
  let b = new Uint8Array(1 << 18), n = 0;      // непрочетеното: b[0..n)
  let red = null, varvi = false, greshka = null, schupeni = 0;
  async function pokazhi() {
    varvi = true;
    try {
      while (red) {
        const [jpg, chas] = red;
        red = null;
        let bmp;
        try { bmp = await createImageBitmap(jpg); schupeni = 0; } catch (e) {      // счупен кадър: следващият; пет подред: браузърът не може
          if (++schupeni >= 5) throw new Error('кадрите не се разкодират');
          continue;
        }
        kadar(bmp, chas);
      }
    } catch (e) { greshka = e; }
    varvi = false;
  }
  try {
    for (;;) {
      const { done, value } = await ch.read();
      if (greshka) throw greshka;
      if (done) return;
      if (n + value.length > b.length) {
        const g = new Uint8Array(Math.max(b.length * 2, n + value.length));
        g.set(b.subarray(0, n)); b = g;
      }
      b.set(value, n); n += value.length;
      for (;;) {
        const kr = kray(b, n);
        if (kr < 0) { if (n > (1 << 22)) throw new Error('потокът: няма граница'); break; }
        const zagl = NOV.decode(b.subarray(0, kr)), dyl = /content-length:\s*(\d+)/i.exec(zagl), us = /x-kadar-us:\s*(\d+)/i.exec(zagl);
        if (!dyl) throw new Error('потокът: кадър без дължина');
        const ot = kr + 4, d = ot + +dyl[1];
        if (n < d) break;
        red = [new Blob([b.slice(ot, d)], { type: 'image/jpeg' }), us ? +us[1] / 1e6 : 0];
        b.copyWithin(0, d, n); n -= d;
        if (!varvi) pokazhi();
      }
    }
  } finally { ch.cancel().catch(() => {}); }
}

// Къде свършва заглавието (\r\n\r\n). Пред него е границата; кадърът се прескача по дължината, затова се търси само в началото.
function kray(b, n) {
  for (let i = 0, k = Math.min(n - 3, 1024); i < k; i++) if (b[i] === 13 && b[i + 1] === 10 && b[i + 2] === 13 && b[i + 3] === 10) return i;
  return -1;
}
