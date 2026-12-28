// 2つの端末の記録を、セット単位で合わせる（片方で全部を上書きすると、もう片方で記録したセットが消えるため）
const keyOf = (s) => JSON.stringify(Object.keys(s).sort().map((k) => [k, s[k]]));
// a にあって b にないセット（同じ内容のセットは数で比べる）
export function minus(a, b) {
  const have = new Map();
  (b || []).forEach((s) => have.set(keyOf(s), (have.get(keyOf(s)) || 0) + 1));
  return (a || []).filter((s) => { const k = keyOf(s), n = have.get(k) || 0; if (n) have.set(k, n - 1); return !n; });
}
// base：前に同期したときの記録 / local：この端末 / remote：クラウド
// クラウドの記録に、この端末で足したセットを足し、この端末で消したセットを除く。
// base がないとき（null）は、どちらかにあるセットをすべて残す
export function mergeWorkouts(base, local, remote) {
  const out = {};
  for (const d of new Set([...Object.keys(remote || {}), ...Object.keys(local || {})])) {
    const l = local?.[d] || [], r = remote?.[d] || [];
    const added = base ? minus(l, base[d]) : minus(l, r);
    const removed = base ? minus(base[d], l) : [];
    const sets = [...minus(r, removed), ...added];
    if (sets.length) out[d] = sets;
  }
  return out;
}
