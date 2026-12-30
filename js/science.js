// 研究に基づく目安と、記録から自動で計算する分析ロジック。
// 画面には依存しない純粋な関数だけを置く。

import { PAIN_MUSCLES, painLoad } from './pain.js';

export const MUSCLES = {
  chest: '胸', back: '背中', shoulders: '肩', biceps: '上腕二頭筋', triceps: '上腕三頭筋',
  quads: '太もも前', hamstrings: '太もも裏', glutes: 'お尻', calves: 'ふくらはぎ', abs: '腹筋',
};
// 弱点判定の対象にする大きな部位（腕・ふくらはぎ・腹筋は補助扱い）
export const MAJOR_MUSCLES = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes'];

export const EQUIPMENT = { gym: 'ジム', dumbbell: '自宅（ダンベルあり）', bodyweight: '自重のみ' };

// muscles: 主に使う部位 = 1、補助的に使う部位 = 0.5（fractional sets の数え方）
// equip: その種目ができる環境 / type: 器具の種類 / level: 1 = 初心者向け（フォームが簡単）、2 = フリーウェイトの基本種目
// どこのジムにもある基礎的な種目だけに絞っている
export const DEFAULT_EXERCISES = [
  { name: 'チェストプレス', muscles: { chest: 1, triceps: 0.5, shoulders: 0.5 }, equip: ['gym'], type: 'machine', level: 1 },
  { name: '腕立て伏せ', muscles: { chest: 1, triceps: 0.5, shoulders: 0.5 }, equip: ['gym', 'dumbbell', 'bodyweight'], type: 'bodyweight', level: 1 },
  { name: 'ダンベルプレス', muscles: { chest: 1, triceps: 0.5, shoulders: 0.5 }, equip: ['gym', 'dumbbell'], type: 'dumbbell', level: 2 },
  { name: 'ベンチプレス', muscles: { chest: 1, triceps: 0.5, shoulders: 0.5 }, equip: ['gym'], type: 'barbell', level: 2 },
  { name: 'ラットプルダウン', muscles: { back: 1, biceps: 0.5 }, equip: ['gym'], type: 'machine', level: 1 },
  { name: 'シーテッドロウ', muscles: { back: 1, biceps: 0.5 }, equip: ['gym'], type: 'machine', level: 1 },
  { name: 'ダンベルロウ', muscles: { back: 1, biceps: 0.5 }, equip: ['gym', 'dumbbell'], type: 'dumbbell', level: 2, sides: true },
  { name: 'ショルダープレス（マシン）', muscles: { shoulders: 1, triceps: 0.5 }, equip: ['gym'], type: 'machine', level: 1 },
  { name: 'ダンベルショルダープレス', muscles: { shoulders: 1, triceps: 0.5 }, equip: ['gym', 'dumbbell'], type: 'dumbbell', level: 2 },
  { name: 'サイドレイズ', muscles: { shoulders: 1 }, equip: ['gym', 'dumbbell'], type: 'dumbbell', level: 1 },
  { name: 'レッグプレス', muscles: { quads: 1, glutes: 0.5 }, equip: ['gym'], type: 'machine', level: 1 },
  { name: 'スクワット', muscles: { quads: 1, glutes: 0.5 }, equip: ['gym', 'dumbbell', 'bodyweight'], type: 'barbell', level: 2 },
  { name: 'レッグエクステンション', muscles: { quads: 1 }, equip: ['gym'], type: 'machine', level: 1 },
  { name: 'レッグカール', muscles: { hamstrings: 1 }, equip: ['gym'], type: 'machine', level: 1 },
  { name: 'ルーマニアンデッドリフト', muscles: { hamstrings: 1, glutes: 0.5 }, equip: ['gym', 'dumbbell'], type: 'barbell', level: 2 },
  { name: 'アームカール', muscles: { biceps: 1 }, equip: ['gym', 'dumbbell'], type: 'dumbbell', level: 1 },
  { name: 'トライセプスプッシュダウン', muscles: { triceps: 1 }, equip: ['gym'], type: 'cable', level: 1 },
  { name: 'クランチ', muscles: { abs: 1 }, equip: ['gym', 'dumbbell', 'bodyweight'], type: 'bodyweight', level: 1 },
];

// 以前の版の標準種目。リストからは外したが、過去の記録の部位集計に使う
export const LEGACY_EXERCISES = [
  { name: 'インクラインダンベルプレス', muscles: { chest: 1, shoulders: 0.5, triceps: 0.5 }, equip: ['gym', 'dumbbell'] },
  { name: 'ダンベルフライ', muscles: { chest: 1 }, equip: ['gym', 'dumbbell'] },
  { name: '懸垂', muscles: { back: 1, biceps: 0.5 }, equip: ['gym', 'bodyweight'] },
  { name: 'ベントオーバーロウ', muscles: { back: 1, biceps: 0.5 }, equip: ['gym', 'dumbbell'] },
  { name: 'ショルダープレス', muscles: { shoulders: 1, triceps: 0.5 }, equip: ['gym', 'dumbbell'] },
  { name: 'ブルガリアンスクワット', muscles: { quads: 1, glutes: 1 }, equip: ['gym', 'dumbbell', 'bodyweight'] },
  { name: 'デッドリフト', muscles: { glutes: 1, hamstrings: 0.5, back: 0.5 }, equip: ['gym'] },
  { name: 'ヒップスラスト', muscles: { glutes: 1, hamstrings: 0.5 }, equip: ['gym', 'dumbbell', 'bodyweight'] },
  { name: 'カーフレイズ', muscles: { calves: 1 }, equip: ['gym', 'dumbbell', 'bodyweight'] },
];

// 目的ごとの目安。sets は 1部位あたりの週のセット数。
export const GOALS = {
  hypertrophy: { label: '筋肉を大きくしたい', short: '筋肥大', sets: [10, 20], reps: [6, 15], rir: [0, 2], rest: 120 },
  strength: { label: '重いものを挙げたい', short: '筋力', sets: [4, 10], reps: [1, 6], rir: [1, 3], rest: 180 },
  fatloss: { label: '体脂肪を落としたい', short: '減量', sets: [6, 12], reps: [6, 12], rir: [1, 3], rest: 90 },
  health: { label: '健康維持・習慣づくり', short: '健康', sets: [4, 8], reps: [8, 15], rir: [2, 4], rest: 90 },
};

export const EXPERIENCE = { beginner: '初心者（1年未満）', intermediate: '中級者（1〜3年）', advanced: '上級者（3年以上）' };

// 週の体重変化（%）の目安
const WEIGHT_RATE = {
  fatloss: { lo: -1.0, hi: -0.5 },
  hypertrophy: { lo: 0, hi: 0.5 },
  strength: { lo: -0.25, hi: 0.5 },
  health: { lo: -0.5, hi: 0.5 },
};

// たんぱく質（g / 体重kg / 日）
const PROTEIN = { fatloss: [1.8, 2.2], hypertrophy: [1.6, 2.2], strength: [1.6, 2.2], health: [1.2, 1.6] };

// ---------- 根拠 ----------
export const REFS = {
  volume: {
    title: '練習量（週のセット数）',
    text: '1部位あたりの週のセット数が多いほど筋肥大は大きくなるが、増やすほど伸びは小さくなる。筋力は少ないセット数で頭打ちになりやすい。補助的に使った部位は 0.5 セットとして数える（fractional sets）。',
    cites: ['Pelland ら「The resistance training dose-response」メタ回帰（SportRxiv, 67研究）', 'Schoenfeld ら 2017, J Sports Sci（週のセット数と筋肥大）'],
  },
  rir: {
    title: '追い込み度（余力）',
    text: '限界に近いセットほど筋肥大の効果は大きい。筋力は限界までの近さとの関係が弱く、扱う重さ（%1RM）の影響が大きい。',
    cites: ['Robinson ら 2024, Sports Medicine（限界までの近さと筋肥大・筋力）'],
  },
  reps: {
    title: '重さと回数',
    text: '筋肥大は、軽めの重さでも限界近くまで行えば重い重量と同程度に起こる。筋力の向上には重い重量が有利。',
    cites: ['Schoenfeld ら 2017, J Strength Cond Res（低負荷と高負荷のメタ分析）', 'Lopez ら 2021, Med Sci Sports Exerc'],
  },
  frequency: {
    title: '頻度',
    text: '週の総セット数が同じなら、頻度そのものの筋肥大への影響は小さい。週2回以上に分けると、質を保ったまま量をこなしやすい。',
    cites: ['Schoenfeld ら 2019, J Sports Sci（頻度と筋肥大）', 'Pelland ら（頻度のメタ回帰）'],
  },
  machines: {
    title: 'マシンとフリーウェイト',
    text: 'マシンとフリーウェイトで、筋肥大の効果に大きな差は見られない。筋力は、練習した方法で測ると伸びやすい。マシンは動きが決まっていてフォームを覚えやすいので、初心者はマシン中心で始め、慣れてきたらフリーウェイトの基本種目を加えるのが無理のない進め方。',
    cites: ['Haugen ら 2023, BMC Sports Sci Med Rehabil（フリーウェイトとマシンのメタ分析、13研究）', 'Heidel ら 2021（フリーウェイトとマシンのメタ分析）'],
  },
  split: {
    title: 'メニューの分け方',
    text: '週の総セット数が同じなら、全身・上下・部位別のどの分け方でも筋肥大の効果は大きく変わらない。続けやすい日数に合わせて選べばよい。',
    cites: ['Schoenfeld ら 2019, J Sports Sci（頻度と筋肥大）', 'Ramos-Campo ら 2024, J Strength Cond Res（全身と分割法の比較）'],
  },
  autoreg: {
    title: 'セット中の調整（オートレギュレーション）',
    text: '前のセットの「回数＋余力」から、次のセットでできる回数を見積もる。同じ重さだと、限界近くまでやったあとは次のセットで1回ほど減るのがふつう（休憩2〜3分でも起こる）。見積もりが目標の回数より少なければ重さを最大10%まで下げ、余力が目安より2回以上多ければ1段階上げる。余力の自己申告は平均で約1回ずれるので、1回の差では変えない。重さと回数の換算は Epley 式（1回 ≒ 推定1RMの約3%）。',
    cites: ['Helms ら 2016, Strength Cond J（余力にもとづく RPE スケール）', 'Helms ら 2018, Front Physiol（RPE での重さ・セット数の調整、次のセットを0〜10%下げる）', 'Halperin ら 2022, Sports Med（余力の見積もりの正確さ、平均約1回のずれ）', 'Mann ら 2010, J Strength Cond Res（APRE：前のセットの回数で次の重さを決める）', 'Senna ら 2016 / Willardson 2006（同じ重さでのセットごとの回数の低下）', 'Refalo ら 2024, J Sports Sci（限界まで vs 余力1〜2回で筋肥大は同程度）'],
  },
  progression: {
    title: '漸進性過負荷',
    text: '目標回数の上限に届いたら重量を少し上げ、回数を下限に戻す（ダブルプログレッション）。重さか回数を少しずつ増やすことが、筋力・筋肥大を伸ばし続ける基本。',
    cites: ['ACSM Position Stand 2009（レジスタンストレーニングの漸進モデル）'],
  },
  weightRate: {
    title: '減量・増量のペース',
    text: '減量は体重の週 0.5〜1% 程度のゆっくりしたペースの方が筋肉を残しやすい。急激なカロリー不足は除脂肪量の維持に不利。増量も速すぎると脂肪が増えやすい。',
    cites: ['Garthe ら 2011, IJSNEM（減量ペースと除脂肪量）', 'Murphy & Koehler 2022, Scand J Med Sci Sports（エネルギー不足と筋トレ効果）'],
  },
  protein: {
    title: 'たんぱく質',
    text: '筋トレをしている人では、体重1kgあたり 1.6g 前後で筋量の増加効果がほぼ頭打ちになる。減量中は筋肉を守るため、やや多め（〜2.2g）が勧められる。',
    cites: ['Morton ら 2018, Br J Sports Med（たんぱく質摂取のメタ分析）', 'Helms ら 2014, IJSNEM（減量中のたんぱく質）'],
  },
  sex: {
    title: '性別による違い',
    text: '筋肥大の割合と下半身の筋力の伸びは男女で大きな差がない。女性は疲れにくく、セット間の回復が速い傾向がある。生理周期に合わせてトレーニングを変える根拠は、現時点では弱い。',
    cites: ['Roberts ら 2020, J Strength Cond Res（男女差のメタ分析）', 'Colenso-Semple ら 2023, Front Sports Act Living（生理周期のアンブレラレビュー）'],
  },
};

// ---------- 日付 ----------
export function isoDate(d) {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 10);
}
export const today = () => isoDate(new Date());
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}
export function daysBetween(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

// ---------- 基本の計算 ----------
export const e1rm = (w, r) => (r <= 1 ? w : w * (1 + r / 30)); // Epley 式
export const round1 = (n) => Math.round(n * 10) / 10;

// 目的・経験・性別から、その人向けの目安を作る
export function targetsFor(profile) {
  const g = GOALS[profile.goal] || GOALS.hypertrophy;
  let [lo, hi] = g.sets;
  // 初心者は少ない量でも十分伸びるので、範囲の下半分を目安にする
  if (profile.experience === 'beginner') hi = Math.round((lo + hi) / 2);
  // 女性は疲れにくく回復が速い傾向があるので、休憩を少し短めにする
  let rest = g.rest;
  if (profile.sex === 'female') rest = Math.max(60, Math.round((rest * 0.8) / 15) * 15);
  return { ...g, sets: [lo, hi], rest };
}

// 部位ごとの目安（伸ばしたい部位は上限寄り、避けたい部位は対象外）
export function muscleTarget(profile, muscle) {
  const t = targetsFor(profile);
  if ((profile.avoid || []).includes(muscle)) return null;
  const minor = !MAJOR_MUSCLES.includes(muscle);
  let [lo, hi] = t.sets;
  if ((profile.focus || []).includes(muscle)) lo = Math.round((lo + hi) / 2);
  else if (minor) { lo = Math.round(lo / 2); hi = Math.round(hi / 2); } // 腕などは大きな種目で間接的に鍛えられる
  return { lo, hi, minor: minor && !(profile.focus || []).includes(muscle) };
}

// 利用者の種目リストに、標準の種目を補ったもの（リストから外した種目の過去の記録も集計できるように）
function allExercises(state) {
  const names = new Set(state.exercises.map((e) => e.name));
  return [...state.exercises, ...[...DEFAULT_EXERCISES, ...LEGACY_EXERCISES].filter((e) => !names.has(e.name))];
}

function exerciseMap(state) {
  return new Map(allExercises(state).map((e) => [e.name, e]));
}

// 期間内のセットを列挙する
// アップ（warmup）とドロップ（drop）は、集計・分析・提案には含めない（ドロップは最後のセットの続きなので、1セットと数えない）
export const workSets = (sets) => (sets || []).filter((s) => !s.warmup && !s.drop);

export function setsInRange(workouts, from, to) {
  const out = [];
  for (const [date, sets] of Object.entries(workouts)) {
    if (date >= from && date <= to) for (const s of workSets(sets)) out.push({ ...s, date });
  }
  return out;
}

// 部位ごとの週のセット数と頻度（直近7日）
export function weeklyMuscleVolume(state, endDate = today()) {
  const from = addDays(endDate, -6);
  const map = exerciseMap(state);
  const volume = Object.fromEntries(Object.keys(MUSCLES).map((m) => [m, 0]));
  const days = Object.fromEntries(Object.keys(MUSCLES).map((m) => [m, new Set()]));
  for (const s of setsInRange(state.workouts, from, endDate)) {
    const ex = map.get(s.exercise);
    if (!ex) continue;
    for (const [m, f] of Object.entries(ex.muscles)) {
      volume[m] += f;
      if (f >= 1) days[m].add(s.date);
    }
  }
  return Object.keys(MUSCLES).map((m) => ({
    muscle: m, sets: round1(volume[m]), frequency: days[m].size, target: muscleTarget(state.profile, m),
  }));
}

// 弱点（目安より少ない部位）と、やりすぎの部位
export function weakPoints(state, endDate = today()) {
  const rows = weeklyMuscleVolume(state, endDate);
  const weak = rows.filter((r) => r.target && r.sets < r.target.lo && !r.target.minor)
    .sort((a, b) => (a.sets / a.target.lo) - (b.sets / b.target.lo));
  const over = rows.filter((r) => r.target && r.sets > r.target.hi * 1.3);
  const lowFreq = rows.filter((r) => r.target && !r.target.minor && r.sets >= r.target.lo && r.frequency === 1);
  return { rows, weak, over, lowFreq };
}

// ---- 痛みがあるとき ----
// state.pain    { 種目: { part, since } } … 痛くて休んでいる種目
// state.painTry { 種目: { part, since } } … 痛みが出ないか、軽い重さで試している種目
// state.painOk  { 種目: [part] }          … 試して痛みが出なかった種目
// その場所を休んで何日目か（押した日が1日目）
export const restDays = (state, part, date = today()) => {
  const from = Object.values(state.pain || {}).filter((p) => p.part === part && p.since).map((p) => p.since).sort()[0];
  return from ? Math.max(1, daysBetween(from, date) + 1) : 0;
};
export const soreParts = (state) => [...new Set(Object.values(state.pain || {}).map((p) => p.part))];
const loadOf = (state, part, name) => ((state.painOk?.[name] || []).includes(part) ? 0 : painLoad(part, name, exerciseMap(state).get(name)?.muscles));
// 今の痛みに響くかもしれない種目か（この間は、重さも回数も増やさない）
export function sore(state, name) {
  if (state.pain?.[name] || state.painTry?.[name]) return true;
  const ex = exerciseMap(state).get(name);
  return soreParts(state).some((part) => painLoad(part, name, ex?.muscles) >= 1);
}
// 痛い場所のせいで、いまは量を増やさないほうがいい部位か
export const soreMuscle = (state, muscle) => soreParts(state).some((part) => PAIN_MUSCLES[part].includes(muscle));

// 痛い種目の代わりに試す候補：同じ筋肉を使い、痛い場所の負担が元より軽いものだけ。前に試して痛まなかったものが先
export function painSubstitutes(state, name, part, exclude = new Set(), n = 2) {
  const from = exerciseMap(state).get(name);
  const worked = Object.keys(from?.muscles || {});
  if (!worked.length) return [];
  const equip = state.profile.equipment || 'gym';
  const limit = Math.min(2, painLoad(part, name, from.muscles) - 1);
  const recorded = new Set(Object.values(state.workouts).flatMap(workSets).map((s) => s.exercise));
  return state.exercises
    .filter((e) => e.name !== name && !exclude.has(e.name) && !state.pain?.[e.name] && worked.includes(primaryMuscle(e))
      && loadOf(state, part, e.name) <= limit && (e.custom || !e.equip || e.equip.includes(equip)))
    .map((e) => ({ e, score: ((state.painOk?.[e.name] || []).includes(part) ? 10 : 0) - loadOf(state, part, e.name) * 2
      + (primaryMuscle(e) === primaryMuscle(from) ? 3 : 0) + (recorded.has(e.name) ? 1 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, n).map((x) => x.e);
}

// 痛みがあるときの目標：前回より重くも多くもしない。試している種目は、ふだんの6割の重さから
function easePlan(state, name, plan) {
  if (!plan || !sore(state, name)) return plan;
  const last = plan.last || [];
  if (!last.length) return { ...plan, eased: true };
  const W = Math.max(...last.map((x) => x.weight));
  const light = !!(state.painTry?.[name] || state.pain?.[name]);
  const step = plan.step || 1;
  const w = light && W > 0 ? Math.max(step, round1(Math.floor((W * 0.6) / step) * step)) : W;
  const sets = plan.sets.map((x, i) => {
    const prev = last[i] || last.at(-1);
    return { weight: Math.min(x.weight, w, light ? w : prev.weight), reps: Math.min(x.reps, prev.reps) };
  });
  return { ...plan, sets, eased: true, reason: light ? '痛みが出ないか、軽い重さで試します。少しでも痛ければやめましょう。' : '痛い場所に響くかもしれないので、前回より増やしません。' };
}

// 弱い部位を鍛えられる種目を、器具の条件に合わせて提案する（痛い場所に響きやすい種目は出さない）
export function suggestExercises(state, muscle, n = 3, recentLast = false) {
  const equip = state.profile.equipment || 'gym';
  const parts = soreParts(state);
  const from = addDays(today(), -14);
  const seen = new Map();
  Object.entries(state.workouts).forEach(([d, sets]) => workSets(sets).forEach((x) => { if (!(seen.get(x.exercise) >= d)) seen.set(x.exercise, d); }));
  // 記録がある種目を先に（重さが分かる）。種目を変えたいときは、最近やっていないものを先に
  const rank = (e) => (recentLast ? (seen.get(e.name) >= from ? 2 : 0) : (seen.has(e.name) ? 0 : 1));
  return state.exercises
    .filter((e) => (e.muscles[muscle] || 0) >= 1 && (e.custom || !e.equip || e.equip.includes(equip)) && !state.pain?.[e.name]
      && parts.every((p) => loadOf(state, p, e.name) <= 1))
    .map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
    .slice(0, n).map((x) => x.e.name);
}

// 器具が空いていないときなどの代わりの種目。主に鍛える部位が同じものから、
// 鍛える部位の重なりが大きい・記録がある（今日の重さがわかる）・器具の種類が違う（空いている見込みがある）順に選ぶ
export function substitutes(state, name, exclude = new Set(), n = 3) {
  const from = exerciseMap(state).get(name);
  const muscle = from && primaryMuscle(from);
  if (!muscle) return [];
  const equip = state.profile.equipment || 'gym';
  const recorded = new Set(Object.values(state.workouts).flatMap(workSets).map((s) => s.exercise));
  const keys = Object.keys(MUSCLES);
  const score = (e) => {
    const diff = keys.reduce((sum, m) => sum + Math.abs((e.muscles?.[m] || 0) - (from.muscles?.[m] || 0)), 0);
    return -diff * 2 + (recorded.has(e.name) || state.baseline?.[e.name] ? 1.5 : 0) + (e.type && e.type !== from.type ? 0.5 : 0);
  };
  return state.exercises
    .filter((e) => e.name !== name && !exclude.has(e.name) && !state.pain?.[e.name] && soreParts(state).every((p) => loadOf(state, p, e.name) <= 2) && primaryMuscle(e) === muscle && (e.custom || !e.equip || e.equip.includes(equip)))
    .sort((a, b) => score(b) - score(a)).slice(0, n);
}

// 種目を入れ替えたときの回数。別の日のメニューにその種目があればその回数、
// 多関節から単関節に変えたとき（ベンチ5〜8回 → サイドレイズなど）は目的の目安（null）、それ以外は元の種目の回数
export function swapReps(state, from, to, reps) {
  const other = customDays(state).flatMap((d) => d.items).find((it) => it.exercise === to);
  if (other) return other.reps || null;
  const map = exerciseMap(state);
  const joints = (n) => Object.keys(map.get(n)?.muscles || {}).length;
  return joints(from) > 1 && joints(to) <= 1 ? null : reps || null;
}

// 種目ごとの日別ベスト（推定1RM）
export function exerciseHistory(workouts, name) {
  return Object.keys(workouts).sort().flatMap((d) => {
    const sets = workSets(workouts[d]).filter((s) => s.exercise === name);
    if (!sets.length) return [];
    return [{
      date: d,
      max: Math.max(...sets.map((s) => s.weight)),
      e1rm: round1(Math.max(...sets.map((s) => e1rm(s.weight, s.reps)))),
      volume: sets.reduce((sum, s) => sum + s.weight * s.reps, 0),
      sets,
    }];
  });
}

// 軽めの日（感覚をつかむ日など）を外した記録。実力が落ちたと受け取って、次の目標を下げないように
//  - 軽めの日：ベストがふだんの8割に届かない、または半分より多いセットがふだんの6割以下の重さ
//  - 2回続けて軽いとき、3週間以上空いたときは、それが今の重さと考えて外さない
//  - 痛みがある種目、痛みのあとに戻している種目は外さない（急に重くしないため）
export function normalDays(state, name, h) {
  if (sore(state, name) || state.painOk?.[name]) return h;
  const out = [];
  let skipped = false;
  for (const x of h) {
    const prev = out.at(-1);
    const light = prev && prev.max > 0 && daysBetween(prev.date, x.date) <= 21
      && (x.e1rm < prev.e1rm * 0.8 || x.sets.filter((k) => k.weight <= prev.max * 0.6).length > x.sets.length / 2);
    if (light && !skipped) { skipped = true; continue; }
    skipped = false;
    out.push(x);
  }
  return out;
}

// 伸び悩み：直近3週間のベストが、それより前のベストを超えていない
export function stagnation(state, endDate = today()) {
  const cutoff = addDays(endDate, -20);
  const out = [];
  const names = new Set(Object.values(state.workouts).flat().map((s) => s.exercise));
  for (const name of names) {
    if (sore(state, name)) continue; // 痛みで抑えているのは、伸び悩みではない
    const h = normalDays(state, name, exerciseHistory(state.workouts, name));
    const recent = h.filter((x) => x.date >= cutoff);
    const before = h.filter((x) => x.date < cutoff);
    if (recent.length < 2 || before.length < 2) continue;
    const bestBefore = Math.max(...before.map((x) => x.e1rm));
    const bestRecent = Math.max(...recent.map((x) => x.e1rm));
    if (bestRecent <= bestBefore) out.push({ name, bestBefore, bestRecent });
  }
  return out;
}

// 余力（RIR）と回数が目的に合っているか（直近14日）
export function intensityCheck(state, endDate = today()) {
  const t = targetsFor(state.profile);
  const sets = setsInRange(state.workouts, addDays(endDate, -13), endDate);
  const withRir = sets.filter((s) => Number.isFinite(s.rir));
  const avgRir = withRir.length ? round1(withRir.reduce((a, s) => a + s.rir, 0) / withRir.length) : null;
  const inRange = sets.length ? Math.round((sets.filter((s) => s.reps >= t.reps[0] && s.reps <= t.reps[1]).length / sets.length) * 100) : null;
  return { total: sets.length, rirCount: withRir.length, avgRir, inRange, targets: t };
}

// 次回の提案（ダブルプログレッション）
export function nextSuggestion(state, name, beforeDate = addDays(today(), 1)) {
  const t = targetsFor(state.profile);
  const h = exerciseHistory(state.workouts, name).filter((x) => x.date < beforeDate);
  const last = h.at(-1);
  if (!last) return null;
  const top = last.sets.reduce((a, s) => (s.weight > a.weight || (s.weight === a.weight && s.reps > a.reps) ? s : a));
  const [lo, hi] = t.reps;
  const ex = exerciseMap(state).get(name);
  const small = ex && Object.keys(ex.muscles).every((m) => !MAJOR_MUSCLES.includes(m));
  const step = top.weight === 0 ? 0 : (small || top.weight < 20 ? 1 : 2.5);
  const tooEasy = Number.isFinite(top.rir) && top.rir > t.rir[1];
  const tooHard = Number.isFinite(top.rir) && top.rir < t.rir[0];

  let weight = top.weight, reps, reason;
  if (top.reps >= hi || (tooEasy && top.reps >= lo)) {
    if (step) { weight = round1(top.weight + step); reps = lo; reason = '目標回数の上限に届いた（または余力が多い）ので、重量を上げて回数を戻しましょう'; }
    else { reps = top.reps + 1; reason = '自重種目なので、回数を1回増やしましょう'; }
  } else if (top.reps < lo) {
    reps = lo;
    reason = '目標回数に届かなかったので、同じ重量で回数を目指しましょう';
  } else if (tooHard) {
    reps = top.reps;
    reason = '余力が目安より少ないので、同じ重量・回数でフォームを固めましょう';
  } else {
    reps = top.reps + 1;
    reason = '同じ重量で回数を1回増やしましょう';
  }
  return { last: top, lastDate: last.date, weight, reps, reason };
}

// 体重の週あたりの変化率（直近7日平均 vs その前の7日平均）
export function weightTrend(bodyweights, endDate = today()) {
  const avg = (from, to) => {
    const v = Object.entries(bodyweights).filter(([d]) => d >= from && d <= to).map(([, w]) => w);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const cur = avg(addDays(endDate, -6), endDate);
  const prev = avg(addDays(endDate, -13), addDays(endDate, -7));
  if (cur == null || prev == null) return { cur: cur && round1(cur), prev: null, rate: null };
  return { cur: round1(cur), prev: round1(prev), rate: round1(((cur - prev) / prev) * 100) };
}

export function latestWeight(state) {
  const dates = Object.keys(state.bodyweights).sort();
  return dates.length ? state.bodyweights[dates.at(-1)] : state.profile.weight || null;
}

export function weightAdvice(state, endDate = today()) {
  const p = state.profile;
  const trend = weightTrend(state.bodyweights, endDate);
  const range = WEIGHT_RATE[p.goal] || WEIGHT_RATE.health;
  const out = { trend, range, level: 'info', messages: [] };
  const w = latestWeight(state);
  const bmi = w && p.height ? round1(w / (p.height / 100) ** 2) : null;
  out.bmi = bmi;

  if (bmi != null && bmi < 18.5 && p.goal === 'fatloss') {
    out.level = 'warn';
    out.messages.push(`BMI が ${bmi} で「やせ」の範囲です。これ以上の減量はおすすめしません。体調に不安があれば医師に相談してください。`);
  }
  if (trend.rate == null) {
    out.messages.push('週の変化を出すには、2週間分の体重の記録が必要です（毎朝はかるのがおすすめ）。');
    return out;
  }
  if (trend.rate < range.lo) {
    out.level = 'warn';
    if (p.goal === 'fatloss') {
      out.messages.push(`週 ${trend.rate}% は速すぎるペースです。筋肉が落ちやすくなります。食事量を少し増やして、週 0.5〜1% を目安にしましょう。`);
      if (p.sex === 'female') out.messages.push('急な減量は生理不順や骨密度の低下につながることがあります。生理が止まった場合は医師に相談してください。');
    } else {
      out.messages.push(`週 ${trend.rate}% 減っています。目的（${GOALS[p.goal].short}）のためには、食事量を増やした方がよさそうです。`);
    }
  } else if (trend.rate > range.hi) {
    out.level = p.goal === 'fatloss' ? 'warn' : 'info';
    out.messages.push(p.goal === 'fatloss'
      ? `週 +${trend.rate}% と増えています。減量の目的なら、食事量を少し見直しましょう。`
      : `週 +${trend.rate}% は速いペースです。脂肪も増えやすいので、週 +0.5% 以内が目安です。`);
  } else {
    out.level = 'good';
    out.messages.push(`週 ${trend.rate > 0 ? '+' : ''}${trend.rate}% は、目的（${GOALS[p.goal].short}）に合ったペースです。`);
  }
  return out;
}

export function proteinTarget(state) {
  const w = latestWeight(state);
  if (!w) return null;
  const [a, b] = PROTEIN[state.profile.goal] || PROTEIN.health;
  return { weight: w, perKg: [a, b], grams: [Math.round(w * a), Math.round(w * b)] };
}

// 生理周期の何日目か（任意機能）
export function cycleDay(periods, date = today()) {
  const starts = (periods || []).filter((d) => d <= date).sort();
  if (!starts.length) return null;
  const day = daysBetween(starts.at(-1), date) + 1;
  return day <= 60 ? day : null;
}

// ---------- 今日のメニュー ----------
// 枠（slot）ごとに候補の種目を持ち、レベルや好みに合わせて1つ選ぶ
export const SLOTS = {
  chest: { label: '胸', muscle: 'chest', options: ['チェストプレス', '腕立て伏せ', 'ダンベルプレス', 'ベンチプレス'] },
  pulldown: { label: '背中（上から引く）', muscle: 'back', options: ['ラットプルダウン'] },
  row: { label: '背中（手前に引く）', muscle: 'back', options: ['シーテッドロウ', 'ダンベルロウ'] },
  press: { label: '肩', muscle: 'shoulders', options: ['ショルダープレス（マシン）', 'ダンベルショルダープレス'] },
  lateral: { label: '肩（横）', muscle: 'shoulders', options: ['サイドレイズ'] },
  legs: { label: '脚', muscle: 'quads', options: ['レッグプレス', 'スクワット'] },
  quadiso: { label: '太もも前', muscle: 'quads', options: ['レッグエクステンション'] },
  hinge: { label: '太もも裏・お尻', muscle: 'hamstrings', options: ['レッグカール', 'ルーマニアンデッドリフト'] },
  biceps: { label: '腕（力こぶ）', muscle: 'biceps', options: ['アームカール'] },
  triceps: { label: '腕（裏側）', muscle: 'triceps', options: ['トライセプスプッシュダウン'] },
  core: { label: '腹筋', muscle: 'abs', options: ['クランチ'] },
};
// 重さを扱える主要な種目の枠（中級者はここでフリーウェイトを優先する）
const COMPOUND_SLOTS = ['chest', 'row', 'press', 'legs', 'hinge'];

export const SPLITS = {
  full: { label: '全身', days: [['全身 A', ['chest', 'pulldown', 'legs', 'hinge', 'press', 'core']], ['全身 B', ['legs', 'row', 'chest', 'hinge', 'lateral', 'biceps']]] },
  upperlower: { label: '上半身・下半身', days: [['上半身', ['chest', 'pulldown', 'row', 'press', 'biceps', 'triceps']], ['下半身', ['legs', 'hinge', 'quadiso', 'core']]] },
  ppl: { label: '押す・引く・脚', days: [['押す日（胸・肩・腕の裏）', ['chest', 'press', 'lateral', 'triceps']], ['引く日（背中・力こぶ）', ['pulldown', 'row', 'biceps', 'core']], ['脚の日', ['legs', 'hinge', 'quadiso', 'core']]] },
};
export const MENU_STYLES = { auto: 'おまかせ（レベルに合わせる）', machine: 'マシン中心', free: 'フリーウェイト中心' };

export function splitFor(state) {
  const m = state.menu || {};
  if (m.split && m.split !== 'auto' && SPLITS[m.split]) return m.split;
  const days = state.profile.days || 3;
  return days >= 5 ? 'ppl' : days === 4 ? 'upperlower' : 'full';
}

const primaryMuscle = (ex) => Object.entries(ex.muscles || {}).sort((a, b) => b[1] - a[1])[0]?.[0];
const isFree = (ex) => ex.type === 'dumbbell' || ex.type === 'barbell';

// 枠に入れられる種目の候補（標準の候補＋同じ部位を主に鍛える、自分で追加した種目）
export function slotCandidates(state, slotKey) {
  const slot = SLOTS[slotKey];
  const map = new Map(allExercises(state).map((e) => [e.name, e]));
  const equip = state.profile.equipment || 'gym';
  const listed = new Set(state.exercises.map((e) => e.name));
  const names = [...slot.options, ...state.exercises.filter((e) => e.custom && primaryMuscle(e) === slot.muscle).map((e) => e.name)];
  return [...new Set(names)]
    .map((n) => map.get(n))
    .filter((e) => e && listed.has(e.name) && (e.custom || !e.equip || e.equip.includes(equip)));
}

function rankCandidates(state, slotKey, list) {
  const exp = state.profile.experience;
  const style = state.menu?.style || 'auto';
  const score = (e) => {
    if (style === 'machine') return (e.type === 'machine' || e.type === 'cable' ? 0 : 10) + (e.level || 1);
    if (style === 'free') return (isFree(e) ? 0 : 10) + (e.custom ? -1 : 0);
    // おまかせ：初心者はマシンなど簡単な種目、中級者は主要な種目でフリーウェイト、上級者はフリーウェイト優先。
    // 中級者以上は、自分で追加した種目を優先する
    if (exp === 'beginner') return (e.custom ? 5 : 0) + (e.level || 1) * 2 + (e.type === 'machine' ? 0 : 1);
    const wantFree = exp === 'advanced' || COMPOUND_SLOTS.includes(slotKey);
    return (e.custom ? -5 : 0) + (wantFree ? (isFree(e) ? 0 : 3) : (e.level || 1));
  };
  return [...list].sort((a, b) => score(a) - score(b));
}

export function chooseForSlot(state, slotKey) {
  const list = rankCandidates(state, slotKey, slotCandidates(state, slotKey));
  if (!list.length) return null;
  const pinned = state.menu?.pins?.[slotKey];
  const pick = list.find((e) => e.name === pinned) || list[0];
  return { exercise: pick.name, alternatives: list.map((e) => e.name), pinned: pick.name === pinned };
}

// ---------- 自分で決めたメニュー ----------
// state.menu.custom = [{ name, items: [{ exercise, sets, reps?: [lo, hi] }] }]（並び順に回す）
// state.menu.overrides = { 'YYYY-MM-DD': 日の番号 }（その日だけ手で選んだ日）
// state.menu.edits = { 'YYYY-MM-DD': { items: [{ exercise, sets, reps? }], seen: [種目名] } }（その日だけ編集した種目と順番。
//   also はまとめて足した日の番号。
//   seen は編集したときにあった extras の種目。編集のあとに届いた extras だけを足すために覚えておく）
// 種目名が空の行（入力途中）は除く
export const customDays = (state) => (state.menu?.split === 'custom'
  ? (state.menu.custom || []).map((d) => ({ ...d, items: (d.items || []).filter((it) => it.exercise) })).filter((d) => d.items.length)
  : []);

// その日に記録した種目から、何の日だったかを判断する（いちばん多く重なる日。重ならなければ null）
function customDayOf(state, days, date) {
  const o = state.menu?.overrides?.[date];
  if (Number.isInteger(o) && days[o]) return o;
  // その日だけ足した種目は、何の日かの判断に使わない（肩の日に腕を足しても「腕の日」にならない）
  const extra = new Set((state.menu?.extras?.[date]?.items || []).map((it) => it.exercise));
  const done = new Set(workSets(state.workouts[date]).map((s) => s.exercise).filter((n) => !extra.has(n)));
  if (!done.size) return null;
  let best = null, bestHit = 0;
  days.forEach((d, i) => {
    const hit = d.items.filter((it) => done.has(it.exercise)).length;
    if (hit > bestHit) { best = i; bestHit = hit; }
  });
  return best;
}

// 今日の日：その日の記録（または手で選んだ日）があればそれ、なければ前回トレーニングした日の次
// 休んだ日は数えないので、急に休んでも順番は後ろにずれるだけ
export function customDayIndex(state, date = today()) {
  const days = customDays(state);
  if (!days.length) return null;
  const own = customDayOf(state, days, date);
  if (own != null) return own;
  const past = Object.keys(state.workouts).filter((d) => d < date).sort().reverse();
  for (const d of past) {
    const i = customDayOf(state, days, d);
    if (i == null) continue;
    // 胸の日に背中もやったときは、次に背中の日を出さずに、その先へ進む
    for (let k = 1; k < days.length; k++) {
      const next = (i + k) % days.length;
      if (!alsoDone(state, days, d, i, next)) return next;
    }
    return (i + 1) % days.length;
  }
  return 0;
}

// date に、本来の日（own）のほかに day の日もやったか。
// まとめて足した日は1種目でも記録があれば、そうでなければその日だけの種目を半分以上記録していれば「やった」とみなす
function alsoDone(state, days, date, own, day) {
  const done = new Set(workSets(state.workouts[date]).map((s) => s.exercise));
  const ownNames = new Set(days[own].items.map((it) => it.exercise));
  const only = days[day].items.map((it) => it.exercise).filter((n) => !ownNames.has(n));
  const hit = only.filter((n) => done.has(n)).length;
  return hit > 0 && ((state.menu.edits?.[date]?.also || []).includes(day) || hit * 2 >= only.length);
}

// 今日のメニューにまとめて足せる、ほかの日（胸の日に背中の日を足すなど）。もう入っている種目は除く
export function otherDays(state, date = today()) {
  const menu = buildMenu(state, date);
  const have = new Set(menu.items.map((it) => it.exercise));
  let list;
  if (menu.split === 'custom') {
    list = customDays(state).map((d, index) => ({ index, name: d.name, items: d.items })).filter((d) => d.index !== menu.index);
  } else {
    const sets = state.profile.experience === 'beginner' ? 2 : 3;
    list = SPLITS[menu.split].days.filter(([name]) => name !== menu.title).map(([name, slots]) => ({
      index: null, name,
      items: slots.map((k) => chooseForSlot(state, k)).filter(Boolean).map((c) => ({ exercise: c.exercise, sets })),
    }));
  }
  return list.map((d) => ({ ...d, items: d.items.filter((it) => !have.has(it.exercise)) })).filter((d) => d.items.length);
}

// メニューの1項目（自分で決めた種目・その日だけ編集した種目）
function menuItem(it, t, map) {
  const muscle = primaryMuscle(map.get(it.exercise) || {});
  return {
    slot: null, label: MUSCLES[muscle] || '自分の種目', exercise: it.exercise,
    sets: it.sets || 3, reps: it.reps || t.reps, ownReps: it.reps || null, alternatives: [],
    extra: !!it.extra, // その日だけ足した種目
    top: !!it.top, // トップセット方式
    auto: !!it.auto,
  };
}

function buildCustomMenu(state, date) {
  const days = customDays(state);
  const index = customDayIndex(state, date);
  const day = days[index];
  const t = targetsFor(state.profile);
  const map = exerciseMap(state);
  // その日だけ足す種目（例：肩の日の最後に腕を足す）。state.menu.extras[日付] = { name, items }
  const extra = state.menu?.extras?.[date];
  const edit = state.menu?.edits?.[date];
  const base = edit?.items?.length ? edit.items : day.items;
  const have = new Set([...base.map((it) => it.exercise), ...(edit?.seen || [])]);
  const all = [...base, ...(extra?.items || []).filter((it) => !have.has(it.exercise)).map((it) => ({ ...it, extra: true }))];
  // メニューにない種目も、今日記録したものは一覧に出す（胸の日に背中の種目を記録したときなど）。
  // auto：自動で出したもの。やり残しや採点には数えない
  // gone：その日に一覧から消した種目（記録があっても、もう出さない）
  const listed = new Set([...all.map((it) => it.exercise), ...(edit?.gone || [])]);
  const logged = [...new Set(workSets(state.workouts[date]).map((s) => s.exercise))].filter((n) => !listed.has(n)).map((n) => {
    const def = days.flatMap((d) => d.items).find((it) => it.exercise === n);
    return { sets: 3, ...def, exercise: n, extra: true, auto: true };
  });
  const items = [...all, ...logged].map((it) => menuItem(it, t, map));
  // まとめて足した日（背中など）は、その種目が残っているあいだ名前にも出す
  const also = (edit?.also || []).filter((i) => days[i]?.items.some((it) => items.some((x) => x.extra && x.exercise === it.exercise)));
  const title = [day.name, ...also.map((i) => days[i].name), ...(extra?.items?.length ? [extra.name || '追加'] : [])].join('＋');
  return { title, split: 'custom', index, days: days.map((d) => d.name), items };
}

export function buildMenu(state, date = today()) {
  if (customDays(state).length) return buildCustomMenu(state, date);
  const splitKey = splitFor(state);
  const split = SPLITS[splitKey];
  // これまでにトレーニングした日数で、今日がどの日かを決める
  const done = Object.keys(state.workouts).filter((d) => d < date && state.workouts[d].length).length;
  const [title, slots] = split.days[done % split.days.length];
  const edit = state.menu?.edits?.[date];
  if (edit?.items?.length) {
    const map = exerciseMap(state);
    return { title, split: splitKey, items: edit.items.map((it) => menuItem(it, targetsFor(state.profile), map)) };
  }
  const p = state.profile;
  const avoid = new Set(p.avoid || []);
  let keys = slots.filter((k) => !avoid.has(SLOTS[k].muscle));

  const size = state.menu?.size || (p.experience === 'beginner' ? 5 : 6);
  // はじめての人：その場所でできない枠は飛ばし、足りなければほかの日の枠で5種目まで埋める
  if (p.novice) keys = [...new Set([...keys, ...split.days.flatMap(([, ks]) => ks).filter((k) => !avoid.has(SLOTS[k].muscle))])].filter((k) => chooseForSlot(state, k));
  keys = keys.slice(0, size);
  // 足りていない主要な部位が、分け方のどの日にも入っていないときだけ、1つ足す
  // （押す日・引く日のように別の日に回る部位は、その日に任せる）
  const inSplit = new Set(split.days.flatMap(([, ks]) => ks.map((k) => SLOTS[k].muscle)));
  const missing = weakPoints(state, addDays(date, -1)).weak.find((r) => !inSplit.has(r.muscle) && !avoid.has(r.muscle));
  const extra = missing && Object.keys(SLOTS).find((k) => SLOTS[k].muscle === missing.muscle);
  if (extra && !keys.includes(extra)) keys.push(extra);

  const t = targetsFor(p);
  const sets = p.experience === 'beginner' ? 2 : 3;
  const items = keys.map((k) => {
    const c = chooseForSlot(state, k);
    return c && { slot: k, label: SLOTS[k].label, ...c, sets, reps: t.reps };
  }).filter(Boolean);
  return { title, split: splitKey, items };
}

// ---------- 今日のセットの計画（漸進性過負荷） ----------
// 前回のセットをすべて見て、今日の各セットの重量と回数を決める（ダブルプログレッション）
//  - 前回、全セットが目標回数の上限に届いた（または余力が目安より多い）→ 重量を上げ、回数を下限に戻す
//  - そうでなければ同じ重量で、各セット +1回（上限まで）
//  - 前回、余力が目安より少なく回数も下限に届かなかった → 同じ重量・回数でフォームを固める
// plannedReps：自分で決めたメニューの回数 [下限, 上限]（なければ目的の目安）
// 記録がまだない種目は、最初の設定で入れた「最近の重さ×回数」（state.baseline）から始める
// dayIndex：自分で決めたメニューの何日目か。同じ種目が別の日にもあるとき（胸の日と脚の日のベンチなど）は、
// 同じ日の前回を使う（同じ日の記録がまだなければ、ほかの日の前回）
export function setPlan(state, name, date = today(), ...rest) {
  const plan = easePlan(state, name, (state.profile.novice ? novicePlan : basePlan)(state, name, date, ...rest) || starterPlan(state, name, ...rest));
  return plan && plan.lightDay ? { ...plan, reason: `${shortDate(plan.lightDay)}は軽めの日と見て、その前の${shortDate(plan.date)}を基準にしました。${plan.reason}` } : plan;
}
const shortDate = (iso) => iso.slice(5).split('-').map(Number).join('/');
// 前にその種目をやってから何日たったか（記録がなければ null）
export const pickable = (state) => { // メニューに選べる種目（その場所でできるもの）
  const equip = state.profile.equipment || 'gym';
  const names = new Set(state.exercises.map((e) => e.name));
  return [...state.exercises, ...LEGACY_EXERCISES.filter((e) => !names.has(e.name))].filter((e) => !e.equip || e.equip.includes(equip));
};
export function daysSince(state, name, date = today()) {
  const d = Object.keys(state.workouts).filter((x) => x < date && workSets(state.workouts[x]).some((k) => k.exercise === name)).sort().at(-1);
  return d ? daysBetween(d, date) : null;
}
// ---- はじめての人（profile.novice）：軽い重さから始め、「軽い・ちょうどいい・重い」の答えだけで次を決める ----
const NOVICE_REPS = 10;
// 最初の重さ：フォームを覚えるための、いちばん軽いくらいの重さ
function startWeight(state, ex) {
  const equip = state.profile.equipment || 'gym';
  if (equip === 'bodyweight' || ex?.type === 'bodyweight') return 0;
  if (ex?.type === 'dumbbell') return 2;
  if (ex?.type === 'barbell') return equip === 'gym' ? 20 : ex.name === 'スクワット' ? 0 : 2;
  return 5;
}
// マシンは 1kg 刻みがないことが多いので、2.5kg 刻みにする
const noviceStep = (name, w, ex) => (ex?.type === 'dumbbell' ? stepFor(name, w, ex) || 1 : 2.5);
function afterFeel(set, step) {
  const { weight: W, reps, feel } = set;
  const jump = W ? Math.max(step, round1(Math.round((W * 0.2) / step) * step)) : 0;
  if (feel === 'light') {
    return W ? { weight: round1(W + jump), reps: NOVICE_REPS, dir: 'up', why: `軽かったので、${round1(W + jump)}kg に上げます` } : { weight: 0, reps: reps + 2, dir: 'up', why: '軽かったので、2回増やします' };
  }
  if (feel === 'heavy') {
    return W > jump ? { weight: round1(W - jump), reps: NOVICE_REPS, dir: 'down', why: `重かったので、${round1(W - jump)}kg に下げます` } : { weight: W, reps: Math.max(5, reps - 2), dir: 'down', why: '重かったので、回数を減らします' };
  }
  if (feel === 'ok' && W && reps >= 12) return { weight: round1(W + step), reps: NOVICE_REPS, dir: 'up', why: `12回できたので、${round1(W + step)}kg に上げます` };
  return { weight: W, reps: feel === 'ok' ? Math.min(W ? 12 : 30, reps + 1) : reps, dir: 'same', why: '同じ重さで続けます' };
}
// 記録も「最近の重さ」もない種目：空のままだと何をすればいいか分からないので、軽めの重さを入れておく
function starterPlan(state, name, plannedSets = null, plannedReps = null) {
  if (!name) return null;
  const ex = exerciseMap(state).get(name);
  const own = ex?.type === 'bodyweight' || (ex?.type !== 'barbell' && ex?.equip?.includes('bodyweight')) || /懸垂|チンニング|ディップス|腕立て|プランク|クランチ|腹筋|シットアップ|レッグレイズ/.test(name);
  const light = own ? 0 : startWeight(state, ex);
  const w = light < 20 ? light * 2 : light;
  return { date: null, last: [], step: stepFor(name, w, ex), first: true,
    sets: Array.from({ length: plannedSets || 3 }, () => ({ weight: w, reps: (plannedReps || targetsFor(state.profile).reps)[1] })),
    reason: w ? 'はじめての種目です。軽めの重さを入れてあります。ふだんの重さがあれば合わせてください。' : 'はじめての種目です。おもりを使うときは、重さを合わせてください。' };
}
function novicePlan(state, name, date = today(), plannedSets = null) {
  const ex = exerciseMap(state).get(name);
  const last = exerciseHistory(state.workouts, name).filter((x) => x.date < date).at(-1);
  const n = plannedSets || 2;
  const fill = (weight, reps) => Array.from({ length: n }, () => ({ weight, reps }));
  if (!last) {
    const w = startWeight(state, ex);
    return { date: null, last: [], sets: fill(w, NOVICE_REPS), step: noviceStep(name, w, ex), first: true,
      reason: w ? 'はじめての種目です。いちばん軽い重さで10回、動きを覚えましょう。重さが違えば、数字を合わせてください。' : 'はじめての種目です。まず10回、動きを覚えましょう。' };
  }
  const lastSets = last.sets.filter((x) => x.side !== '左');
  const end = last.sets.at(-1);
  const step = noviceStep(name, end.weight, ex);
  const next = afterFeel(end, step);
  return { date: last.date, last: lastSets, sets: fill(next.weight, next.reps), step, reason: `前回：${next.why}。` };
}
function noviceAdjust(state, plan, todaySets) {
  const done = todaySets.filter((x) => x.side !== '右').length;
  if (!plan || !done || todaySets.at(-1).side === '右' || done >= plan.sets.length) return null;
  const next = afterFeel(todaySets.at(-1), plan.step || 1);
  return { sets: plan.sets.map((x, i) => (i < done ? x : { weight: next.weight, reps: next.reps })), dir: next.dir, note: `${next.why}。`, short: next.why };
}

function basePlan(state, name, date = today(), plannedSets = null, plannedReps = null, dayIndex = null) {
  const t = targetsFor(state.profile);
  const [lo, hi] = plannedReps || t.reps;
  let h = exerciseHistory(state.workouts, name).filter((x) => x.date < date);
  const days = customDays(state);
  // 同じ種目が別の日にも役割を変えて入っているとき（胸の日のベンチと脚の日のベンチなど、回数の決め方が違う）だけ、同じ日の前回を使う
  const rolesDiffer = new Set(days.flatMap((d) => d.items.filter((it) => it.exercise === name).map((it) => String(it.reps || '')))).size > 1;
  if (dayIndex != null && days.length > 1 && rolesDiffer) {
    const same = h.filter((x) => customDayOf(state, days, x.date) === dayIndex);
    if (same.length) h = same;
  }
  const latest = h.at(-1);
  h = normalDays(state, name, h);
  if (latest && daysBetween(h.at(-1).date, date) > 21) h = [latest]; // 空きすぎたら、軽くてもいちばん最近の記録から
  const lightDay = latest && latest.date !== h.at(-1).date ? latest.date : null;
  const base = state.baseline?.[name];
  const last = h.at(-1) || (base ? { date: null, sets: [{ weight: base.weight, reps: base.reps }] } : null);
  if (!last) return null;
  const ex = exerciseMap(state).get(name);
  // 左右別の種目は、片側（右）のセットだけで判断する
  const lastSets = last.sets.filter((x) => x.side !== '左');
  const W = Math.max(...lastSets.map((x) => x.weight));
  const atTop = lastSets.filter((x) => x.weight === W);
  const step = stepFor(name, W, ex);
  const n = plannedSets || Math.max(atTop.length, last.date ? 2 : 3);
  // 目標は「最低ここまで」の回数（範囲の上限）。全セット限界まで行い、届いても止めない
  const goal = hi;
  // 前回、途中で重さを上げて目標に届かなかったセットがあるときは、目標に届いた中でいちばん重い重さから始める
  const reached = lastSets.filter((x) => x.reps >= goal).map((x) => x.weight);
  // 重さを上げるのは、左右とも全セットが目標に届いたときだけ（弱い側に合わせる）
  const allTop = last.sets.filter((x) => x.weight === W).every((x) => x.reps >= goal);

  let sets, reason;
  const first = lastSets[0];
  const rest = lastSets.slice(1);
  // メニューでトップセット方式にした種目（menu.custom の項目に top: true）だけ
  // その日に足した種目は、その日の編集のほうにある
  const byName = (it) => it.exercise === name;
  const item = dayIndex != null ? days[dayIndex]?.items.find(byName) || state.menu?.edits?.[date]?.items?.find(byName) : null;
  if (item?.top && rest.length && rest.every((x) => x.weight < first.weight) && lo < hi) {
    // トップセット＋バックオフ：1セット目は重く少ない回数（範囲の下限）、残りは軽く多い回数（上限）
    const bw = Math.max(...rest.map((x) => x.weight));
    const topW = first.reps >= lo && step ? round1(first.weight + step) : first.weight;
    const backW = rest.filter((x) => x.weight === bw).every((x) => x.reps >= hi) && step ? round1(bw + step) : bw;
    sets = [{ weight: topW, reps: lo }, ...Array.from({ length: Math.max(1, n - 1) }, () => ({ weight: backW, reps: hi }))];
    reason = `トップセット ${topW}kg×${lo}回、バックオフ ${backW}kg×${hi}回以上。届いたら次回それぞれ +${step}kg です。`;
    return { date: last.date, last: lastSets, sets, reason, step, lightDay };
  }
  if (lo === hi) {
    // 回数を決めた練習（例：5回×3セットを余力2〜3で止める）：全セット余力3以上でできたら重さを上げる
    const easy = atTop.every((x) => x.reps >= hi && Number.isFinite(x.rir) && x.rir >= 3);
    const w = easy && step ? round1(W + step) : W;
    sets = Array.from({ length: n }, () => ({ weight: w, reps: hi }));
    reason = easy ? `全セット余力3以上で${hi}回できたので +${step}kg。` : `${W}kg×${hi}回を余力2〜3で。全セット余力3以上になったら重さを上げます。`;
    return { date: last.date, last: lastSets, sets, reason, step, lightDay };
  }
  if (allTop && step) {
    sets = Array.from({ length: n }, () => ({ weight: round1(W + step), reps: goal }));
    reason = `前回は ${W}kg の全セットで目標の${goal}回に届いたので、+${step}kg に上げましょう。`;
  } else if (allTop) {
    sets = Array.from({ length: n }, (_, i) => ({ weight: W, reps: Math.max(goal, (atTop[i] || atTop.at(-1)).reps + 1) }));
    reason = '自重の種目なので、各セット1回ずつ増やしましょう。';
  } else {
    const w = reached.length && Math.max(...reached) < W ? Math.max(...reached) : W;
    sets = Array.from({ length: n }, () => ({ weight: w, reps: goal }));
    reason = w < W
      ? `前回 ${W}kg では目標に届かなかったので、目標に届いた ${w}kg で全セット${goal}回以上を目指しましょう。`
      : `同じ ${w}kg で、全セット${goal}回以上を目指しましょう（限界まで）。全セット届いたら重さを上げます。`;
  }
  return { date: last.date, last: lastSets, sets, reason, step, lightDay };
}

// 重さの刻み：器具ごとのふつうの刻み（ダンベル 2kg、ケーブル 2.3kg、それ以外は 2.5kg。軽い種目は 1kg）
// 種目に step を決めてあるときは、それを使う
export function stepFor(name, W, ex = null) {
  if (!W) return 0;
  if (ex && Number.isFinite(ex.step)) return ex.step;
  if (/ケーブル|プッシュダウン/.test(name)) return 2.3;
  if (/EZ|スミス|ベンチ/.test(name)) return 2.5;
  if (/ダンベル|ハンマー|サイドレイズ/.test(name)) return 2;
  const small = ex && Object.keys(ex.muscles || {}).length && Object.keys(ex.muscles).every((m) => !MAJOR_MUSCLES.includes(m));
  return small || W < 20 ? 1 : 2.5;
}

// ドロップセットのおすすめ：最後のセットのすぐあと、約2割軽くして続ける重さと回数の目安。向かない種目は null
//  - バーベルで体を支える種目は、つぶれると危ないのですすめない。自重と軽すぎる重さも対象外
//  - 重さは直前から1段階ずつ下げた重さ。近く（±7%）に使ったことのある重さがあれば、そちらを使う（必ずその器具にある重さなので）
const NO_DROP = /ベンチプレス|スクワット|デッドリフト|チンニング|懸垂|ディップス|ショルダープレス|ミリタリー|オーバーヘッドプレス|ベントオーバー|バーベルロウ|ブルガリアン|ランジ|ライイング|スカルクラッシャー/;
export function dropFor(state, name, weight) {
  if (sore(state, name) || state.profile.novice) return null; // 痛みがあるとき・はじめての人は追い込まない
  if (!(weight >= 5) || (NO_DROP.test(name) && !/マシン|スミス/.test(name))) return null;
  const step = stepFor(name, weight, state.exercises.find((e) => e.name === name)) || 1;
  const aim = weight * 0.8;
  let w = round1(weight - step * Math.max(1, Math.round((weight - aim) / step)));
  if (w <= 0) return null;
  const all = Object.values(state.workouts).flat().filter((s) => s.exercise === name);
  const used = [...new Set(all.map((s) => s.weight))].filter((x) => x < weight && Math.abs(x - aim) <= weight * 0.07);
  if (used.length) w = used.sort((a, b) => Math.abs(a - aim) - Math.abs(b - aim))[0];
  // 回数は、前に同じ重さでドロップしたときの回数。なければ仮に8回
  const before = Object.keys(state.workouts).sort().reverse().flatMap((d) => state.workouts[d]).find((s) => s.exercise === name && s.drop && s.weight === w);
  return { weight: w, reps: before?.reps || 8 };
}

// セット中の調整：今日終えたセットの結果から、残りのセットの重さと回数を見直す
// 次のセットは、いつも「今日の直前のセット」に合わせる（増えたら増えたほう、落ちたら落ちたほう）
//  - 目標の回数（範囲の上限）を超えたら、直前の重さから1段階上げる（自重の種目は、できた回数を目安にする）
//  - 目標ちょうどなら、直前の重さのまま目標の回数
//  - 目標より少なければ、直前と同じ重さ・同じ回数
// dir：増えた 'up' / 落ちた 'down' / 同じ 'same'。1セット目は前回の同じセット、2セット目からは今日のひとつ前と比べる
// todaySets：今日の本番セット（古い順）。左右別は、軽いほう・少ないほうで考える
export function adjustPlan(state, plan, todaySets, repRange = null) {
  const adj = state.profile.novice ? noviceAdjust(state, plan, todaySets) : baseAdjust(state, plan, todaySets, repRange);
  if (!adj || !plan.eased) return adj;
  const now = todaySets.at(-1);
  return { ...adj, dir: 'same', short: null, note: '痛みがあるので、増やしません。痛ければここでやめましょう。',
    sets: adj.sets.map((x, i) => ({ ...x, weight: Math.min(x.weight, now.weight), reps: Math.min(x.reps, now.reps, plan.sets[i]?.reps ?? now.reps) })) };
}
function baseAdjust(state, plan, todaySets, repRange = null) {
  if (!plan || !todaySets.length) return null;
  // 左右別の種目で右だけ終えたところ（左がまだ）は、右を始める前の見直しのまま（左は右と同じ重さでやる）
  if (todaySets.at(-1).side === '右') return baseAdjust(state, plan, todaySets.slice(0, -1), repRange);
  const t = targetsFor(state.profile);
  const done = todaySets.filter((x) => x.side !== '右').length;
  if (done >= plan.sets.length) return null;
  const next = plan.sets[done];
  const prev = plan.sets[done - 1] || next;
  const sideMin = (list) => ({ weight: Math.min(...list.map((x) => x.weight)), reps: Math.min(...list.map((x) => x.reps)) });
  const size = todaySets.at(-1).side === '左' ? 2 : 1;
  const last = sideMin(todaySets.slice(-size));
  const before = todaySets.slice(-size * 2, -size);
  const ref = before.length ? sideMin(before) : plan.last?.[done - 1];
  const power = (x) => (x.weight ? e1rm(x.weight, x.reps) : x.reps);
  const diff = ref ? power(last) - power(ref) : 0;
  const dir = diff > 0.05 ? 'up' : diff < -0.05 ? 'down' : 'same';
  const lastTxt = `${last.weight === 0 ? '自重' : `${last.weight}kg`}×${last.reps}回`;
  const result = (weight, reps, why, d = dir) => ({
    sets: plan.sets.map((x, i) => (i < done ? x : { weight, reps })), dir: d, note: `${done}セット目（${lastTxt}）の結果から：${why}`,
  });
  // 予定で重さを下げるセット（トップセットのあとのバックオフ）は予定どおり。ただし、直前より重くはしない
  if (next.weight < prev.weight) {
    return last.weight < next.weight ? result(last.weight, next.reps, `${last.weight}kg のまま続けましょう。`, 'down') : null;
  }
  const hi = prev.reps || (repRange || t.reps)[1];
  const step = plan.step || 0;
  if (last.reps > hi) {
    return step && last.weight
      ? result(round1(last.weight + step), hi, `目標の${hi}回を超えたので、+${step}kg 上げましょう。`, 'up')
      : result(last.weight, last.reps, `目標の${hi}回を超えたので、次も${last.reps}回を目安にしましょう。`, 'up');
  }
  if (last.reps === hi) return last.weight === next.weight ? null : result(last.weight, hi, `${last.weight}kg のまま続けましょう。`);
  const same = '次は同じ重さ・同じ回数を目安にしましょう。';
  return result(last.weight, last.reps, { up: '増えたので、', down: '落ちてきたので、', same: '' }[dir] + same);
}

// 種目ごとの休憩時間：重さを扱う種目は長め、1つの筋肉だけの種目は短め
// トレーナーと決めた休憩（研究ベース：Schoenfeld 2016、Grgic 2017 など）。種目名で決める
//   大きい筋肉の単関節 2分／多関節 2分30秒／小さい筋肉の単関節 1分30秒
export function ruleRest(name) {
  if (/レッグカール|レッグエクステンション|ペックフライ|プリーチャー/.test(name)) return 120;
  if (/ベンチ|スミス|ディップス|ショルダープレス|サイベックス|スクワット|ブルガリアン|デッドリフト|ロー|チンニング|ラットプル|ライイング/.test(name)) return 150;
  if (/カール|プッシュダウン|エクステンション|レイズ|フライ|リアデルト|インナーサイ|ハンマー/.test(name)) return 90;
  return null;
}
export function restFor(state, name) {
  const r = ruleRest(name);
  if (r != null) return r;
  if (state.settings?.rest != null) return state.settings.rest;
  const base = targetsFor(state.profile).rest;
  const ex = exerciseMap(state).get(name);
  const r15 = (v) => Math.max(60, Math.round(v / 15) * 15);
  if (!ex) return base;
  const compound = Object.values(ex.muscles || {}).filter((v) => v > 0).length >= 2;
  return compound ? r15(base * (ex.level === 2 ? 1.5 : 1.25)) : r15(base * 0.75);
}

// ---------- 名前の書き方だけが違う同じ種目 ----------
// 「ナローラットプルダウン」と「ラットプルダウン（ナロー）」のように、語の順番・かっこ・空白・「ダウン」の有無だけが違うものを同じとみなす
export const nameKey = (name) => [...String(name).normalize('NFKC').toLowerCase()
  .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
  .replace(/ダウン|[\s()（）・･\-]/g, '')].sort().join('');

// 記録・メニュー・種目リストに出てくる名前から、同じ種目らしい組を1つ返す。{ from: 消す名前, to: 残す名前, key }
// 残すのは、メニューに入っているほう。どちらも同じなら、記録が多いほう
export function sameExercise(state) {
  const count = new Map();
  Object.values(state.workouts).flat().forEach((s) => count.set(s.exercise, (count.get(s.exercise) || 0) + 1));
  const inMenu = new Set((state.menu?.custom || []).flatMap((d) => (d.items || []).map((it) => it.exercise)));
  const groups = new Map();
  new Set([...count.keys(), ...inMenu, ...state.exercises.map((e) => e.name)]).forEach((n) => {
    if (!n) return;
    const k = nameKey(n);
    groups.set(k, [...(groups.get(k) || []), n]);
  });
  for (const [key, names] of groups) {
    // 記録もメニューもない名前どうしは、困らないので聞かない
    if (names.length < 2 || (state.notSame || []).includes(key) || names.filter((n) => count.has(n) || inMenu.has(n)).length < 2) continue;
    const [to, from] = [...names].sort((a, b) => inMenu.has(b) - inMenu.has(a) || (count.get(b) || 0) - (count.get(a) || 0));
    return { from, to, key };
  }
  return null;
}

// data（state、またはトレーナーから届いたデータ）の中の種目名 from を、すべて to に変える
export function renameExercise(data, from, to) {
  const fix = (list) => {
    const out = [];
    (list || []).forEach((it) => {
      const x = it.exercise === from ? { ...it, exercise: to } : it;
      if (x.exercise !== to || !out.some((y) => y.exercise === to)) out.push(x); // 同じ日に両方あったら1つにする
    });
    return out;
  };
  Object.values(data.workouts || {}).forEach((sets) => { if (Array.isArray(sets)) sets.forEach((s) => { if (s.exercise === from) s.exercise = to; }); });
  const m = data.menu || {};
  (m.custom || []).forEach((d) => { d.items = fix(d.items); });
  [...Object.values(m.extras || {}), ...Object.values(m.edits || {})].forEach((d) => {
    if (d?.items) d.items = fix(d.items);
    ['seen', 'gone'].forEach((k) => { if (d?.[k]) d[k] = d[k].map((n) => (n === from ? to : n)); });
  });
  Object.entries(m.pins || {}).forEach(([k, n]) => { if (n === from) m.pins[k] = to; });
  ['pain', 'painTry', 'painOk'].forEach((k) => { if (data[k]?.[from]) { data[k][to] ||= data[k][from]; delete data[k][from]; } });
  if (data.exNotes?.[from]) { data.exNotes[to] = [data.exNotes[to], data.exNotes[from]].filter(Boolean).join('\n'); delete data.exNotes[from]; }
  if (data.baseline?.[from]) { data.baseline[to] ||= data.baseline[from]; delete data.baseline[from]; }
  if (Array.isArray(data.exercises)) {
    const a = data.exercises.find((e) => e.name === from), b = data.exercises.find((e) => e.name === to);
    if (a && b) {
      // 残すほうに足りない情報（部位・重さの刻み・左右別）を補う
      const muscles = Object.keys(b.muscles || {}).length ? b.muscles : a.muscles || {};
      Object.assign(b, { ...a, ...b, name: to, muscles });
      data.exercises = data.exercises.filter((e) => e !== a);
    } else if (a) a.name = to;
  }
  return data;
}

// 今日の一覧から抜けている種目。今日やる日（足した日もふくむ）ごとに、次の2つを探す
//  - その日のメニューにあるのに、今日の一覧にないもの（消した・入れ替えたもの）
//  - 前にその日をやったときの記録にあるのに、どの日のメニューにもないもの
// 返り値：[{ exercise, sets, reps?, top?, day: 日の番号, inMenu }]
export function missingItems(state, date = today()) {
  const days = customDays(state);
  if (!days.length) return [];
  const menu = buildMenu(state, date);
  const seen = new Set(menu.items.map((it) => nameKey(it.exercise)));
  const known = new Set(days.flatMap((d) => d.items.map((it) => nameKey(it.exercise))));
  const out = [];
  const push = (item) => { const k = nameKey(item.exercise); if (!seen.has(k)) { seen.add(k); out.push(item); } };
  const before = Object.keys(state.workouts).filter((d) => d < date).sort().reverse();
  for (const day of new Set([menu.index, ...(state.menu.edits?.[date]?.also || [])])) {
    const items = days[day]?.items || [];
    items.forEach((it) => push({ ...it, sets: it.sets || 3, day, inMenu: true }));
    const names = new Set(items.map((it) => it.exercise));
    const lastDate = before.find((d) => new Set(workSets(state.workouts[d]).map((s) => s.exercise).filter((n) => names.has(n))).size >= 2);
    const sets = workSets(state.workouts[lastDate]);
    [...new Set(sets.map((s) => s.exercise))].filter((n) => !known.has(nameKey(n)))
      .forEach((n) => push({ exercise: n, sets: sets.filter((s) => s.exercise === n && s.side !== '右').length || 3, day, inMenu: false }));
  }
  return out;
}
