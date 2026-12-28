// 記録の控え。1日1回、その日はじめて開いたときの記録をこの端末に残す（新しいほうから14日分）。
// ふだんの保存場所（localStorage）が壊れても残るように、別の場所（IndexedDB）に置く
import { minus } from './merge.js';

const DB = 'will-backup', STORE = 'days', KEEP = 14;
function open() {
  return new Promise((resolve, reject) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => q.result.createObjectStore(STORE, { keyPath: 'day' });
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });
}
async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const q = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(q?.result);
      t.onabort = t.onerror = () => reject(t.error);
    });
  } finally { db.close(); }
}
// 新しい順
export const listBackups = async () => (await run('readonly', (s) => s.getAll())).sort((a, b) => (a.day < b.day ? 1 : -1));
export const clearBackups = () => run('readwrite', (s) => s.clear());
// その日の控えがまだなければ残す。あとから上書きはしない（消えたあとの記録で控えまで消さないため）
export async function backupDay(day, data) {
  const days = (await run('readonly', (s) => s.getAllKeys())).sort();
  if (days.includes(day)) return;
  const copy = JSON.parse(JSON.stringify(data));
  await run('readwrite', (s) => {
    days.slice(0, Math.max(0, days.length + 1 - KEEP)).forEach((d) => s.delete(d));
    return s.put({ day, at: Date.now(), data: copy });
  });
}

// before にあって now にないセット：[{ date, set }]
export function lostSets(before, now) {
  return Object.entries(before || {}).flatMap(([date, sets]) => minus(sets, now?.[date]).map((set) => ({ date, set })));
}
