// iPhone アプリ版だけの機能（通知・振動・ファイルの保存）。ブラウザで開いたときは何もしない
// 中身は app/ios/App/App/WillAlarm.swift
export const isNative = !!window.Capacitor?.isNativePlatform?.();
export const native = (method, options = {}) => window.Capacitor.nativePromise('WillAlarm', method, options);
document.documentElement.classList.toggle('native', isNative);

// iPhone のブラウザには振動の機能がないので、アプリ版ではアプリの振動を使う
if (isNative && !navigator.vibrate) {
  navigator.vibrate = (p) => { native('haptic', { strong: Array.isArray(p) }).catch(() => {}); return true; };
}

// ファイルを保存する。アプリの中ではダウンロードができないので、共有の画面（「ファイルに保存」など）を出す
export async function saveFile(blob, name) {
  if (isNative) {
    try { await navigator.share({ files: [new File([blob], name, { type: blob.type })] }); } catch (e) { if (e.name !== 'AbortError') throw e; }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// 選んだ音を、通知でも鳴らせる形（モノラルの WAV・29秒まで）にして渡す
export async function saveNativeSound(buffer) {
  if (!isNative) return;
  if (!buffer) { await native('saveSound'); return; }
  const rate = 22050, n = Math.floor(Math.min(29, buffer.duration) * rate);
  const ctx = new OfflineAudioContext(1, n, rate), src = ctx.createBufferSource();
  src.buffer = buffer; src.connect(ctx.destination); src.start();
  const bytes = wav((await ctx.startRendering()).getChannelData(0), rate);
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  await native('saveSound', { data: btoa(s) });
}
export function wav(samples, rate) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Uint8Array(v.buffer);
}
