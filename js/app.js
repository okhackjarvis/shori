import {
  MUSCLES, EQUIPMENT, DEFAULT_EXERCISES, GOALS, EXPERIENCE, REFS,
  today, addDays, round1, targetsFor, adjustPlan, weakPoints, suggestExercises, exerciseHistory,
  stagnation, intensityCheck, weightAdvice, proteinTarget, cycleDay, setPlan, restFor, workSets,
  e1rm, LEGACY_EXERCISES, SPLITS, MENU_STYLES, buildMenu, customDays, substitutes, swapReps, otherDays, stepFor, sameExercise, renameExercise, dropFor, missingItems, soreParts, soreMuscle, painSubstitutes, restDays, daysSince, daysBetween, pickable,
} from './science.js';
import { PAIN_PARTS, howToUrl } from './pain.js';
import { gearFor, gearLinks, hasAds } from './gear.js';
import { mergeWorkouts } from './merge.js';
import { backupDay, clearBackups, listBackups, lostSets } from './backup.js';
import { icon, hydrateIcons, LOGO_SRC } from './icons.js';
import { illustration } from './illustrations.js';
import { tipsFor } from './tips.js';
import * as cloud from './cloud.js';
import { qrSvg } from './qr.js';

const STORAGE_KEY = 'kintore-v1';

// ---------- データ ----------
// state = {
//   profile: { goal, experience, equipment, days, height, weight, sex, focus[], avoid[], cycle, onboarded },
//   exercises: [{ name, muscles: { muscle: 1 | 0.5 }, equip[] }],
//   workouts: { 'YYYY-MM-DD': [{ exercise, weight, reps, rir? }] },
//   cardio: { 'YYYY-MM-DD': [{ type, km?, min? }] },
//   baseline: { 種目名: { weight, reps } }（記録がまだない種目の「最近の重さ×回数」。最初の設定で入れる）,
//   bodyweights: { 'YYYY-MM-DD': kg },
//   measurements: { 'YYYY-MM-DD': { waist, chest, arm, thigh, hip } },
//   conditions: { 'YYYY-MM-DD': 1..5 },
//   periods: ['YYYY-MM-DD'],
//   settings: { rest: number | null },
// }

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (e) { /* 保存領域が使えないときは初期状態で動かす */ }
  return normalize({});
}

// 種目リストの版。標準の種目を入れ替えたときに上げる
const CATALOG = 3;

function normalize(s) {
  const defaults = new Map([...LEGACY_EXERCISES, ...DEFAULT_EXERCISES].map((e) => [e.name, e]));
  let exercises = Array.isArray(s.exercises) && s.exercises.length ? s.exercises : DEFAULT_EXERCISES;
  // 旧形式（種目名だけの配列）からの移行
  exercises = exercises.map((e) => (typeof e === 'string' ? (defaults.get(e) || { name: e, muscles: {} }) : e));
  if (s.catalog !== CATALOG) {
    // 標準の種目を新しいリストに入れ替える。自分で追加した種目と、記録がある種目は残す
    const used = new Set(Object.values(s.workouts || {}).flat().map((x) => x.exercise));
    const keep = exercises
      .filter((e) => !DEFAULT_EXERCISES.some((d) => d.name === e.name))
      .filter((e) => !defaults.has(e.name) || used.has(e.name))
      .map((e) => (defaults.has(e.name) ? e : { ...e, custom: true }));
    exercises = [...DEFAULT_EXERCISES, ...keep];
  }
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  // 旧形式は休憩 90秒が初期値として保存されていたので、90 は「目安を使う」とみなす
  const savedRest = s.settings && typeof s.settings.rest === 'number' ? s.settings.rest : null;
  const rest = s.profile ? savedRest : (savedRest === 90 ? null : savedRest);
  return {
    profile: {
      goal: 'hypertrophy', experience: 'beginner', equipment: 'gym', days: 3,
      height: null, weight: null, sex: '', focus: [], avoid: [], cycle: false, onboarded: false,
      ...obj(s.profile),
    },
    exercises: exercises.map((e) => ({ ...e })),
    workouts: obj(s.workouts),
    cardio: obj(s.cardio),
    baseline: obj(s.baseline),
    bodyweights: obj(s.bodyweights),
    measurements: obj(s.measurements),
    conditions: obj(s.conditions),
    periods: Array.isArray(s.periods) ? s.periods : [],
    settings: { sound: true, vibe: true, warn: true, warmup: true, ...obj(s.settings), rest },
    notes: obj(s.notes),
    pain: obj(s.pain), painTry: obj(s.painTry), painOk: obj(s.painOk), // 痛い種目・試している種目・痛まなかった種目（science.js）
    exNotes: obj(s.exNotes),
    aliases: obj(s.aliases), // まとめた種目 { 前の名前: 残した名前 }
    notSame: Array.isArray(s.notSame) ? s.notSame : [], // 「別の種目」と答えた組
    menu: { enabled: true, split: 'auto', style: 'auto', size: null, pins: {}, custom: [], overrides: {}, edits: {}, ...obj(s.menu) },
    catalog: CATALOG,
    // updatedAt：最後に変更した時刻 / syncedAt：最後にクラウドへ送った時刻 / ownerId：この端末の記録の持ち主
    sync: { updatedAt: 0, syncedAt: 0, ownerId: null, ...obj(s.sync) },
  };
}

// 前に同期したときの記録 { at: クラウドの保存時刻, workouts }。端末ごとの追加・削除を見分けるために使う。
// 記録と必ず一緒に書く（別の画面が片方だけ書くと、消したと見まちがえるため）
const BASE_KEY = 'will-sync-base';
let syncBase = null;
try { syncBase = JSON.parse(localStorage.getItem(BASE_KEY) || 'null'); } catch { /* 無視 */ }

function writeLocal() {
  try {
    if (syncBase) localStorage.setItem(BASE_KEY, JSON.stringify(syncBase)); else localStorage.removeItem(BASE_KEY);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    alert('保存できませんでした。ブラウザの設定を確認してください。');
  }
  trackLost();
}

// 保存のたびに前の記録と比べ、なくなったセットを「なくなったセット」に残す。
// 消す操作ごとに書くのではなく、ここで全部見張る（不具合で消えたものも拾えるように）
const LOST_KEY = 'will-lost';
const LOST_DAYS = 60, LOST_MAX = 300;
let tracked = '{}'; // 前に保存したときの記録
let lostWhy = 'この端末で消した';
let backedUp = null; // 今日の控えを残したか
const readLost = () => { try { const v = JSON.parse(localStorage.getItem(LOST_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeLost = (list) => { try { localStorage.setItem(LOST_KEY, JSON.stringify(list.slice(0, LOST_MAX))); } catch { /* 無視 */ } };
function trackLost() {
  const now = JSON.stringify(state.workouts);
  if (now !== tracked) {
    const gone = lostSets(JSON.parse(tracked), state.workouts);
    tracked = now;
    if (gone.length) writeLost([...gone.map((x) => ({ ...x, at: Date.now(), why: lostWhy })), ...readLost().filter((x) => x.at > Date.now() - LOST_DAYS * 86400000)]);
  }
  keepBackup();
}
function keepBackup() {
  if (backedUp === today() || !Object.keys(state.workouts).length) return;
  const day = backedUp = today();
  backupDay(day, state).catch(() => { backedUp = null; });
}
// 名前をまとめたときなど、消えたのではない変更
function untracked(fn) { fn(); tracked = JSON.stringify(state.workouts); }
// ログアウトなどで端末の記録を消すときは、控えも残さない
function forgetCopies() {
  tracked = '{}';
  try { localStorage.removeItem(LOST_KEY); } catch { /* 無視 */ }
  return clearBackups().catch(() => {});
}

// 端末に保存し、ログインしていればクラウドにも送る
function save() {
  state.sync.updatedAt = Math.max(Date.now(), (state.sync.updatedAt || 0) + 1);
  writeLocal();
  schedulePush();
}

let state = loadState();
tracked = JSON.stringify(state.workouts);
const startedEmpty = !Object.keys(state.workouts).length;
keepBackup();

// ---------- ユーティリティ ----------
const $ = (sel) => document.querySelector(sel);

function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return `${y}/${m}/${d}（${wd}）`;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}

const options = (map, selected) => Object.entries(map).map(([v, label]) => el('option', { value: v, selected: v === selected }, label));
const restSeconds = () => (state.settings.rest ?? targetsFor(state.profile).rest);

// 根拠の折りたたみ表示
function evidence(...keys) {
  return el('details', { class: 'evidence' },
    el('summary', {}, '根拠を見る'),
    ...keys.map((k) => el('div', {},
      el('strong', {}, REFS[k].title),
      el('p', {}, REFS[k].text),
      el('ul', {}, ...REFS[k].cites.map((c) => el('li', {}, c))),
    )),
  );
}

// 折れ線グラフ（SVG）
function lineChart(points, unit) {
  // PC の広い画面では横長に描いて、文字が大きくなりすぎないようにする
  const wide = window.matchMedia('(min-width: 960px)').matches;
  const W = wide ? 640 : 340, H = wide ? 260 : 200, padL = 44, padR = 12, padT = 14, padB = 26;
  const values = points.map((p) => p.value);
  let lo = Math.min(...values), hi = Math.max(...values);
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = hi - lo;
  lo -= span * 0.1;
  hi += span * 0.1;
  const x = (i) => (points.length === 1 ? (padL + W - padR) / 2 : padL + (i * (W - padL - padR)) / (points.length - 1));
  const y = (v) => padT + ((hi - v) * (H - padT - padB)) / (hi - lo);

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart');
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    svg.append(n);
    return n;
  };
  for (let k = 0; k <= 2; k++) {
    const v = lo + ((hi - lo) * k) / 2;
    add('line', { class: 'axis', x1: padL, x2: W - padR, y1: y(v), y2: y(v) });
    add('text', { x: padL - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(round1(v)));
  }
  const coords = points.map((p, i) => `${x(i)},${y(p.value)}`);
  if (points.length > 1) {
    const base = H - padB;
    add('polygon', { class: 'area', points: `${x(0)},${base} ${coords.join(' ')} ${x(points.length - 1)},${base}` });
  }
  add('polyline', { class: 'line', points: coords.join(' ') });
  points.forEach((p, i) => {
    const dot = add('circle', { class: 'dot', cx: x(i), cy: y(p.value), r: points.length > 30 ? 2.5 : 4 });
    const t = document.createElementNS(ns, 'title');
    t.textContent = `${formatDate(p.date)}  ${p.value} ${unit}`;
    dot.append(t);
  });
  const short = (iso) => iso.slice(5).replace('-', '/');
  add('text', { x: x(0), y: H - 6, 'text-anchor': points.length === 1 ? 'middle' : 'start' }, short(points[0].date));
  if (points.length > 1) add('text', { x: x(points.length - 1), y: H - 6, 'text-anchor': 'end' }, short(points.at(-1).date));
  return svg;
}

// ---------- タブ ----------
const renderers = {};

document.querySelectorAll('.tabbar button').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));

function showTab(name) {
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $('#page-title').textContent = document.querySelector(`.tabbar button[data-tab="${name}"] span`)?.textContent || '';
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
  renderers[name]?.();
  window.scrollTo(0, 0);
  syncFocus();
}

function renderGoalBadge() {
  $('#goal-badge').textContent = `目的：${GOALS[state.profile.goal].short}`;
}

// ---------- 初回設定 ----------
// 1画面に1問だけ。押したらすぐ次へ進む。体重などは聞かない（「体」「設定」でいつでも入れられる）
const OB_NEXT = { first: ['goal', 'equipment', 'days'], some: ['goal', 'equipment', 'days'], own: ['years', 'goal', 'equipment', 'days'] };
const OB_Q = {
  class: ['どれに近いですか？', [['first', '筋トレははじめて', '種目も重さも、1つずつ案内します'], ['some', '少しやっている', 'メニューはおまかせで始めます'], ['own', '自分のメニューがある', 'やっている種目を押して選びます']]],
  years: ['トレーニング歴は？', [['intermediate', '3年未満'], ['advanced', '3年以上']]],
  goal: ['いちばんの目的は？', Object.entries(GOALS).map(([k, g]) => [k, g.label])],
  equipment: ['どこでやりますか？', Object.entries(EQUIPMENT)],
  days: ['週に何日できそうですか？', [['2', '週2日'], ['3', '週3日'], ['4', '週4日'], ['5', '週5日以上']]],
};
let obAns = {};
let obAt = 0;
function setupOnboarding() {
  obAns = {}; obAt = 0;
  renderOnboarding();
  $('#onboarding').classList.remove('hidden');
}
function renderOnboarding() {
  const steps = ['class', ...(OB_NEXT[obAns.class] || [])];
  const key = steps[obAt];
  const [title, list] = OB_Q[key];
  $('#ob-title').classList.toggle('hidden', obAt > 0);
  $('#ob-step').textContent = obAt ? `${obAt} / ${steps.length - 1}` : '';
  $('#ob-q').textContent = title;
  $('#ob-list').replaceChildren(...list.map(([value, label, sub]) => el('button', {
    type: 'button', 'data-v': value, class: obAns[key] === value ? 'on' : '',
    onclick: () => { obAns[key] = value; obAt += 1; obAt < 1 + OB_NEXT[obAns.class].length ? renderOnboarding() : finishOnboarding(); $('#ob-q').focus(); },
  }, label, sub ? el('small', {}, sub) : null)));
  $('#ob-note').textContent = key === 'class' ? 'あとから設定で変えられます。' : key === 'days' && obAns.class === 'first' ? '持病や痛みがある方、妊娠中の方は、始める前に医師に相談してください。' : '';
  $('#ob-back').classList.toggle('hidden', !obAt);
}
$('#ob-back').addEventListener('click', () => { obAt = Math.max(0, obAt - 1); renderOnboarding(); });

function finishOnboarding() {
  const p = state.profile;
  p.goal = obAns.goal;
  p.experience = obAns.class === 'first' ? 'beginner' : obAns.class === 'some' ? 'intermediate' : obAns.years;
  setNovice(obAns.class === 'first');
  p.equipment = obAns.equipment;
  p.days = Number(obAns.days);
  p.onboarded = true;
  save();
  $('#onboarding').classList.add('hidden');
  setFocusMode(true);
  refreshAll();
  // 自分のメニューがある人は、続けてやっている種目を選んでもらう
  if (obAns.class === 'own') openMenuPick();
}

// はじめての人向けの案内（全身メニュー・軽い重さから・「軽い／ちょうどいい／重い」）
const trainedDays = () => Object.values(state.workouts).filter((x) => workSets(x).length).length;
function setNovice(on) {
  const p = state.profile;
  if (!!p.novice === on) return;
  p.novice = on;
  if (on) p.noviceUntil = trainedDays() + 12;
  if (on && state.menu.split !== 'custom') state.menu.split = 'full';
  if (!on && state.menu.split === 'full') state.menu.split = 'auto';
}
// 自分のメニュー：文字を打たずに、種目を押して選ぶ（日ごと）
let pickDays = [[]];
let pickAt = 0;
function openMenuPick() {
  pickDays = [[]]; pickAt = 0;
  renderMenuPick();
  $('#onboarding-menu').classList.remove('hidden');
}
function renderMenuPick() {
  const now = pickDays[pickAt];
  $('#obm-title').textContent = `${pickAt + 1}日目の種目を押す`;
  $('#obm-tabs').classList.toggle('hidden', pickDays.length < 2);
  $('#obm-tabs').replaceChildren(...pickDays.map((d, i) => el('button', { type: 'button', class: i === pickAt ? 'on' : '', 'aria-pressed': String(i === pickAt), onclick: () => { pickAt = i; renderMenuPick(); } }, `${i + 1}日目（${d.length}）`)));
  const groups = new Map(Object.keys(MUSCLES).map((m) => [m, []]));
  pickable(state).forEach((e) => groups.get(primaryOf(e))?.push(e));
  $('#obm-list').replaceChildren(...[...groups].filter(([, l]) => l.length).map(([m, l]) => el('section', {}, el('h3', {}, MUSCLES[m]), el('div', { class: 'chips' },
    ...l.map((e) => {
      const n = now.indexOf(e.name);
      return el('button', { type: 'button', class: n >= 0 ? 'on' : '', 'aria-pressed': String(n >= 0), onclick: () => { n >= 0 ? now.splice(n, 1) : now.push(e.name); renderMenuPick(); } }, n >= 0 ? `${n + 1} ` : '', e.name);
    })))));
  $('#ob-menu-save').disabled = !pickDays.some((d) => d.length);
  $('#ob-add-day').disabled = !now.length || pickDays.length >= 7;
  $('#ob-add-day').textContent = `＋ ${pickDays.length + 1}日目を選ぶ`;
}
$('#ob-add-day').addEventListener('click', () => { pickDays.push([]); pickAt = pickDays.length - 1; renderMenuPick(); $('#onboarding-menu .sheet').scrollTop = 0; });
$('#ob-menu-save').addEventListener('click', () => {
  const byName = new Map(pickable(state).map((e) => [e.name, e]));
  pickDays.flat().forEach((n) => { if (!state.exercises.some((e) => e.name === n)) state.exercises.push({ ...byName.get(n), custom: true }); });
  // 日の名前は、多い部位から付ける（胸・背中 など）
  const title = (names, i) => {
    const c = {};
    names.forEach((n) => { const m = primaryOf(byName.get(n)); c[m] = (c[m] || 0) + 1; });
    const top = Object.entries(c).sort((a, b) => b[1] - a[1]).map(([m]) => MUSCLES[m]);
    return top.length > 4 ? '全身' : top.slice(0, 2).join('・') || `${i + 1}日目`;
  };
  state.menu.custom = pickDays.filter((d) => d.length).map((d, i) => ({ name: title(d, i), items: d.map((exercise) => ({ exercise, sets: 3 })) }));
  state.menu.split = 'custom';
  closeMenuPick();
});
$('#ob-menu-skip').addEventListener('click', () => { state.menu.split = 'auto'; closeMenuPick(); });
function closeMenuPick() {
  $('#onboarding-menu').classList.add('hidden');
  save();
  refreshAll();
}

// ---------- 記録 ----------
const dateInput = $('#log-date');
dateInput.value = today();
// アプリを開いたまま日付が変わったら、今日に進める（昨日の日付に記録してしまわないように）
let lastToday = today();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || lastToday === today()) return;
  const wasToday = dateInput.value === lastToday;
  lastToday = today();
  if (wasToday) { dateInput.value = lastToday; pickExerciseForDay(); renderLog(); }
});
dateInput.addEventListener('change', () => { pickExerciseForDay(); renderLog(); });

// 日付を変えたとき、選んでいる種目がその日のメニューになければ、まだ終わっていない最初の種目にする
// （force：メニューの日を手で切り替えたときは、必ず選び直す）
function pickExerciseForDay(force = false) {
  const m = currentMenu();
  if (!m || (!force && m.items.some((it) => it.exercise === $('#exercise-select').value))) return;
  const next = nextMenuExercise();
  if (next) { $('#exercise-select').value = next; combo.input.value = next; }
}

function renderDateNav() {
  const d = dateInput.value || today();
  const diff = d === today() ? '今日' : d === addDays(today(), -1) ? '昨日' : null;
  $('#date-text').textContent = diff ? `${diff}・${formatDate(d).slice(5)}` : formatDate(d);
  $('#date-next').disabled = d >= today();
}

$('#date-prev').addEventListener('click', () => { dateInput.value = addDays(dateInput.value || today(), -1); pickExerciseForDay(); renderLog(); });
$('#date-next').addEventListener('click', () => {
  const next = addDays(dateInput.value || today(), 1);
  if (next <= today()) { dateInput.value = next; pickExerciseForDay(); renderLog(); }
});

// ---------- 種目の選択（入力で絞り込み＋候補表示） ----------
const TYPE_LABEL = { machine: 'マシン', cable: 'ケーブル', dumbbell: 'ダンベル', barbell: 'バーベル', bodyweight: '自重' };
const primaryOf = (ex) => Object.entries(ex.muscles || {}).sort((a, b) => b[1] - a[1])[0]?.[0];

// ひらがな→カタカナ、英字は小文字、空白を除いてから比べる
function norm(str) {
  return (str || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '')
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

function exerciseMatches(query) {
  const q = norm(query);
  const menuNames = new Set(currentMenu()?.items.map((i) => i.exercise) || []);
  // メニューや記録にだけある種目（トレーナーが入れたものなど）も探せるようにする
  const known = new Set(state.exercises.map((e) => e.name));
  const others = new Set([...customDays(state).flatMap((d) => d.items), ...Object.values(state.workouts).flat()].map((x) => x.exercise).filter((n) => n && !known.has(n)));
  return [...state.exercises, ...[...others].map((n) => ({ name: n, muscles: {} }))]
    .map((ex) => {
      const name = norm(ex.name);
      const muscle = norm(MUSCLES[primaryOf(ex)] || '');
      let rank;
      if (!q) rank = menuNames.has(ex.name) ? 0 : 2;
      else if (name.startsWith(q)) rank = 0;
      else if (name.includes(q)) rank = 1;
      else if (muscle.includes(q) || Object.keys(ex.muscles || {}).some((m) => norm(MUSCLES[m]).includes(q))) rank = 2;
      else return null;
      return { ex, rank };
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.ex);
}

const combo = { input: $('#exercise-input'), list: $('#exercise-options'), active: -1, items: [] };

function openCombo() {
  const q = combo.input.value === $('#exercise-select').value ? '' : combo.input.value.trim();
  const found = exerciseMatches(q);
  combo.items = found.map((ex) => ({ type: 'ex', name: ex.name, ex }));
  if (q && !found.some((e) => norm(e.name) === norm(q))) combo.items.push({ type: 'new', name: q });
  // 何も変えていないときは、今の種目のまま（先頭にすると、確定しただけで別の種目に変わってしまう）
  combo.active = q ? 0 : combo.items.findIndex((it) => it.name === $('#exercise-select').value);
  renderCombo();
  combo.list.classList.remove('hidden');
  combo.input.setAttribute('aria-expanded', 'true');
}

function closeCombo() {
  combo.list.classList.add('hidden');
  combo.input.setAttribute('aria-expanded', 'false');
  combo.input.removeAttribute('aria-activedescendant');
}

function renderCombo() {
  combo.list.replaceChildren(...(combo.items.length ? combo.items.map((it, i) => {
    const li = el('li', { id: `exopt-${i}`, role: 'option', class: `combo-opt${i === combo.active ? ' active' : ''}${it.type === 'new' ? ' new' : ''}`, 'aria-selected': i === combo.active ? 'true' : 'false' });
    if (it.type === 'new') li.append(icon('plus'), el('span', {}, `「${it.name}」を新しい種目として追加`));
    else {
      li.append(el('span', { class: 'opt-name' }, it.name),
        el('span', { class: 'opt-meta' }, [MUSCLES[primaryOf(it.ex)], TYPE_LABEL[it.ex.type] || (it.ex.custom ? '自分で追加' : '')].filter(Boolean).join('・')));
    }
    li.addEventListener('mousedown', (e) => { e.preventDefault(); chooseCombo(i); });
    return li;
  }) : [el('li', { class: 'combo-empty' }, '見つかりません')]));
  if (combo.active >= 0) {
    combo.input.setAttribute('aria-activedescendant', `exopt-${combo.active}`);
    $(`#exopt-${combo.active}`)?.scrollIntoView({ block: 'nearest' });
  }
}

function chooseCombo(i) {
  const it = combo.items[i];
  if (!it) return;
  closeCombo();
  if (it.type === 'new') {
    $('#new-ex-name').textContent = it.name;
    $('#new-ex-muscle').replaceChildren(...options(MUSCLES));
    $('#new-exercise-inline').classList.remove('hidden');
    return;
  }
  setExercise(it.name);
}

// 左右別の種目は、今日の記録から次にやる側を決める（右のほうが多ければ左）。開き直しても続きの側から始まる
function syncSide() {
  const ex = currentExercise();
  if (!ex?.sides) return;
  const date = dateInput.value || today();
  const sets = workSets(state.workouts[date]).filter((x) => x.exercise === ex.name);
  const r = sets.filter((x) => x.side === '右').length, l = sets.filter((x) => x.side === '左').length;
  setSide(r > l ? '左' : '右');
}
function setExercise(name) {
  $('#exercise-select').value = name;
  combo.input.value = name;
  $('#new-exercise-inline').classList.add('hidden');
  syncSide();
  renderSuggestion();
  renderMenu();
}

combo.input.addEventListener('focus', () => { combo.input.select(); openCombo(); });
combo.input.addEventListener('input', openCombo);
combo.input.addEventListener('blur', () => {
  closeCombo();
  // 確定しなかったときは、選んでいた種目に戻す
  if ($('#new-exercise-inline').classList.contains('hidden')) combo.input.value = $('#exercise-select').value;
});
combo.input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (combo.list.classList.contains('hidden')) openCombo();
    const n = combo.items.length;
    if (n) combo.active = (combo.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    renderCombo();
  } else if (e.key === 'Enter') {
    if (!combo.list.classList.contains('hidden') && combo.active >= 0) { e.preventDefault(); chooseCombo(combo.active); combo.input.blur(); }
  } else if (e.key === 'Escape') {
    closeCombo();
    combo.input.value = $('#exercise-select').value;
  }
});
$('#exercise-toggle').addEventListener('click', () => {
  if (combo.list.classList.contains('hidden')) { combo.input.focus(); } else { combo.input.blur(); }
});

$('#new-ex-add').addEventListener('click', () => {
  const name = $('#new-ex-name').textContent.trim();
  if (!name) return;
  if (!state.exercises.some((e) => e.name === name)) {
    state.exercises.push({ name, muscles: { [$('#new-ex-muscle').value]: 1 }, custom: true });
    save();
    renderExerciseOptions();
  }
  setExercise(name);
});
$('#new-ex-cancel').addEventListener('click', () => {
  $('#new-exercise-inline').classList.add('hidden');
  combo.input.value = $('#exercise-select').value;
});

// 進捗グラフ用の一覧と、記録の種目の初期値
// グラフの一覧：今のメニューの種目を先頭に（メニューの順番のまま）、その後に記録がある種目を部位ごとに並べる。記録も予定もない種目は出さない
function renderExerciseOptions() {
  const names = state.exercises.map((e) => e.name);
  const select = $('#graph-exercise');
  const current = select.value;
  const menuNames = [...new Set(customDays(state).flatMap((d) => d.items.map((it) => it.exercise)))];
  const recorded = new Set(Object.values(state.workouts).flatMap(workSets).map((s) => s.exercise));
  const groups = new Map();
  if (menuNames.length) groups.set('今のメニュー', menuNames.map((n) => el('option', { value: n }, n)));
  for (const ex of state.exercises) {
    if (menuNames.includes(ex.name) || !recorded.has(ex.name)) continue;
    const label = MUSCLES[primaryOf(ex)] || 'その他';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(el('option', { value: ex.name }, ex.name));
  }
  const listed = [...groups.values()].flat().map((o) => o.value);
  // まだ何も記録していない人には、これまでどおり全種目を出す
  if (!listed.length) {
    for (const ex of state.exercises) {
      const label = MUSCLES[primaryOf(ex)] || 'その他';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(el('option', { value: ex.name }, ex.name));
      listed.push(ex.name);
    }
  }
  select.replaceChildren(...[...groups].map(([label, opts]) => el('optgroup', { label }, ...opts)));
  if (listed.includes(current)) select.value = current;
  if (!names.includes($('#exercise-select').value)) {
    const first = nextMenuExercise() || names[0];
    $('#exercise-select').value = first;
    combo.input.value = first;
  }
}

// ---------- 今日のメニュー ----------
const repsText = (r) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}〜${r[1]}`);

// メニューのうち、まだ予定のセット数を終えていない最初の種目
function nextMenuExercise(after = null) {
  const m = currentMenu();
  if (!m) return null;
  const date = dateInput.value || today();
  const start = after ? m.items.findIndex((it) => it.exercise === after) + 1 : 0;
  return m.items.slice(start).find((it) => !it.auto && doneSets(date, it.exercise) < it.sets)?.exercise
    || (after ? null : m.items[0]?.exercise);
}

function currentMenu() {
  if (!state.menu.enabled) return null;
  const m = buildMenu(state, dateInput.value || today());
  return m.items.length ? m : null;
}

function renderMenu() {
  const card = $('#menu-card');
  const m = currentMenu();
  card.classList.toggle('hidden', !m);
  if (!m) return;
  const date = dateInput.value || today();
  const allDone = allMenuDone(date);
  const beginner = state.profile.experience === 'beginner' && (state.menu.style || 'auto') === 'auto';
  const sc = allDone ? dayScore(date) : null;
  card.replaceChildren(
    el('div', { class: 'menu-head' },
      el('h2', {}, icon('target'), '今日のメニュー'),
      el('div', { class: 'menu-head-right' },
      allDone
        ? el('button', { type: 'button', class: 'focus-btn', onclick: copyToday, 'aria-label': '今日の記録をコピーする' }, icon('share-2'), '記録をコピー')
        : null,
      m.split === 'custom'
        // 自分で決めたメニューは、その日だけ別の日に切り替えられる
        ? el('select', {
          class: 'badge badge-select', 'aria-label': '今日やる日',
          onchange: (e) => {
            state.menu.overrides = { ...state.menu.overrides, [date]: Number(e.target.value) };
            dropMenuEdit(date);
            save();
            pickExerciseForDay(true);
            renderSuggestion();
            renderMenu();
          },
        }, ...m.days.map((name, i) => el('option', { value: i, selected: i === m.index }, name)))
        : el('span', { class: 'badge' }, m.title))),
    el('ul', { class: 'menu-list' }, ...m.items.map((it) => {
      const done = doneSets(date, it.exercise);
      const complete = done >= it.sets;
      const alts = it.alternatives;
      return swipeToDelete(el('li', { class: `menu-item${complete ? ' done' : ''}${$('#exercise-select').value === it.exercise ? ' current' : ''}` },
        el('button', { type: 'button', class: 'menu-pick', onclick: () => { setExercise(it.exercise); $('#add-set-form').scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
          el('span', { class: 'menu-check' }, complete ? icon('check') : String(m.items.indexOf(it) + 1)),
          el('span', { class: 'menu-text' },
            el('span', { class: 'menu-name' }, it.exercise, it.pinned ? el('span', { class: 'pin' }, '固定') : null),
            el('span', { class: 'menu-sub' }, `${state.pain[it.exercise] ? `${restText(it.exercise)}・` : ''}${it.label}・${it.sets}セット × ${repsText(it.reps)}回・${done}/${it.sets}`)),
        ),
        alts.length > 1 ? el('button', {
          type: 'button', class: 'menu-swap', 'aria-label': `${it.label}の種目を入れ替える`,
          onclick: () => {
            const next = alts[(alts.indexOf(it.exercise) + 1) % alts.length];
            state.menu.pins[it.slot] = next;
            save();
            renderMenu();
          },
        }, icon('repeat')) : null,
        dragHandle(it.exercise, m.items.indexOf(it)),
      ), it.exercise);
    })),
    ...missingRow(),
    el('button', { type: 'button', class: 'menu-edit', onclick: () => openPicker() }, '＋ 種目を足す'),
    ...(showEditHint() ? [el('p', { class: 'hint' }, EDIT_HINT)] : []),
    ...(beginner ? [el('p', { class: 'hint' }, '初心者のうちは、動きが決まっていてフォームを覚えやすいマシン中心のメニューにしています。')] : []),
    evidence('machines', 'split'),
  );
  if (sc) card.querySelector('.menu-head')?.after(el('button', { type: 'button', class: 'day-score', onclick: () => showScore(date) },
    el('span', { class: 'ds-label' }, '採点'), el('strong', {}, `${sc.total}`), el('small', {}, '点'), el('span', { class: 'ds-word' }, sc.word)));
}



// ---------- 今日の種目の編集（≡ を動かして順番、≡ を押して変更、左にすべらせて削除） ----------
// その場ですぐ反映し、まず「その日だけ」の変更にする。画面の上に出る知らせから「次回からも」「元に戻す」を選べる
// 記録したセットには触らない
let toastTimer = null;
let gestureAt = 0; // 指で動かし終えた時刻（直後に届く「押した」を無視するため）
const justGestured = () => Date.now() - gestureAt < 400;
const dayWord = () => ((dateInput.value || today()) === today() ? '今日' : 'この日');
const itemsNow = () => (currentMenu()?.items || []).map((it) => ({ exercise: it.exercise, sets: it.sets, ...(it.ownReps ? { reps: it.ownReps } : {}), ...(it.extra ? { extra: true } : {}), ...(it.top ? { top: true } : {}), ...(it.auto ? { auto: true } : {}) }));

function dropMenuEdit(date) {
  if (state.menu.edits?.[date]) delete state.menu.edits[date];
}

function hideToast() { clearTimeout(toastTimer); $('#edit-toast').classList.add('hidden'); }
function showToast(text, ...actions) {
  $('#edit-toast').replaceChildren(el('span', {}, text), ...actions.filter(Boolean).map(([label, fn]) =>
    el('button', { type: 'button', onclick: () => { hideToast(); fn(); } }, label)));
  $('#edit-toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 10000);
}

// 名前の書き方だけが違う同じ種目が見つかったら、まとめるかを聞く（答えるまで出しておく）
function askSameExercise() {
  const hit = $('#edit-toast').classList.contains('hidden') && state.profile.onboarded && sameExercise(state);
  if (!hit) return;
  const { from, to, key } = hit;
  showToast(`「${from}」と「${to}」は同じ種目ですか？`,
    ['別の種目', () => { state.notSame = [...state.notSame, key]; save(); askSameExercise(); }],
    ['同じ。まとめる', () => {
      const before = JSON.stringify(state);
      untracked(() => renameExercise(state, from, to));
      const merged = JSON.parse(JSON.stringify(state.workouts));
      // 前にまとめた名前も、今回残した名前につなぐ
      Object.keys(state.aliases).forEach((k) => { if (state.aliases[k] === from) state.aliases[k] = to; });
      state.aliases[from] = to;
      if ($('#exercise-select').value === from) { $('#exercise-select').value = to; combo.input.value = to; }
      save();
      refreshAll();
      showToast(`「${to}」にまとめました`, ['元に戻す', () => {
        const sync = state.sync;
        // まとめたあとに記録したセットは残す
        const now = state.workouts;
        untracked(() => { state = normalize(JSON.parse(before)); state.workouts = mergeWorkouts(merged, now, state.workouts); });
        state.sync = sync;
        state.notSame = [...state.notSame, key];
        save();
        refreshAll();
      }]);
    }]);
  clearTimeout(toastTimer);
}

// その日の種目を items にする。op は何をしたか（「次回からも」を押したとき、同じことだけを元のメニューにも行う）
function editMenu(items, text, op) {
  const m = currentMenu();
  const date = dateInput.value || today();
  const before = JSON.stringify(state.menu);
  const undo = ['元に戻す', () => { state.menu = JSON.parse(before); save(); afterMenuEdit(); }];
  // 種目を変えても「何の日か」が変わらないように、この日の番号を決めておく
  if (m.split === 'custom') state.menu.overrides = { ...state.menu.overrides, [date]: m.index };
  state.menu.edits = { ...state.menu.edits, [date]: { items, also: [...(state.menu.edits?.[date]?.also || []), ...(op.also ?? [])], gone: [...(state.menu.edits?.[date]?.gone || []), ...(op.from ? [op.from] : [])].filter((n) => !items.some((it) => it.exercise === n)), seen: (state.menu.extras?.[date]?.items || []).map((it) => it.exercise) } };
  save();
  try { localStorage.setItem(EDIT_HINT_KEY, '1'); } catch { /* 無視 */ }
  afterMenuEdit(op.type === 'replace' && $('#exercise-select').value === op.from ? op.item.exercise : null);
  const target = op.day ?? m.index; // 「次回からも」で変える日
  const always = m.split === 'custom' && !op.extra;
  showToast(`${dayWord()}だけ${text}`, always && ['次回からも', () => {
    applyToDay(target, op, date);
    save();
    afterMenuEdit();
    showToast(`次回からの「${m.days[target]}」も${text}`, undo);
  }], undo);
}

// 「次回からも」：元のメニューのその日に、今した変更だけを行う（その前の「今日だけ」の変更は入れない）
function applyToDay(index, op, date) {
  // index は種目が空の日を除いた番号なので、同じ数え方で元の日を探す
  const day = state.menu.custom.filter((d) => (d.items || []).some((it) => it.exercise))[index];
  if (!day) return;
  const { extra, ...item } = op.item || {};
  if (op.type === 'delete') {
    const rest = day.items.filter((it) => it.exercise !== op.from);
    if (rest.some((it) => it.exercise)) day.items = rest;
  } else if (op.type === 'replace') {
    const list = day.items.filter((it) => it.exercise !== item.exercise);
    const i = list.findIndex((it) => it.exercise === op.from);
    if (i >= 0) list[i] = item; else list.push(item);
    day.items = list;
  } else if (op.type === 'add') {
    if (!day.items.some((it) => it.exercise === item.exercise)) day.items.push(item);
  } else if (op.type === 'move') {
    // 両方にある種目だけを、今日の順番に並べ替える
    const shared = op.order.map((n) => day.items.find((it) => it.exercise === n)).filter(Boolean);
    day.items = day.items.map((it) => (shared.includes(it) ? null : it));
    day.items = day.items.map((it) => it || shared.shift());
  }
  // 元のメニューと同じになったら、その日だけの編集は要らない
  const edit = state.menu.edits?.[date];
  if (edit && !state.menu.extras?.[date] && edit.items.map((it) => it.exercise).join('|') === day.items.map((it) => it.exercise).join('|')) dropMenuEdit(date);
}

// 選んでいた種目を変えたときは、変えたあとの種目を選ぶ。消したときは、まだ終わっていない最初の種目にする
function afterMenuEdit(name) {
  const now = $('#exercise-select').value;
  const items = currentMenu()?.items || [];
  const next = name || (items.some((it) => it.exercise === now) ? now : nextMenuExercise() || now);
  if (next !== now) setExercise(next);
  renderExerciseOptions();
  renderLog({ keepInputs: true });
}

function deleteMenuItem(name) {
  const items = itemsNow();
  if (items.length <= 1) { showToast('最後の1つは消せません'); return; }
  const it = items.find((x) => x.exercise === name);
  editMenu(items.filter((x) => x !== it), `「${name}」を消しました`, { type: 'delete', from: name, extra: it.extra });
}
function moveMenuItem(from, to) {
  const items = itemsNow();
  if (from === to || to < 0 || to >= items.length) return;
  const [it] = items.splice(from, 1);
  items.splice(to, 0, it);
  editMenu(items, '順番を変えました', { type: 'move', order: items.map((x) => x.exercise), extra: it.extra });
}

// ---- 種目を選ぶ画面（name：変える種目。null のときは足す） ----
let picking = null;
function openPicker(name = null) {
  hideToast();
  picking = { name, muscle: name ? primaryOf(state.exercises.find((e) => e.name === name) || {}) : null };
  $('#me-title').textContent = name ? `「${name}」を変える` : '種目を足す';
  $('#me-search').value = '';
  $('#me-delete').classList.toggle('hidden', !name);
  $('#me-later').classList.toggle('hidden', !name || itemsNow().at(-1).exercise === name);
  $('#me-reset').classList.toggle('hidden', !!name || !state.menu.edits?.[dateInput.value || today()]);
  renderPicker();
  $('#menu-edit').classList.remove('hidden');
  $('#me-list').scrollTop = 0;
  $('#me-title').focus();
}
function closePicker() { $('#menu-edit').classList.add('hidden'); picking = null; }

function pickExercise(name) {
  const { name: from } = picking;
  closePicker();
  const items = itemsNow();
  const i = items.findIndex((x) => x.exercise === from);
  if (i >= 0) {
    const { reps, top, auto, ...rest } = items[i]; // トップセット方式は、元の種目だけのもの
    const r = swapReps(state, from, name, reps);
    items[i] = { ...rest, exercise: name, ...(r ? { reps: r } : {}) };
    editMenu(items, `「${name}」に変えました`, { type: 'replace', from, item: items[i], extra: items[i].extra });
  } else {
    const item = { exercise: name, sets: 3 };
    editMenu([...items, item], `「${name}」を足しました`, { type: 'add', item });
  }
}

// 胸の日に背中もやるときなど、ほかの日の種目をまとめて最後に足す（いつも、その日だけの変更）
function addDay(d) {
  closePicker();
  const add = d.items.map(({ exercise, sets, reps, top }) => ({ exercise, sets: sets || 3, ...(reps ? { reps } : {}), ...(top ? { top } : {}), extra: true }));
  // 先に記録していて自動で出ていた種目も、足した日の種目として扱う
  const inDay = new Set((customDays(state)[d.index]?.items || []).map((it) => it.exercise));
  const now0 = itemsNow().map((it) => { if (inDay.has(it.exercise)) delete it.auto; return it; });
  editMenu([...now0, ...add], `「${d.name}」を足しました`, { type: 'day', extra: true, also: d.index == null ? [] : [d.index] });
  // 今の種目がもう終わっていたら、足した種目に進む
  const date = dateInput.value || today();
  const now = $('#exercise-select').value;
  if (doneSets(date, now) >= (plannedSetsFor(now) || 0)) { const next = nextMenuExercise(); if (next) setExercise(next); }
}

// 今日の一覧から抜けている種目を、1回押すだけで戻せるようにする
function addMissing({ day, inMenu, ...item }) {
  const items = itemsNow();
  const order = (customDays(state)[day]?.items || []).map((it) => it.exercise);
  const extra = day !== currentMenu().index;
  // 元の順番に入れる：同じ日の種目で、これより前にあるもののすぐ後ろ。なければその日の先頭、それもなければ最後
  const pos = order.indexOf(item.exercise);
  const prev = order.slice(0, pos < 0 ? order.length : pos).reverse().find((n) => items.some((it) => it.exercise === n));
  const next = items.findIndex((it) => order.includes(it.exercise));
  const at = prev ? items.findIndex((it) => it.exercise === prev) + 1 : next >= 0 ? next : items.length;
  items.splice(at, 0, { ...item, ...(extra ? { extra: true } : {}) });
  editMenu(items, `「${item.exercise}」を足しました`, { type: 'add', item, day, extra: inMenu });
}
function missingRow() {
  const list = missingItems(state, dateInput.value || today());
  return list.length ? [el('div', { class: 'missing' }, el('p', { class: 'hint' }, '入っていない種目（押すと足す）'),
    ...list.map((it) => el('button', { type: 'button', onclick: () => addMissing(it) }, `＋ ${it.exercise}`)))] : [];
}

function renderPicker() {
  const q = $('#me-search').value.trim();
  const used = new Set(itemsNow().map((x) => x.exercise));
  const found = exerciseMatches(q).filter((ex) => !used.has(ex.name));
  const row = (label, onclick, meta = '') => el('li', {}, el('button', { type: 'button', onclick }, el('span', { class: 'opt-name' }, label), el('span', { class: 'opt-meta' }, meta)));
  // その種目に変えたときの、今日の1セット目の目標（記録がなければ器具の種類）
  const menu = currentMenu();
  const old = itemsNow().find((x) => x.exercise === picking.name);
  const exRow = (ex) => {
    const reps = old ? swapReps(state, picking.name, ex.name, old.reps) : null;
    const goal = setPlan(state, ex.name, dateInput.value || today(), old?.sets || 3, reps, menu?.split === 'custom' ? menu.index : null)?.sets[0];
    const li = row(ex.name, () => pickExercise(ex.name), [TYPE_LABEL[ex.type] || (ex.custom ? '自分で追加' : ''), goal ? '' : '記録なし'].filter(Boolean).join('・'));
    if (goal) li.querySelector('.opt-meta').append(el('b', { class: 'opt-goal' }, `${weightText(goal.weight)}×${goal.reps}回`));
    return li;
  };
  const best = q || !picking.name ? [] : substitutes(state, picking.name, used);
  // 変えるときは、同じ部位の種目を先に出す
  const groups = new Map(picking.muscle ? [[picking.muscle, []]] : []);
  found.filter((ex) => !best.includes(ex)).forEach((ex) => {
    const m = primaryOf(ex) || '';
    if (!groups.has(m)) groups.set(m, []);
    groups.get(m).push(ex);
  });
  const rows = [...groups].filter(([, list]) => list.length).flatMap(([m, list]) => [
    el('li', { class: 'me-group' }, MUSCLES[m] || 'その他'),
    ...list.map(exRow),
  ]);
  if (best.length) rows.unshift(el('li', { class: 'me-group' }, '代わりにおすすめ（右は今日の目標）'), ...best.map(exRow));
  const others = q || picking.name ? [] : otherDays(state, dateInput.value || today());
  if (others.length) {
    rows.unshift(el('li', { class: 'me-group' }, 'ほかの日をまとめて足す'), ...others.map((d) => {
      const li = row(`＋ ${d.name}`, () => addDay(d), d.items.map((it) => it.exercise).join('、'));
      li.classList.add('me-day');
      return li;
    }));
  }
  if (q && !exerciseMatches(q).some((e) => norm(e.name) === norm(q))) {
    rows.push(row(`＋「${q}」を新しく追加`, () => {
      // 新しい種目は、鍛える部位を選んでから加える
      $('#me-list').replaceChildren(el('li', { class: 'me-group' }, `「${q}」で主に鍛える部位は？`),
        ...Object.entries(MUSCLES).map(([m, label]) => row(label, () => {
          state.exercises.push({ name: q, muscles: { [m]: 1 }, custom: true });
          pickExercise(q);
        })));
      $('#me-list').scrollTop = 0;
    }));
  }
  $('#me-list').replaceChildren(...(rows.length ? rows : [el('li', { class: 'me-group' }, 'もうメニューに入っています')]));
}

// ---- 「痛い」：その種目を休みにして、負担が軽めの種目を出す ----
const restText = (name) => {
  const p = state.pain[name];
  return p ? `お休み中（${PAIN_PARTS[p.part]}）${p.since ? `${Math.max(1, daysBetween(p.since, today()) + 1)}日目` : ''}` : '';
};
const howTo = (name) => el('a', { class: 'how-to', href: howToUrl(name), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${name}の動きを YouTube で見る` }, '動きを見る');
let paining = null;
function renderPain(name) {
  const p = state.pain[name];
  document.querySelectorAll('.pain-btn').forEach((b) => {
    b.textContent = p ? restText(name) : '痛い';
    b.classList.toggle('on', !!p);
    b.classList.toggle('hidden', !name);
  });
  document.querySelectorAll('.how-link').forEach((a) => { a.href = howToUrl(name); a.classList.toggle('hidden', !name); });
  const gap = name ? daysSince(state, name, dateInput.value || today()) : null;
  document.querySelectorAll('.gap-days').forEach((x) => { x.textContent = gap ? `前回から${gap}日` : ''; });
  document.querySelectorAll('.pain-ask').forEach((box) => {
    box.replaceChildren(...painAsk(name));
    box.classList.toggle('feeling', !!box.querySelector('.feel'));
  });
}
function openPain() {
  hideToast();
  paining = $('#exercise-select').value;
  if (!paining) return;
  renderPainSheet();
  $('#pain').classList.remove('hidden');
  $('#pain-title').focus();
}
function closePain() { $('#pain').classList.add('hidden'); paining = null; }
function renderPainSheet() {
  const name = paining, p = state.pain[name];
  $('#pain-title').textContent = p ? `「${name}」はお休み中` : 'どこが痛い？';
  if (!p) {
    $('#pain-body').replaceChildren(
      el('div', { class: 'pain-parts' }, ...Object.entries(PAIN_PARTS).map(([part, label]) => el('button', { type: 'button', onclick: () => {
        state.pain[name] = { part, since: today() };
        delete state.painTry[name];
        if (state.painOk[name]) state.painOk[name] = state.painOk[name].filter((x) => x !== part);
        offerDrop(null);
        save();
        renderLog();
        renderPainSheet();
      } }, label))),
      el('p', { class: 'hint' }, '胸の痛み・息苦しさ・冷や汗があるときは、すぐにやめて救急に連絡してください。'));
    return;
  }
  const used = new Set((currentMenu()?.items || []).map((x) => x.exercise));
  const list = painSubstitutes(state, name, p.part, used);
  $('#pain-body').replaceChildren(
    el('p', {}, '治るまで、この種目は重さも回数も増やしません。'),
    ...(list.length ? [
      el('p', { class: 'me-group' }, `代わりに試す候補（${PAIN_PARTS[p.part]}の負担が軽め）`),
      ...list.map((ex) => el('div', { class: 'try-row' },
        el('span', { class: 'try-name' }, ex.name, (state.painOk[ex.name] || []).includes(p.part) ? el('small', {}, '前に試して痛みなし') : null),
        howTo(ex.name),
        el('button', { type: 'button', onclick: () => painSwap(name, ex.name, p.part) }, 'これにする'))),
      el('p', { class: 'hint' }, 'ふだんの6割くらいの重さから試し、少しでも痛ければやめましょう。痛まないとは限りません。'),
    ] : [el('p', { class: 'hint' }, '負担が軽めの代わりは見つかりませんでした。今日は休むのがおすすめです。')]),
    el('button', { type: 'button', class: 'primary', onclick: () => painSkip(name) }, '今日は休んで、次の種目へ'),
    el('button', { type: 'button', onclick: () => painDone(name) }, 'もう痛くない（軽めから再開）'),
    el('p', { class: 'hint' }, '力が入らない、しびれる、夜も痛い、腫れている、急に痛めた、のどれかがあれば、早めに整形外科で診てもらいましょう。1〜2週間たっても良くならないときも受診してください。'));
}
function painSwap(from, to, part) {
  closePain();
  if (!(state.painOk[to] || []).includes(part)) state.painTry[to] = { part, since: today() };
  const items = currentMenu() ? itemsNow() : [];
  const i = items.findIndex((x) => x.exercise === from);
  if (i < 0) { save(); setExercise(to); return; }
  const { reps, top, auto, ...rest } = items[i];
  const r = swapReps(state, from, to, reps);
  items[i] = { ...rest, exercise: to, ...(r ? { reps: r } : {}) };
  editMenu(items, `「${to}」に変えました`, { type: 'replace', from, item: items[i], extra: items[i].extra });
}
function painSkip(name) {
  closePain();
  const items = currentMenu() ? itemsNow() : [];
  if (items.length > 1 && items.some((x) => x.exercise === name)) deleteMenuItem(name);
  else showToast('今日はここまでにしましょう');
}
function painDone(name) {
  const { part } = state.pain[name];
  delete state.pain[name];
  state.painTry[name] = { part, since: today() };
  closePain();
  save();
  renderLog();
  showToast(`「${name}」を軽めの重さから再開します`);
}
// 休んで14日たったら、受診をすすめる（「まだ痛い」と答えたら、7日後にもう一度）
function restNotice() {
  const part = soreParts(state).find((p) => restDays(state, p) >= 14
    && !Object.values(state.pain).some((x) => x.part === p && x.asked && daysBetween(x.asked, today()) < 7));
  if (!part) return [];
  const answer = (hurt) => {
    Object.values(state.pain).forEach((x) => { if (x.part === part) x.asked = today(); });
    save();
    renderLog({ keepInputs: true });
    showToast(hurt ? '早めに整形外科で診てもらいましょう。それまでは休ませてください' : '「お休み中」を押して、1種目ずつ軽めから再開しましょう');
  };
  return [el('p', {}, `${PAIN_PARTS[part]}を休んで${restDays(state, part)}日目です。まだ痛いなら、整形外科で診てもらいましょう。`), el('div', { class: 'row' },
    el('button', { type: 'button', onclick: () => answer(false) }, 'もう痛くない'), el('button', { type: 'button', onclick: () => answer(true) }, 'まだ痛い'))];
}
// はじめての人：セットのたびに重さの感じを1回押してもらい、次の重さを決める
const FEELS = { light: ['軽い', 'あと5回以上'], ok: ['ちょうどいい', 'あと2〜3回'], heavy: ['重い', 'もう無理'] };
const FEEL_RIR = { light: 5, ok: 2, heavy: 0 };
function noviceAsk() {
  const p = state.profile;
  if (!p.novice) return [];
  const date = dateInput.value || today();
  const set = workSets(state.workouts[date]).at(-1);
  if (set && !set.feel && set.side !== '右') {
    return [el('p', {}, `「${set.exercise}」の重さはどうでしたか？`), el('div', { class: 'row feel' }, ...Object.entries(FEELS).map(([k, [label, sub]]) =>
      el('button', { type: 'button', onclick: () => {
        untracked(() => { set.feel = k; set.rir = FEEL_RIR[k]; });
        save();
        renderLog();
      } }, label, el('small', {}, sub))))];
  }
  if (trainedDays() < (p.noviceUntil || 12)) return [];
  return [el('p', {}, `${trainedDays()}日分の記録がたまりました。前回の記録から目標を出す、ふつうの案内に切り替えますか？`), el('div', { class: 'row' },
    el('button', { type: 'button', onclick: () => { setNovice(false); save(); refreshAll(); showToast('切り替えました。設定でいつでも戻せます'); } }, '切り替える'),
    el('button', { type: 'button', onclick: () => { p.noviceUntil = trainedDays() + 6; save(); renderLog({ keepInputs: true }); } }, 'まだこのまま'))];
}
// 試した種目が終わったら、痛みが出たかを聞く
function painAsk(current) {
  const date = dateInput.value || today();
  const hit = Object.entries(state.painTry).find(([n, t]) => {
    const done = Object.keys(state.workouts).some((d) => d >= t.since && d < date && workSets(state.workouts[d]).some((s) => s.exercise === n));
    const now = doneSets(date, n);
    return done || (now > 0 && (n !== current || now >= (plannedSetsFor(n) || 1)));
  });
  if (!hit) { const rest = restNotice(); return rest.length ? rest : noviceAsk(); }
  const [name, { part }] = hit;
  const answer = (hurt) => {
    delete state.painTry[name];
    if (hurt) state.pain[name] = { part, since: today() };
    else state.painOk[name] = [...new Set([...(state.painOk[name] || []), part])];
    save();
    renderLog({ keepInputs: true });
    showToast(hurt ? `「${name}」もお休み中にしました。今日は${PAIN_PARTS[part]}を休ませましょう` : `「${name}」は痛みなし、と覚えました`);
  };
  return [el('p', {}, `「${name}」で${PAIN_PARTS[part]}の痛みは出ましたか？`), el('div', { class: 'row' },
    el('button', { type: 'button', onclick: () => answer(false) }, '出なかった'), el('button', { type: 'button', onclick: () => answer(true) }, '出た'))];
}
document.querySelectorAll('.pain-btn').forEach((b) => b.addEventListener('click', openPain));
// ---- 「ここ直してほしい」を送る ----
const SG_LABEL = { new: '送信済み', adopted: '採用されました', declined: '今回は見送り' };
async function openSuggest() {
  $('#sg-msg').textContent = '';
  $('#suggest').classList.remove('hidden');
  $('#sg-title').focus();
  $('#sg-form').classList.toggle('hidden', !user);
  $('#sg-login').classList.toggle('hidden', !!user);
  $('#sg-list').replaceChildren();
  if (user) await renderSuggestions();
}
async function renderSuggestions() {
  try {
    const list = await cloud.mySuggestions();
    $('#sg-list').replaceChildren(...(list.length ? [el('h3', {}, 'これまでに送ったもの')] : []), ...list.map((x) => el('p', { class: 'sg-item' }, el('span', { class: `badge ${x.status}` }, SG_LABEL[x.status] || ''), ` ${x.body}`,
      x.status === 'adopted' ? el('small', { class: 'hint' }, '有料プランが始まったら、1か月無料になります') : null)));
  } catch { /* 電波がないときは一覧を出さない */ }
}
const closeSuggest = () => $('#suggest').classList.add('hidden');
$('#sg-open').addEventListener('click', openSuggest);
$('#sg-close').addEventListener('click', closeSuggest);
$('#suggest').addEventListener('click', (e) => { if (e.target.id === 'suggest') closeSuggest(); });
$('#suggest').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSuggest(); });
$('#sg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = $('#sg-text').value.trim();
  if (!body) return;
  $('#sg-send').disabled = true;
  try {
    await cloud.sendSuggestion(body);
    $('#sg-text').value = '';
    $('#sg-msg').textContent = '送りました。ありがとうございます。';
    await renderSuggestions();
  } catch (err) {
    $('#sg-msg').textContent = /too many/.test(err?.message || '') ? '1日に送れるのは5件までです。明日また送ってください。' : '送れませんでした。電波のよいところで、もう一度押してください。';
  }
  $('#sg-send').disabled = false;
});
$('#pain-close').addEventListener('click', closePain);
$('#pain').addEventListener('click', (e) => { if (e.target.id === 'pain') closePain(); });
$('#pain').addEventListener('keydown', (e) => { if (e.key === 'Escape') closePain(); });

// ---- おすすめの種目：動きを見て、そのまま今日のメニューに足す ----
function tryRow(name) {
  const inMenu = (currentMenu()?.items || []).some((x) => x.exercise === name);
  return el('div', { class: 'try-row' }, el('span', { class: 'try-name' }, name), howTo(name),
    el('button', { type: 'button', disabled: inMenu, onclick: () => addTry(name) }, inMenu ? '追加済み' : '＋ 足す'));
}
function addTry(name) {
  if (!currentMenu()) { setExercise(name); showTab('log'); return; }
  const item = { exercise: name, sets: 3 };
  editMenu([...itemsNow(), item], `「${name}」を足しました`, { type: 'add', item });
  renderers.analysis();
}
// 写真を見て自分で選んだ「気になる部位」。やった量と合わせて、次にすることを1つ出す
function lookCard(rows) {
  const list = rows.filter((r) => (state.profile.focus || []).includes(r.muscle));
  if (!list.length) return null;
  return el('div', { class: 'card', id: 'look-card' }, el('h2', {}, '伸ばしたい部位'),
    ...list.map((r) => {
      const label = MUSCLES[r.muscle];
      if (soreMuscle(state, r.muscle)) return el('div', { class: 'look' }, el('strong', {}, label), el('p', { class: 'hint' }, '痛い場所に近いので、増やすのは治ってからにしましょう。'));
      if (!r.target) return el('div', { class: 'look' }, el('strong', {}, label), el('p', { class: 'hint' }, '設定で「避けたい部位」になっています。'));
      const short = r.sets < r.target.lo;
      const ex = suggestExercises(state, r.muscle, 2, !short);
      return el('div', { class: 'look' }, el('strong', {}, `${label}：${short ? '量が足りないかもしれません' : '量は足りています'}`),
        el('p', { class: 'hint' }, short ? `直近7日で ${r.sets} セット（目安 ${r.target.lo}〜${r.target.hi}）。次のどちらかを足してみましょう。`
          : `直近7日で ${r.sets} セット（目安 ${r.target.lo}〜${r.target.hi}）。増やすより、種目を1つ変えて試しましょう。`),
        ...ex.map(tryRow));
    }),
    el('a', { class: 'hint', href: 'photo.html' }, '写真を見て選び直す'));
}

$('#me-search').addEventListener('input', renderPicker);
$('#me-delete').addEventListener('click', () => { const { name } = picking; closePicker(); deleteMenuItem(name); });
// 器具が空くのを待つ：最後に回して、まだ終わっていない次の種目に進む
$('#me-later').addEventListener('click', () => {
  const { name } = picking;
  closePicker();
  const items = itemsNow();
  moveMenuItem(items.findIndex((x) => x.exercise === name), items.length - 1);
  const next = nextMenuExercise();
  if ($('#exercise-select').value === name && next) setExercise(next);
});
$('#me-reset').addEventListener('click', () => { closePicker(); dropMenuEdit(dateInput.value || today()); save(); afterMenuEdit(); });
$('#me-cancel').addEventListener('click', closePicker);
$('#menu-edit').addEventListener('click', (e) => { if (e.target.id === 'menu-edit') closePicker(); });
$('#menu-edit').addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });
$('#fc-add').addEventListener('click', () => openPicker());

// ---- 指で動かす ----
const EDIT_HINT_KEY = 'will-edit-hint';
const showEditHint = () => { try { return localStorage.getItem(EDIT_HINT_KEY) !== '1'; } catch { return true; } };
const EDIT_HINT = '≡ を上下に動かすと順番、押すと変更。種目を左にすべらせると削除。';

// ≡：上下に動かすと並べ替え、押すと変更。キーボードは ↑↓ で並べ替え
function dragHandle(name, i) {
  const btn = el('button', {
    type: 'button', class: 'drag', 'aria-label': `${name}を変える・並べ替える（上下キーで移動）`,
    onclick: () => { if (!justGestured()) openPicker(name); },
    onkeydown: (e) => {
      const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      const id = btn.closest('ul').id;
      moveMenuItem(i, i + d);
      const list = id ? $(`#${id}`) : $('#menu-card .menu-list');
      list?.children[Math.max(0, Math.min(list.children.length - 1, i + d))]?.querySelector('.drag')?.focus();
    },
  }, icon('grip'));
  btn.addEventListener('pointerdown', (down) => {
    if (down.button) return;
    const li = btn.closest('li');
    const rows = [...li.parentElement.children];
    const scroller = li.closest('.focus') || document.scrollingElement;
    const boxes = rows.map((r) => r.getBoundingClientRect());
    const gap = rows.length > 1 ? boxes[1].top - boxes[0].bottom : 0;
    const startScroll = scroller.scrollTop;
    let y = down.clientY, to = i, moving = false, raf = 0;
    try { btn.setPointerCapture(down.pointerId); } catch { /* 無視 */ }
    const place = () => {
      // 画面の端まで動かしたら、画面も送る
      const edge = y < 90 ? -8 : y > innerHeight - 110 ? 8 : 0;
      if (edge) scroller.scrollTop += edge;
      const lo = boxes[0].top - boxes[i].top, hi = boxes.at(-1).bottom - boxes[i].bottom;
      const dy = Math.max(lo, Math.min(hi, y - down.clientY + scroller.scrollTop - startScroll));
      const top = boxes[i].top + dy, bottom = boxes[i].bottom + dy;
      to = i;
      while (to < rows.length - 1 && bottom > (boxes[to + 1].top + boxes[to + 1].bottom) / 2) to++;
      while (to > 0 && to <= i && top < (boxes[to - 1].top + boxes[to - 1].bottom) / 2) to--;
      rows.forEach((r, k) => {
        const shift = k > i && k <= to ? -1 : k < i && k >= to ? 1 : 0;
        r.style.transform = k === i ? `translateY(${dy}px)` : shift ? `translateY(${shift * (boxes[i].height + gap)}px)` : '';
      });
      raf = requestAnimationFrame(place);
    };
    const move = (e) => {
      y = e.clientY;
      if (!moving && Math.abs(y - down.clientY) > 5) {
        moving = true;
        li.parentElement.classList.add('sorting');
        li.classList.add('dragging');
        navigator.vibrate?.(10);
        place();
      }
    };
    const end = (e) => {
      cancelAnimationFrame(raf);
      ['pointermove', 'pointerup', 'pointercancel'].forEach((t, k) => btn.removeEventListener(t, [move, end, end][k]));
      if (!moving) return;
      gestureAt = Date.now();
      li.parentElement?.classList.remove('sorting');
      li.classList.remove('dragging');
      rows.forEach((r) => { r.style.transform = ''; });
      if (e.type === 'pointerup') moveMenuItem(i, to);
    };
    btn.addEventListener('pointermove', move);
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
  });
  return btn;
}

// 左にすべらせて削除（縦に動かしたときは、ふつうに画面を送る）
function swipeToDelete(li, name) {
  li.classList.add('swipe');
  li.addEventListener('pointerdown', (down) => {
    if (down.button || down.target.closest('.drag')) return;
    let dx = 0, on = false;
    const move = (e) => {
      const x = e.clientX - down.clientX;
      if (!on && x < -12 && Math.abs(x) > Math.abs(e.clientY - down.clientY) * 1.5) {
        on = true;
        try { li.setPointerCapture(down.pointerId); } catch { /* 無視 */ }
      }
      if (!on) return;
      dx = Math.min(0, Math.max(-160, x));
      li.style.setProperty('--sx', `${dx}px`);
      li.classList.toggle('will-delete', dx < -90);
    };
    const end = (e) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (!on) return;
      gestureAt = Date.now();
      li.style.removeProperty('--sx');
      li.classList.remove('will-delete');
      if (e.type === 'pointerup' && dx < -90) deleteMenuItem(name);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  });
  // すべらせた直後の「押した」で、種目が選ばれないようにする
  li.addEventListener('click', (e) => { if (justGestured()) { e.preventDefault(); e.stopPropagation(); } }, true);
  return li;
}

// −／＋ボタン（重量は 20kg 未満なら 1kg 刻み）
document.querySelectorAll('.step').forEach((b) => b.addEventListener('click', () => {
  const input = $(`#${b.dataset.target}`);
  const cur = parseFloat(input.value) || 0;
  let delta = Number(b.dataset.delta);
  if (b.dataset.target === 'weight' && (cur < 20 || (cur === 20 && delta < 0))) delta = Math.sign(delta);
  const min = b.dataset.target === 'reps' ? 1 : 0;
  input.value = Math.max(min, round1(cur + delta));
}));

// 余力のボタン
document.querySelectorAll('#rir-chips button').forEach((b) => b.addEventListener('click', () => {
  const v = $('#rir').value === b.dataset.v ? '' : b.dataset.v;
  $('#rir').value = v;
  document.querySelectorAll('#rir-chips button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
}));

// ---------- 今日のセットの計画・アップ・左右 ----------
let side = '右';

// その日に終えた本番のセット数（アップは数えず、左右別の種目は左まで終えて1セット）
function doneSets(date, name) {
  return workSets(state.workouts[date]).filter((x) => x.exercise === name && x.side !== '右').length;
}

function currentExercise() {
  return state.exercises.find((e) => e.name === $('#exercise-select').value) || { name: $('#exercise-select').value, muscles: {} };
}

function plannedSetsFor(name) {
  return currentMenu()?.items.find((i) => i.exercise === name)?.sets || null;
}

// 自分で決めたメニューで回数を決めた種目だけ、その回数を使う
function plannedRepsFor(name) {
  const m = currentMenu();
  return m?.items.find((i) => i.exercise === name)?.ownReps || null;
}

let gradeRef = null; // 今のセットの「前回の同じセット」と「今日の目標」（セットの評価に使う）
function setSide(v) {
  side = v;
  document.querySelectorAll('#sides button').forEach((b) => b.classList.toggle('on', b.dataset.side === v));
}
document.querySelectorAll('#sides button').forEach((b) => b.addEventListener('click', () => setSide(b.dataset.side)));

// 前回の記録から今日の各セットの重量・回数を決め、今やるセットを入力欄に入れる
function renderSuggestion({ keepInputs = false } = {}) {
  const name = $('#exercise-select').value;
  const date = dateInput.value || today();
  const ex = currentExercise();
  const box = $('#suggestion');
  const planned = plannedSetsFor(name);
  const menu = currentMenu();
  const plan = setPlan(state, name, date, planned, plannedRepsFor(name), menu?.split === 'custom' ? menu.index : null);
  const done = doneSets(date, name);
  // 今日のセットの結果で、残りのセットを見直す
  const todaySets = workSets(state.workouts[date]).filter((x) => x.exercise === name);
  const adj = adjustPlan(state, plan, todaySets, plannedRepsFor(name));
  if (adj) plan.sets = adj.sets; else useToday(plan, todaySets);
  const doneShown = todaySets.filter((x) => x.side !== '右');

  // 左右別の種目
  $('#sides').classList.toggle('hidden', !ex.sides);
  if (!ex.sides) setSide('右');

  if (plan) {
    const ci = Math.min(done, plan.sets.length - 1);
    const cur = plan.sets[ci];
    gradeRef = { prev: plan.last?.[ci] || null, goal: plan.first ? null : cur };
    if (!keepInputs || done < plan.sets.length) {
      // 右を終えて左をやるところ：右でやった重さと回数をそのまま入れる
      const lastSet = todaySets.at(-1);
      const right = lastSet?.side === '右' ? lastSet : null;
      $('#weight').value = right?.weight ?? cur.weight;
      // 1セット目と、予定で重さを下げるセットは前回の同じセットの回数。2セット目からは、今日の直前のセットに合わせた回数
      const follow = adj || (lastSet && lastSet.weight === cur.weight);
      $('#reps').value = right?.reps ?? (follow ? cur.reps : plan.last?.[ci]?.reps ?? cur.reps);
    }
    const lastTxt = plan.last.map((x) => `${x.weight === 0 ? '自重' : x.weight}×${x.reps}${Number.isFinite(x.rir) ? `(余力${x.rir})` : ''}`).join('、');
    box.replaceChildren(
      el('div', { class: 'label' }, icon('sparkles'), '今日の目標（漸進性過負荷）'),
      el('ol', { class: 'plan-sets' }, ...plan.sets.map((p, i) =>
        el('li', { class: i < done ? 'done' : i === done ? 'now' : '' },
          el('span', { class: 'ps-no' }, `${i + 1}`),
          el('span', { class: 'ps-main' }, i < done && doneShown[i] ? `${weightText(doneShown[i].weight)} × ${doneShown[i].reps}回` : `${weightText(p.weight)} × ${p.reps}回`)))),
      el('div', { class: 'prev' }, plan.first ? '' : plan.date ? `前回 ${plan.date.slice(5).replace('-', '/')}：${lastTxt}` : `最初に入れた最近の記録：${lastTxt}`),
      adj ? el('p', { class: 'adjust' }, icon('sparkles'), adj.note) : el('p', { class: 'hint' }, plan.reason),
    );
    box.classList.remove('hidden');
  } else {
    gradeRef = null;
    box.classList.add('hidden');
    // 初めての種目でも、2セット目からは直前のセットを入れておく
    if (!keepInputs) { $('#weight').value = todaySets.at(-1)?.weight ?? ''; $('#reps').value = todaySets.at(-1)?.reps ?? ''; }
  }

  // 最後のセットかどうか（予定のセット数に届くとき）
  const total = plan?.sets.length || planned;
  $('#last-set').checked = !!total && done + 1 >= total;

  // アップ：その日まだ本番をしていない種目で、本番の重さがわかるとき（本番の約60%）
  const work = parseFloat($('#weight').value);
  const warmedUp = (state.workouts[date] || []).some((x) => x.exercise === name);
  const showWarm = state.settings.warmup !== false && !warmedUp && work >= 20;
  $('#warmup').classList.toggle('hidden', !showWarm);
  if (showWarm) {
    const w = Math.round((work * 0.6) / 2.5) * 2.5;
    $('#warmup-text').textContent = `${w}kg × 10回`;
    $('#warmup').dataset.weight = w;
  }

  // 気をつけること・種目のメモ
  const tips = tipsFor(name);
  // 種目に合う道具（痛みで休んでいる種目には出さない）
  const gear = state.pain[name] ? [] : gearFor(name);
  $('#gear').classList.toggle('hidden', !gear.length);
  $('#gear-ad').classList.toggle('hidden', !hasAds);
  $('#gear-list').replaceChildren(...gear.map((g) => el('li', {}, el('div', {}, el('strong', {}, g.label), el('small', {}, g.why)),
    ...gearLinks(g.label).map((l) => el('a', { href: l.url, target: '_blank', rel: l.ad ? 'sponsored noopener' : 'noopener noreferrer', referrerpolicy: l.ad ? 'origin' : null, 'aria-label': `${g.label}を${l.shop}で見る` }, l.shop)))));
  $('#tips').classList.toggle('hidden', !tips);
  if (tips) {
    $('#tips-list').replaceChildren(...tips.map((t) => el('li', {}, t)));
    $('#tips').open = state.profile.experience === 'beginner' && done === 0;
  }
  $('#ex-note').value = state.exNotes[name] || '';
  renderPain(name);
  renderFocus();
}

$('#warmup-done').addEventListener('click', () => {
  const name = $('#exercise-select').value;
  const date = dateInput.value || today();
  const weight = Number($('#warmup').dataset.weight) || 0;
  (state.workouts[date] ||= []).push({ exercise: name, weight, reps: 10, warmup: true });
  save();
  renderLog({ keepInputs: true });
  startTimer(60, `${name}（アップ後）`);
});

let exNoteTimer = null;
$('#ex-note').addEventListener('input', (e) => {
  const name = $('#exercise-select').value;
  clearTimeout(exNoteTimer);
  exNoteTimer = setTimeout(() => {
    const v = e.target.value.trim();
    if (v) state.exNotes[name] = v; else delete state.exNotes[name];
    save();
  }, 400);
});

$('#add-set-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const weight = parseFloat($('#weight').value);
  const reps = parseInt($('#reps').value, 10);
  if (!(weight >= 0) || !(reps >= 1)) return;
  const rirRaw = $('#rir').value;
  const ex = currentExercise();
  const set = { exercise: ex.name, weight, reps };
  if (rirRaw !== '') set.rir = Number(rirRaw);
  const firstSide = !!ex.sides && side === '右';
  if (ex.sides) set.side = side;
  const last = $('#last-set').checked;
  const date = dateInput.value || today();
  // 追加する前の、この種目のベスト（推定1RM。アップは除く）
  const before = Object.values(state.workouts).flatMap(workSets).filter((s) => s.exercise === set.exercise);
  const prevBest = before.length ? Math.max(...before.map((s) => e1rm(s.weight, s.reps))) : null;
  const grade = gradeSet(set, gradeRef);
  // メニューの種目を記録したら、今日が何の日かを決めておく（あとで別の日の種目が増えても、メニューが入れ替わらないように）
  const m0 = currentMenu();
  if (m0?.split === 'custom' && state.menu.overrides?.[date] == null && m0.items.some((it) => !it.extra && it.exercise === set.exercise)) {
    state.menu.overrides = { ...state.menu.overrides, [date]: m0.index };
  }
  const fromOther = m0?.items.some((it) => !it.auto && it.exercise === set.exercise) ? null
    : otherDays(state, date).find((d) => d.index != null && d.items.some((it) => it.exercise === set.exercise));
  // 一覧から消した種目でも、あとから記録したら一覧に戻す
  const edit = state.menu.edits?.[date];
  if (edit?.gone) edit.gone = edit.gone.filter((n) => n !== set.exercise);
  (state.workouts[date] ||= []).push(set);
  lastLogged = { date, set };
  offerDrop(last ? { date, set, n: 0 } : null);
  showRepsRow(false);
  // 記録すると休憩タイマーが出てボタンの位置がずれるので、続けて触っても別のボタンを押さないようにする
  $('.fc-main').classList.add('locked');
  setTimeout(() => $('.fc-main').classList.remove('locked'), 600);
  save();
  if (ex.sides) setSide(firstSide ? '左' : '右');
  renderLog();
  animateAddedSet(set.exercise);
  const now = e1rm(weight, reps);
  if (prevBest != null && weight > 0 && now > prevBest + 0.05) {
    celebrate(set.exercise, round1(now), round1(now - prevBest));
  } else if (grade) showGrade(grade);
  // 別の日の種目を記録したら、その日の残りの種目も足せるようにする
  const rest = fromOther && otherDays(state, date).find((d) => d.index === fromOther.index);
  if (rest) showToast(`${rest.name}もやりますか？`, [`${rest.name}の種目を足す`, () => addDay(rest)]);
  if (allMenuDone(date)) setTimeout(() => showScore(date), 1200);
  // 最後のセットを終えたら、メニューの次の種目を選んでおく（休憩のあいだに準備できる）
  const nextEx = !firstSide && last ? nextMenuExercise(set.exercise) : null;
  if (nextEx) setExercise(nextEx);
  // 片側目のあとは1分、最後のセットのあとは種目間の1分30秒、それ以外は種目ごとの休憩
  if (firstSide) startTimer(60, `${ex.name}（反対側へ）`);
  else if (last) startTimer(90, nextEx ? `次：${nextEx}` : '種目間の休憩');
  else startTimer(setRest(ex.name, date), ex.name);
});

// セットのあとの休憩。トップセット方式の種目（ベンチなど）は、トップのあと5分・バックオフのあと3分30秒
function setRest(name, date) {
  const m = currentMenu();
  const item = m?.items.find((it) => it.exercise === name);
  if (item?.top) return workSets(state.workouts[date]).filter((x) => x.exercise === name).length <= 1 ? 300 : 210;
  return restFor(state, name);
}

// 追加したセットを光らせ、ボタンとセット数を少し動かす
function animateAddedSet(name) {
  const block = [...document.querySelectorAll('#day-log .exercise-block')].find((b) => b.dataset.name === name);
  block?.querySelector('.sets li:last-child')?.classList.add('just-added');
  block?.querySelector('.count')?.classList.add('bump');
  const btn = $('#add-set-form button[type=submit]');
  btn.classList.remove('flash');
  void btn.offsetWidth; // アニメーションをやり直す
  btn.classList.add('flash');
}

// 自己ベスト更新の知らせ（画面上部に控えめに出す）
let celebrateTimer = null;
function celebrate(name, value, diff) {
  const box = $('#celebrate');
  const close = () => { box.classList.add('hidden'); clearTimeout(celebrateTimer); };
  box.replaceChildren(
    el('span', { class: 'pb-icon' }, icon('trophy')),
    el('div', { class: 'pb-text' },
      el('strong', {}, '自己ベスト更新'),
      el('span', {}, `${name}　推定1RM ${value}kg（+${diff}kg）`),
    ),
  );
  box.classList.remove('hidden');
  box.onclick = close;
  if (navigator.vibrate) navigator.vibrate(80);
  clearTimeout(celebrateTimer);
  celebrateTimer = setTimeout(close, 4000);
}

// ---------- セットの評価と、その日の採点 ----------
// 1セットの評価：前回の同じセット（推定1RMで比べる）と、今日の目標回数で決める
function setPoint(s, prev, goal) {
  const hitGoal = !!goal && s.reps >= goal.reps && s.weight >= goal.weight;
  const now = e1rm(s.weight || 0, s.reps), was = prev ? e1rm(prev.weight || 0, prev.reps) : null;
  const diff = was == null ? 0 : now - was;
  // 自重の種目は推定1RMが0になるので、回数で比べる
  const better = was == null ? false : (s.weight || prev.weight) ? diff > 0.05 : s.reps > prev.reps;
  const same = was == null ? true : (s.weight || prev.weight) ? Math.abs(diff) <= 0.05 : s.reps === prev.reps;
  return { hitGoal, better, same, first: was == null };
}
function gradeSet(s, ref) {
  if (!ref) return null;
  const p = setPoint(s, ref.prev, ref.goal);
  if (p.hitGoal && p.better) return { word: 'PERFECT!', jp: '目標クリア＆前回超え', tone: 'top' };
  if (p.better) return { word: 'GREAT JOB!', jp: '前回より強くなっています', tone: 'good' };
  if (p.hitGoal) return { word: 'NICE!', jp: '目標クリア', tone: 'good' };
  if (p.same) return { word: 'KEEP PUSHING!', jp: '前回と同じ。次は1回多く', tone: 'mid' };
  return { word: 'PUSH HARDER!', jp: '前回より少ない。次は取り返そう', tone: 'low' };
}
function showGrade(g) {
  const box = $('#celebrate');
  const close = () => { box.classList.add('hidden'); clearTimeout(celebrateTimer); };
  box.replaceChildren(
    el('span', { class: `grade-word grade-${g.tone}` }, g.word),
    el('div', { class: 'pb-text' }, el('span', {}, g.jp)),
  );
  box.classList.remove('hidden');
  box.onclick = close;
  clearTimeout(celebrateTimer);
  celebrateTimer = setTimeout(close, 3000);
}
function allMenuDone(date) {
  const m = currentMenu();
  return !!m && m.items.every((it) => it.auto || doneSets(date, it.exercise) >= it.sets);
}
// その日の採点（100点満点）
//   やり切り 40点：予定のセットをどれだけやったか
//   前回超え 40点：前回の同じセットより 強い=1、同じ=0.6、弱い=0.2
//   目標達成 20点：目標の回数に届いたセットの割合
function dayScore(date) {
  const m = currentMenu();
  if (!m) return null;
  let planned = 0, done = 0, prog = 0, progN = 0, goalHit = 0, goalN = 0;
  m.items.forEach((it) => {
    const plan = setPlan(state, it.exercise, date, it.sets, plannedRepsFor(it.exercise), m.split === 'custom' ? m.index : null);
    const sets = workSets(state.workouts[date]).filter((x) => x.exercise === it.exercise);
    planned += it.auto ? Math.min(doneSets(date, it.exercise), it.sets) : it.sets;
    done += Math.min(doneSets(date, it.exercise), it.sets);
    ['右', '左', undefined].forEach((sd) => {
      const mine = sets.filter((x) => (sd === undefined ? !x.side : x.side === sd));
      mine.forEach((s, i) => {
        const p = setPoint(s, plan?.last?.[i] || null, plan?.sets?.[i] || null);
        if (!p.first) { prog += p.better ? 1 : p.same ? 0.6 : 0.2; progN++; }
        if (plan?.sets?.[i]) { goalHit += p.hitGoal ? 1 : 0; goalN++; }
      });
    });
  });
  if (!done) return null;
  const parts = {
    finish: Math.round(40 * done / planned),
    progress: Math.round(40 * (progN ? prog / progN : 1)),
    goal: Math.round(20 * (goalN ? goalHit / goalN : 1)),
  };
  const total = parts.finish + parts.progress + parts.goal;
  const word = total >= 90 ? 'OUTSTANDING!' : total >= 75 ? 'GREAT JOB!' : total >= 60 ? 'GOOD WORK!' : 'PUSH HARDER NEXT TIME!';
  return { total, parts, word };
}
function showScore(date) {
  const sc = dayScore(date);
  if (!sc) return;
  const box = $('#celebrate');
  const close = () => { box.classList.add('hidden'); clearTimeout(celebrateTimer); };
  box.replaceChildren(
    el('span', { class: 'grade-score' }, `${sc.total}`, el('small', {}, '点')),
    el('div', { class: 'pb-text' },
      el('strong', { class: 'grade-word-inline' }, sc.word),
      el('span', { class: 'wrap' }, `やり切り${sc.parts.finish}/40・前回超え${sc.parts.progress}/40・目標${sc.parts.goal}/20`)),
  );
  box.classList.remove('hidden');
  box.onclick = close;
  clearTimeout(celebrateTimer);
  celebrateTimer = setTimeout(close, 8000);
}

function deleteSet(date, index, ask = false) {
  const [set] = state.workouts[date].splice(index, 1);
  if (!state.workouts[date].length) delete state.workouts[date];
  save();
  renderLog({ keepInputs: true });
  if (ask) showToast(`${setText(set)} を消しました`, ['元に戻す', () => { restoreSets([{ date, set }], index); }]);
}

function groupByExercise(sets) {
  const groups = new Map();
  sets.forEach((s, i) => {
    if (!groups.has(s.exercise)) groups.set(s.exercise, []);
    groups.get(s.exercise).push({ ...s, index: i });
  });
  return groups;
}

// セットの番号。左右別の種目は「右→左」で1セットなので、右と左に同じ番号を付ける
function setNumber(list, n) {
  return list.filter((x, i) => i < n && !x.warmup && !x.drop && x.side !== '右').length + 1;
}

// 重さの表示。0kg は自重の種目なので「自重」と出す
const weightText = (w) => (w === 0 ? '自重' : `${w}kg`);
const weightNodes = (w) => (w === 0 ? ['自重'] : [`${w}`, el('small', {}, ' kg')]);

function renderLog({ keepInputs = false } = {}) {
  const date = dateInput.value || today();
  renderDateNav();
  const t = targetsFor(state.profile);
  $('#rir-target').textContent = `目安（${GOALS[state.profile.goal].short}）：${t.reps[0]}〜${t.reps[1]}回やって、あと${t.rir[0]}〜${t.rir[1]}回できるくらいの重さ`;

  const sets = state.workouts[date] || [];
  const container = $('#day-log');
  if (!sets.length) {
    container.replaceChildren(el('div', { class: 'card' }, illustration('barbell', 'この日の記録はまだありません', '種目を選んで「記録して休憩スタート」を押しましょう')));
  } else {
    container.replaceChildren(...[...groupByExercise(sets)].map(([name, list]) =>
      el('div', { class: 'card exercise-block', 'data-name': name },
        el('h3', {}, name, el('span', { class: 'count' }, `${list.filter((x) => !x.warmup && !x.drop && x.side !== '右').length}セット`)),
        el('ul', { class: 'sets' }, ...list.map((s, n) =>
          el('li', { class: s.warmup ? 'warm' : '' },
            el('span', { class: 'no' }, s.warmup ? 'W' : s.drop ? '↓' : String(setNumber(list, n))),
            el('span', { class: 'main' }, ...weightNodes(s.weight), ` × ${s.reps}`, el('small', {}, ' 回'),
              s.warmup ? el('small', { class: 'tag' }, 'アップ') : null, s.drop ? el('small', { class: 'tag' }, 'ドロップ') : null, s.side ? el('small', { class: 'tag' }, s.side) : null),
            Number.isFinite(s.rir) ? el('span', { class: 'rir' }, `余力${s.rir}`) : el('span'),
            el('button', { class: 'del', type: 'button', 'aria-label': `${n + 1}セット目を削除`, onclick: () => deleteSet(date, s.index, true) }, '×'),
          ),
        )),
      ),
    ));
  }

  const cond = state.conditions[date];
  document.querySelectorAll('#condition button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === cond));

  const info = $('#cycle-info');
  const day = state.profile.cycle ? cycleDay(state.periods, date) : null;
  info.classList.toggle('hidden', !day);
  if (day) info.textContent = `生理周期 ${day}日目`;

  // セットを追加した直後は、入力した重量・回数をそのまま残す（次のセットも同じことが多いため）
  renderSuggestion({ keepInputs });
  renderStreak();
  renderCardio(date);
  $('#day-note').value = state.notes[date] || '';
  renderMenu();
}

document.querySelectorAll('#condition button').forEach((b) => b.addEventListener('click', () => {
  const date = dateInput.value || today();
  const v = Number(b.dataset.v);
  if (state.conditions[date] === v) delete state.conditions[date];
  else state.conditions[date] = v;
  save();
  renderLog({ keepInputs: true });
}));

// ---------- 有酸素 ----------
const CARDIO_TYPES = ['ラン', 'ウォーキング', 'バイク', 'その他'];
$('#cardio-type').replaceChildren(...CARDIO_TYPES.map((t) => el('option', { value: t }, t)));

const cardioText = (c) => [c.type, c.km != null ? `${c.km}km` : null, c.min != null ? `${c.min}分` : null].filter(Boolean).join(' ');

function renderCardio(date) {
  const list = state.cardio[date] || [];
  $('#cardio-list').replaceChildren(...list.map((c, i) =>
    el('li', {},
      el('span', { class: 'no' }, String(i + 1)),
      el('span', { class: 'main' }, c.type,
        c.km != null ? [` ${c.km}`, el('small', {}, ' km')] : null,
        c.min != null ? [` ${c.min}`, el('small', {}, ' 分')] : null),
      el('span'),
      el('button', { class: 'del', type: 'button', 'aria-label': `${c.type}の記録を削除`, onclick: () => deleteCardio(date, i) }, '×'),
    )));
}

function deleteCardio(date, i) {
  state.cardio[date].splice(i, 1);
  if (!state.cardio[date].length) delete state.cardio[date];
  save();
  renderCardio(date);
}

$('#cardio-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const km = parseFloat($('#cardio-km').value);
  const min = parseInt($('#cardio-min').value, 10);
  if (!(km > 0) && !(min > 0)) return;
  const entry = { type: $('#cardio-type').value };
  if (km > 0) entry.km = km;
  if (min > 0) entry.min = min;
  const date = dateInput.value || today();
  (state.cardio[date] ||= []).push(entry);
  $('#cardio-km').value = '';
  $('#cardio-min').value = '';
  save();
  renderCardio(date);
});

// ---------- 休憩タイマー ----------
const DIAL_C = 2 * Math.PI * 90;
const T = { running: false, endAt: 0, total: 0, remaining: 0, warned: false, tick: null, label: '休憩' };
let audio = null, wakeLock = null;
$('#dial-ring').style.strokeDasharray = DIAL_C;

const fmtSec = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// 音：一度タップすると使えるようになる（iPhone は無音を一度鳴らす）
// 「音をオンにしますか」とは聞かない。戻ってきたときに自動で再開を試し、だめなら次に画面のどこかを触ったときに直す
let audioStale = false; // アプリを離れたあと、音が止まったままか
function ensureAudio() {
  if (audio && audioStale && audio.state !== 'running') { audio.close().catch(() => {}); audio = null; } // 止まったままの音は作り直す（iPhone 対策）
  audioStale = false;
  if (!audio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) { try { audio = new AC(); } catch { audio = null; } }
  }
  if (audio && audio.state !== 'running') audio.resume().catch(() => {});
  if (audio && customGo.blob && !customGo.buffer) customBuffer(); // 選んだ音を先に読み込んでおく
  if (audio) {
    try {
      const b = audio.createBuffer(1, 1, 22050), src = audio.createBufferSource();
      src.buffer = b; src.connect(audio.destination); src.start(0);
    } catch { /* 無視 */ }
  }
}
function soundReady() { return !!audio && audio.state === 'running'; }
['pointerdown', 'touchend', 'keydown'].forEach((t) => document.addEventListener(t, () => { if (state.settings.sound) ensureAudio(); }, { passive: true }));

// ---- トレーニング向けの音（WebAudio で作る。音の素材ファイルは使わない） ----
// すべての音をコンプレッサーに通して、スマホのスピーカーでも太く・大きく聞こえるようにする
let sfxBus = null, noiseBuf = null;
function bus() {
  if (!audio) return null;
  if (!sfxBus || sfxBus.context !== audio) {
    const c = audio.createDynamicsCompressor();
    c.threshold.value = -18; c.knee.value = 6; c.ratio.value = 6; c.attack.value = 0.002; c.release.value = 0.15;
    const g = audio.createGain(); g.gain.value = 1.4;
    c.connect(g); g.connect(audio.destination);
    sfxBus = c;
    noiseBuf = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return sfxBus;
}
function canPlay() { return !!audio && state.settings.sound && !!bus(); }
// キック（「ドン」）
function kick(when = 0, gain = 1) {
  if (!canPlay()) return;
  const t = audio.currentTime + when;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(160, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  o.connect(g); g.connect(sfxBus);
  o.start(t); o.stop(t + 0.42);
}
// ノイズ（スネア・シンバル・上がっていく「シュー」）
function noise(when, dur, type, freq, gain, freqEnd) {
  if (!canPlay()) return;
  const t = audio.currentTime + when;
  const src = audio.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = audio.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  const g = audio.createGain();
  if (freqEnd) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.95); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.03); }
  else { g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
  src.connect(f); f.connect(g); g.connect(sfxBus);
  src.start(t); src.stop(t + dur + 0.05);
}
function snare(when = 0, gain = 0.6) {
  noise(when, 0.18, 'bandpass', 1800, gain);
  if (!canPlay()) return;
  const t = audio.currentTime + when;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
  g.gain.setValueAtTime(gain * 0.6, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.12);
}
function crash(when = 0, gain = 0.35) { noise(when, 1.4, 'highpass', 5000, gain); }
// ブラス風の和音（のこぎり波を何本も重ね、フィルターを開いて「パァーン」と鳴らす）
function brass(freqs, dur, when = 0, gain = 0.12) {
  if (!canPlay()) return;
  const t = audio.currentTime + when;
  const f = audio.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
  f.frequency.setValueAtTime(500, t);
  f.frequency.exponentialRampToValueAtTime(4200, t + 0.06);
  f.frequency.exponentialRampToValueAtTime(1600, t + Math.max(0.1, dur));
  const g = audio.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.setValueAtTime(gain, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  f.connect(g); g.connect(sfxBus);
  freqs.forEach((hz) => [-9, 0, 9].forEach((dt) => {
    const o = audio.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = hz; o.detune.value = dt;
    o.connect(f); o.start(t); o.stop(t + dur + 0.02);
  }));
}
// 音の高さ（A2 = 110Hz を基準に半音いくつ上か）
const hz = (n) => 110 * Math.pow(2, n / 12);
// 残り20秒：「シュワーッ」と上がっていく音＋ドッ・ドン（そろそろ準備）
function soundReady20() {
  noise(0, 0.9, 'bandpass', 400, 0.35, 6000);
  brass([hz(0), hz(7)], 0.9, 0, 0.05);
  kick(0.95, 0.9); snare(0.95, 0.5);
  brass([hz(12), hz(19), hz(24)], 0.25, 0.95, 0.1);
}
// 残り3・2・1秒：太鼓とブラスで、1回ごとに音が上がっていく
function soundTick(n) {
  const step = { 3: 0, 2: 4, 1: 7 }[n] ?? 0;
  kick(0, 1); snare(0, n === 1 ? 0.7 : 0.45);
  brass([hz(12 + step), hz(19 + step)], 0.22, 0, n === 1 ? 0.12 : 0.09);
}
// 休憩終了：ダダダッ・ジャーン！（スネアの連打のあと、シンバルとファンファーレ）
function soundGo() {
  [0, 0.08, 0.16].forEach((w, i) => snare(w, 0.4 + i * 0.1));
  kick(0.26, 1.1); crash(0.26, 0.4);
  brass([hz(0), hz(12), hz(16), hz(19), hz(24)], 0.18, 0.26, 0.13);
  kick(0.48, 0.9);
  brass([hz(0), hz(12), hz(16), hz(19), hz(24)], 0.12, 0.48, 0.12);
  kick(0.66, 1.1); crash(0.66, 0.45);
  brass([hz(-5), hz(7), hz(12), hz(16), hz(19), hz(24)], 1.3, 0.66, 0.15);
}

// ---- 自分で選んだ休憩終了の音。ファイルはこの端末の中（IndexedDB）だけに保存し、サーバーには送らない ----
let customGo = { blob: null, name: '', buffer: null };
function soundDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('will-sound', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function soundDbDo(mode, fn) {
  const db = await soundDb();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', mode); const q = fn(tx.objectStore('files'));
    tx.oncomplete = () => res(q?.result ?? null); tx.onerror = () => rej(tx.error);
  });
}
function renderCustomSound() {
  const n = $('#custom-sound-name'); if (!n) return;
  n.textContent = `休憩終了の音：${customGo.blob ? customGo.name : 'いつもの音'}`;
  $('#custom-sound-reset').classList.toggle('hidden', !customGo.blob);
}
async function loadCustomSound() {
  try { const r = await soundDbDo('readonly', (s) => s.get('go')); if (r?.blob) customGo = { blob: r.blob, name: r.name || '選んだ音', buffer: null }; } catch { /* 無視 */ }
  renderCustomSound();
}
async function customBuffer() {
  if (!customGo.blob || !audio) return null;
  if (!customGo.buffer) {
    try {
      const ab = await customGo.blob.arrayBuffer();
      customGo.buffer = await new Promise((res, rej) => audio.decodeAudioData(ab, res, rej));
    } catch { customGo.buffer = null; }
  }
  return customGo.buffer;
}
// 休憩終了の音：選んだ音があればそれを、なければいつもの音を鳴らす
async function playGo() {
  if (!audio || !state.settings.sound) return;
  if (customGo.blob) {
    const buf = await customBuffer();
    if (buf) {
      const src = audio.createBufferSource(); src.buffer = buf;
      src.connect(audio.destination); src.start();
      return;
    }
    try { await new Audio(URL.createObjectURL(customGo.blob)).play(); return; } catch { /* いつもの音にする */ }
  }
  soundGo();
}
loadCustomSound();
$('#custom-sound-pick').addEventListener('click', () => $('#custom-sound').click());
$('#custom-sound').addEventListener('change', async (e) => {
  const f = e.target.files?.[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 15 * 1024 * 1024) { alert('ファイルが大きすぎます（15MBまで）'); return; }
  ensureAudio();
  customGo = { blob: f, name: f.name, buffer: null };
  if (audio && !(await customBuffer())) {
    customGo = { blob: null, name: '', buffer: null };
    alert('この音は読み込めませんでした。別のファイルを選んでください');
    renderCustomSound(); return;
  }
  try { await soundDbDo('readwrite', (s) => s.put({ blob: f, name: f.name }, 'go')); } catch { alert('保存できませんでした'); }
  renderCustomSound();
  playGo();
});
$('#custom-sound-reset').addEventListener('click', async () => {
  customGo = { blob: null, name: '', buffer: null };
  try { await soundDbDo('readwrite', (s) => s.delete('go')); } catch { /* 無視 */ }
  renderCustomSound();
});

function vibrate(pattern) {
  if (state.settings.vibe && navigator.vibrate) { try { navigator.vibrate(pattern); } catch { /* 無視 */ } }
}
function requestWake() {
  navigator.wakeLock?.request?.('screen').then((l) => { wakeLock = l; }).catch(() => {});
}
function releaseWake() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

// タイマーの状態を端末に残す（iPhone でほかのアプリから戻ると、ページが読み込み直されて消えることがあるため）
const TIMER_KEY = 'will-timer';
function saveTimer() {
  try {
    if ($('#timer').classList.contains('hidden')) localStorage.removeItem(TIMER_KEY);
    else localStorage.setItem(TIMER_KEY, JSON.stringify({ running: T.running, endAt: T.endAt, total: T.total, remaining: T.remaining, label: T.label }));
  } catch { /* 無視 */ }
}
function restoreTimer() {
  let t = null;
  try { t = JSON.parse(localStorage.getItem(TIMER_KEY) || 'null'); } catch { t = null; }
  if (!t || !(t.total > 0)) return;
  T.total = t.total; T.label = t.label || '休憩';
  if (t.running) {
    const left = (t.endAt - Date.now()) / 1000;
    // 終わってから10分以上たっていたら出さない
    if (left < -600) { try { localStorage.removeItem(TIMER_KEY); } catch { /* 無視 */ } return; }
    if (left > 0) {
      T.endAt = t.endAt; T.remaining = left; T.running = true;
      T.warned = left <= 20; T.ticked = null;
      clearInterval(T.tick); T.tick = setInterval(timerLoop, 200);
      requestWake();
    } else { T.running = false; T.remaining = 0; }
  } else { T.running = false; T.remaining = Math.max(0, t.remaining || 0); }
  renderTimer();
}
// ---- 裏側での通知：アプリを閉じている間は時計が止まるので、終わる時刻をサーバーに預けて知らせてもらう ----
const BG_KEY = 'will-bg-alarm'; // この端末の通知の登録（端末ごとの設定なので、記録とは別にしまう）
const bgSub = () => { try { return JSON.parse(localStorage.getItem(BG_KEY) || 'null'); } catch { return null; } };
let alarmWant = null, alarmSent = null, alarmBusy = false;
function syncAlarm() {
  const left = (T.endAt - Date.now()) / 1000;
  // アプリを開いたまま終わるときは、いつもの音だけにする（終わる6秒前に、預けた通知を取り消す）
  const on = T.running && bgSub() && user && left > (document.visibilityState === 'visible' ? 6 : 0);
  const want = on ? `${Math.round(T.endAt)}|${T.label}` : null;
  if (want === alarmWant) return;
  alarmWant = want;
  sendAlarm();
}
async function sendAlarm() {
  if (alarmBusy || !user) return;
  alarmBusy = true;
  // 送っている間に変わったら、最後の状態まで送り直す
  while (alarmSent !== alarmWant) {
    const want = alarmWant;
    try {
      if (want) await cloud.setAlarm(user.id, Number(want.split('|')[0]), want.slice(want.indexOf('|') + 1), bgSub());
      else await cloud.clearAlarm(user.id);
    } catch { /* 電波がないときなど。次にタイマーを動かしたときにまた送る */ }
    alarmSent = want;
  }
  alarmBusy = false;
}
document.addEventListener('visibilitychange', () => {
  syncAlarm();
  if (document.visibilityState === 'visible') navigator.serviceWorker?.ready.then((r) => r.getNotifications({ tag: 'rest' })).then((l) => l.forEach((n) => n.close())).catch(() => {});
});

const bytesOf = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function enableBgAlarm() {
  if (!('PushManager' in window) || !('Notification' in window)) throw new Error('iPhone では、共有ボタン →「ホーム画面に追加」で入れたアイコンから開いたときだけ使えます。');
  if (!user) throw new Error('先に、下の「アカウント」で始めてください（終わる時刻をサーバーに預けるため）。');
  // 許可の確認は、押した直後でないと出せないので最初に聞く
  if (await Notification.requestPermission() !== 'granted') throw new Error('通知が許可されていません。スマホの設定 → 通知 → WILL でオンにしてください。');
  let key;
  try { key = await cloud.alarmKey(); } catch { throw new Error('通知のサーバーにつながりませんでした。サーバーの準備がまだか、電波の問題です。'); }
  const reg = await navigator.serviceWorker.ready;
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(key) });
  localStorage.setItem(BG_KEY, JSON.stringify(sub));
}
async function disableBgAlarm() {
  localStorage.removeItem(BG_KEY);
  syncAlarm();
  await (await (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription())?.unsubscribe();
}
$('#opt-bg').addEventListener('change', async (e) => {
  const box = e.target, msg = $('#bg-msg');
  box.disabled = true;
  msg.textContent = '';
  try {
    if (box.checked) { await enableBgAlarm(); msg.textContent = 'オンにしました。「通知を試す」を押して、すぐ画面を消してみてください。'; } else await disableBgAlarm();
  } catch (err) { box.checked = !!bgSub(); msg.textContent = err.message; }
  box.disabled = false;
  $('#bg-test').classList.toggle('hidden', !bgSub());
});
$('#bg-test').addEventListener('click', () => {
  startTimer(20, '通知のテスト');
  $('#bg-msg').textContent = '20秒後に届きます。今すぐ画面を消すか、別のアプリに切り替えてください。';
});

function renderTimer() {
  syncAlarm();
  saveTimer.pending || queueMicrotask(() => { saveTimer.pending = false; saveTimer(); });
  saveTimer.pending = true;
  const box = $('#timer');
  const finished = !T.running && T.remaining <= 0;
  $('#timer-display').textContent = fmtSec(T.remaining);
  $('#timer-label').textContent = T.label;
  const frac = T.total > 0 ? Math.max(0, T.remaining) / T.total : 0;
  $('#dial-ring').style.strokeDashoffset = DIAL_C * (1 - frac);
  $('#dial').classList.toggle('finished', finished);
  $('#timer-banner').classList.toggle('hidden', !finished);
  $('#timer-toggle').textContent = T.running ? '一時停止' : finished ? 'もう一度' : '再開';
  document.title = T.running ? `${fmtSec(T.remaining)} WILL` : 'WILL | 科学で鍛える筋トレ記録';
  box.classList.remove('hidden');
  renderFocusTimer();
}

function timerLoop() {
  T.remaining = (T.endAt - Date.now()) / 1000;
  if (state.settings.warn && !T.warned && T.remaining <= 20 && T.remaining > 0) {
    T.warned = true; soundReady20(); vibrate(80);
  }
  // 最後の3秒はカウントダウン
  const sec = Math.ceil(T.remaining);
  if (T.remaining > 0 && sec <= 3 && T.ticked !== sec) { T.ticked = sec; soundTick(sec); vibrate(30); }
  if (T.remaining <= 0) { finishTimer(); return; }
  renderTimer();
}

function startTimer(sec, label = '休憩') {
  if (typeof sec === 'number') { T.total = sec; T.remaining = sec; T.label = label; }
  if (!(T.total > 0)) return;
  if (T.remaining <= 0) T.remaining = T.total;
  if (state.settings.sound) ensureAudio();
  T.endAt = Date.now() + T.remaining * 1000;
  T.warned = T.remaining <= 20; T.ticked = null;
  T.running = true;
  clearInterval(T.tick);
  T.tick = setInterval(timerLoop, 200);
  requestWake();
  renderTimer();
  if (!focusOpen()) $('#timer').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function pauseTimer() {
  T.running = false;
  clearInterval(T.tick);
  T.remaining = Math.max(0, (T.endAt - Date.now()) / 1000);
  releaseWake();
  renderTimer();
}

function finishTimer() {
  T.running = false;
  clearInterval(T.tick);
  T.remaining = 0;
  playGo();
  vibrate([300, 150, 300, 150, 500]);
  releaseWake();
  renderTimer();
}

function adjustTimer(delta) {
  if (T.running) {
    T.endAt += delta * 1000;
    T.total = Math.max(T.total + delta, 1);
    T.remaining = (T.endAt - Date.now()) / 1000;
    T.warned = T.remaining <= 20; T.ticked = null;
    if (T.remaining <= 0) { finishTimer(); return; }
  } else {
    T.remaining = Math.max(0, T.remaining + delta);
    T.total = Math.max(T.total + delta, 15);
    if (T.remaining > T.total) T.total = T.remaining;
  }
  renderTimer();
}

function stopTimer() {
  T.running = false;
  syncAlarm();
  clearInterval(T.tick);
  releaseWake();
  $('#timer').classList.add('hidden');
  document.title = 'WILL | 科学で鍛える筋トレ記録';
  saveTimer();
  renderFocusTimer();
}

// ---------- トレーニング中の画面 ----------
// 今の種目・今のセットだけを大きく出す。入力と記録は、ふだんの記録フォームをそのまま使う
let lastLogged = null; // 直前に記録したセット（押しまちがえたときに取り消すため）

// 記録のボタン。大きく出ている回数（前回の回数など）のまま押せば記録、
// 違う回数だったときは、左右にすべらせて合わせて離すと記録（小さなボタンを狙わなくてよいように）
let focusGoal = null;
const shownReps = () => parseInt($('#reps').value, 10) || focusGoal || 10;
function renderLogLabel(n = shownReps(), sub = '') {
  $('#fc-log').replaceChildren(
    el('span', { class: 'fl-arrow', 'aria-hidden': 'true' }, '‹'),
    el('span', { class: 'fl-main' },
      el('span', { class: 'fl-num' }, currentExercise().sides ? el('small', {}, `${side} `) : null, `${n}`, el('small', {}, '回')),
      el('span', { class: 'fl-sub' }, sub || '押すと記録・横にすべらせて回数を変える')),
    el('span', { class: 'fl-arrow', 'aria-hidden': 'true' }, '›'));
  $('#fc-log').setAttribute('aria-label', `${currentExercise().sides ? `${side}を` : ''}${n}回で記録して休憩`);
}
const SLIDE = 22; // 何 px すべらせたら1つ変わるか
// 横にすべらせて数を変える。start() で始めの状態を覚え、move(k, やめる位置か) を呼び、離したら end(k, やめるか)
function slidable(node, { start, move, end }) {
  node.addEventListener('pointerdown', (down) => {
    if (down.button) return;
    let on = false, k = 0;
    const away = (e) => Math.abs(e.clientY - down.clientY) > 90;
    const onMove = (e) => {
      const dx = e.clientX - down.clientX;
      if (!on && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(e.clientY - down.clientY)) {
        on = true;
        start();
        node.classList.add('sliding');
        try { node.setPointerCapture(down.pointerId); } catch { /* 無視 */ }
      }
      if (!on) return;
      e.preventDefault();
      const next = Math.round(dx / SLIDE);
      if (next !== k) navigator.vibrate?.(5);
      k = next;
      move(k, away(e));
    };
    const onEnd = (e) => {
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onEnd);
      removeEventListener('pointercancel', onEnd);
      if (!on) return;
      gestureAt = Date.now(); // 直後の「押した」を無視する
      node.classList.remove('sliding');
      end(k, e.type !== 'pointerup' || away(e));
    };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onEnd);
    addEventListener('pointercancel', onEnd);
  });
}
let slideBase = 0;
const repsAt = (k) => Math.max(1, slideBase + k);
slidable($('#fc-log'), {
  start: () => { slideBase = shownReps(); },
  move: (k, away) => renderLogLabel(repsAt(k), away ? '離すとやめる' : '離すと記録'),
  end: (k, cancel) => { if (!cancel) logReps(repsAt(k)); renderLogLabel(); },
});
// 重さ：数字を横にすべらせると、その器具の1段階ずつ変わる（ダンベル 2kg、バーベル 2.5kg など）。押すと数字で打てる
const weightStep = (w) => stepFor($('#exercise-select').value, w, currentExercise()) || 1;
function weightAt(k) {
  let w = slideBase;
  for (let i = 0; i < Math.abs(k); i++) w = Math.max(0, round1(w + Math.sign(k) * weightStep(w)));
  return w;
}
function setWeight(w) { $('#weight').value = w; $('#fc-weight').value = w; renderDropNext(); }
slidable($('#fc-weight-box'), {
  start: () => { slideBase = parseFloat($('#weight').value) || 0; $('#fc-weight').blur(); getSelection()?.removeAllRanges(); },
  move: (k) => setWeight(weightAt(k)),
  end: (k, cancel) => setWeight(cancel ? slideBase : weightAt(k)),
});
$('#fc-weight-box').addEventListener('click', (e) => { if (justGestured()) e.preventDefault(); });
$('#fc-type').addEventListener('click', () => { showRepsRow($('.fc-reps').classList.contains('hidden')); $('#fc-reps').focus(); });
const showRepsRow = (on) => $('.fc-reps').classList.toggle('hidden', !on);
let quickAt = 0;
function logReps(n) {
  // 続けて2回押してしまっても、2セット分は記録しない
  if (Date.now() - quickAt < 700) return;
  if ($('#weight').value === '') { $('#fc-weight').focus(); return; }
  quickAt = Date.now();
  $('#reps').value = n;
  $('#add-set-form').requestSubmit();
}
// ---------- ドロップセット（最後のセットのすぐあと、重さを約2割下げて続ける） ----------
const DROP_MAX = 2; // 続けて下げるのは2回まで
const DROP_MS = 90000; // 時間がたったら出さない（休んでからでは、ただの軽いセットになるため）
let dropOffer = null; // { date, set: もとになるセット, n: 何回下げたか, w, reps, before: ひとつ前の状態 }
let dropTimer = null;
function offerDrop(o) {
  clearTimeout(dropTimer);
  const d = o && o.n < DROP_MAX && state.settings.drop !== false ? dropFor(state, o.set.exercise, o.set.weight) : null;
  dropOffer = o && { ...o, w: d?.weight, reps: d?.reps };
  if (d) dropTimer = setTimeout(() => { dropOffer = null; renderDrop(); }, DROP_MS);
  renderDrop();
}
function renderDrop(reps = dropOffer?.reps, sub = '休まず限界まで。押すと記録・横にすべらせて回数') {
  const o = dropOffer;
  const ok = !!o?.w && o.date === (dateInput.value || today()) && !!state.workouts[o.date]?.includes(o.set);
  ['#drop-btn', '#fc-drop'].forEach((id) => {
    $(id).classList.toggle('hidden', !ok);
    if (!ok) return;
    $(id).replaceChildren(
      el('span', { class: 'drop-label' }, `ドロップ${o.n + 1}：${o.set.exercise}${o.set.side ? `（${o.set.side}）` : ''}`),
      el('strong', {}, `${o.w}kg × ${reps}回`), el('small', {}, sub));
  });
}
function logDrop(reps) {
  const o = dropOffer;
  if (!o?.w || Date.now() - quickAt < 700) return;
  quickAt = Date.now();
  const set = { exercise: o.set.exercise, weight: o.w, reps, drop: true, ...(o.set.side ? { side: o.set.side } : {}) };
  const list = state.workouts[o.date];
  list.splice(list.indexOf(o.set) + 1, 0, set);
  lastLogged = { date: o.date, set };
  save();
  renderLog({ keepInputs: true });
  offerDrop({ date: o.date, set, n: o.n + 1, before: o });
  startTimer(T.total || 90, T.label); // 休憩は、ドロップを終えたところから数え直す
}
['#drop-btn', '#fc-drop'].forEach((id) => {
  let base = 0;
  const at = (k) => Math.max(1, base + k);
  slidable($(id), {
    start: () => { base = dropOffer?.reps || 8; },
    move: (k, away) => renderDrop(at(k), away ? '離すとやめる' : '離すと記録'),
    end: (k, cancel) => { if (!cancel) logDrop(at(k)); else renderDrop(); },
  });
  $(id).addEventListener('click', () => { if (!justGestured()) logDrop(dropOffer?.reps); });
});
// 最後のセットの前に、このあと使う重さを知らせる（先に用意しておけるように）
function renderDropNext() {
  const d = $('#last-set').checked && state.settings.drop !== false
    ? dropFor(state, $('#exercise-select').value, parseFloat($('#weight').value)) : null;
  $('#fc-drop-next').classList.toggle('hidden', !d);
  if (d) $('#fc-drop-next').textContent = `最後のセット。すぐあとのドロップは ${d.weight}kg`;
}

function renderUndo() {
  const ok = lastLogged && lastLogged.date === (dateInput.value || today()) && state.workouts[lastLogged.date]?.includes(lastLogged.set);
  $('#fc-undo').classList.toggle('hidden', !ok);
  if (ok) {
    const s = lastLogged.set;
    $('#fc-undo').textContent = `取り消す：${s.exercise} ${s.drop ? 'ドロップ ' : ''}${s.side || ''}${weightText(s.weight)}×${s.reps}回`;
  }
}
function undoLast() {
  const { date, set } = lastLogged;
  const i = state.workouts[date]?.indexOf(set) ?? -1;
  const offer = set.drop && dropOffer?.before;
  lastLogged = null;
  offerDrop(offer || null);
  if (i < 0) return;
  deleteSet(date, i);
  // ドロップの取り消しは、その1つを消して直前に戻すだけ（休憩や次の種目はそのまま）
  if (set.drop) { lastLogged = { date, set: offer?.set || null }; renderUndo(); return; }
  stopTimer();
  setExercise(set.exercise);
  if (set.side) setSide(set.side);
  // 押しまちがえた回数だけ直せばよいように、重さは残す
  $('#weight').value = set.weight;
  renderFocus();
}
// はじめての種目は、予定のセットを終えたあとも、最初の目安ではなく今日使った重さを出す
function useToday(plan, sets) {
  const x = sets.at(-1);
  if (plan?.first && x && sets.filter((k) => k.side !== '右').length >= plan.sets.length) plan.sets = plan.sets.map(() => ({ weight: x.weight, reps: x.reps }));
}
const focusOpen = () => !$('#focus').classList.contains('hidden');
let focusOn = true; // 記録タブで大きいボタンの画面を出しているか（「くわしく」を押したあいだだけ false）
let focusScroll = 0;

// 記録タブは大きいボタンの画面が基本。右上の「くわしく」で日付や細かい入力の画面を開き、同じ場所の「記録に戻る」で戻る。
// 開き直したときは、いつも大きいボタンの画面から
function setFocusMode(on) {
  focusOn = on;
  syncFocus();
}
function syncFocus() {
  const tab = document.querySelector('.tabbar button.on')?.dataset.tab;
  const show = focusOn && tab === 'log';
  const box = $('#focus');
  if (focusOpen()) focusScroll = box.scrollTop;
  document.body.dataset.tab = tab;
  document.body.classList.toggle('focus-open', show);
  document.querySelectorAll('#log-view button').forEach((b) => {
    const on = (b.dataset.view === 'focus') === focusOn;
    b.classList.toggle('hidden', on);
  });
  if (show === focusOpen()) return;
  box.classList.toggle('hidden', !show);
  if (show) { renderFocus(); renderFocusTimer(); box.scrollTop = focusScroll; }
}
document.querySelectorAll('#log-view button').forEach((b) => b.addEventListener('click', () => {
  setFocusMode(b.dataset.view === 'focus');
  // 前の日の記録を見たあとは、今日に戻す（前の日に記録してしまわないように）
  if (focusOn && dateInput.value !== today()) { dateInput.value = today(); pickExerciseForDay(); renderLog(); }
}));
// 上の帯の高さ（ノッチや画面の幅で変わる）を CSS に渡す
new ResizeObserver(() => document.documentElement.style.setProperty('--topbar-h', `${$('.topbar').offsetHeight}px`)).observe($('.topbar'));

function renderFocus() {
  if (!focusOpen()) return;
  const name = $('#exercise-select').value;
  const date = dateInput.value || today();
  const ex = currentExercise();
  const menu = currentMenu();
  const planned = plannedSetsFor(name);
  const plan = setPlan(state, name, date, planned, plannedRepsFor(name), menu?.split === 'custom' ? menu.index : null);
  const done = doneSets(date, name);
  // ふだんの画面と同じく、今日のセットの結果で残りのセットを見直す
  const adj = adjustPlan(state, plan, workSets(state.workouts[date]).filter((x) => x.exercise === name), plannedRepsFor(name));
  if (adj) plan.sets = adj.sets; else useToday(plan, workSets(state.workouts[date]).filter((x) => x.exercise === name));
  const total = plan?.sets.length || planned || 0;

  renderPain(name);
  $('#fc-day').textContent = menu ? `今日：${menu.title}` : '';
  $('#fc-name').textContent = name || '種目を選んでください';
  $('#fc-setno').textContent = total ? `${Math.min(done + 1, total)}/${total}セット` : `${done + 1}セット目`;

  $('#fc-sides').classList.toggle('hidden', !ex.sides);
  document.querySelectorAll('#fc-sides button').forEach((b) => b.classList.toggle('on', b.dataset.side === side));

  // 前回の同じセットと今日の目標
  const i = Math.min(done, (plan?.sets.length || 1) - 1);
  const last = plan?.last?.[i];
  const goal = plan?.sets?.[i];
  // 前回と目標を大きく並べる。下に前回の全セットを出し、今のセットを目立たせる
  const prevAll = plan?.last || [];
  $('#fc-info').replaceChildren(
    el('div', { class: 'fc-cmp' },
      el('div', { class: 'fc-box prev' },
        el('span', { class: 'fc-box-label' }, last ? `前回の${i + 1}セット目` : '前回'),
        el('span', { class: 'fc-box-num' }, last ? `${last.reps}` : '−', last ? el('small', {}, '回') : null),
        el('span', { class: 'fc-box-sub' }, last ? weightText(last.weight) : '記録なし')),
      el('div', { class: 'fc-box goal' },
        el('span', { class: 'fc-box-label' }, '今日の目標'),
        el('span', { class: 'fc-box-num' }, goal ? `${goal.reps}` : '−', goal ? el('small', {}, '回〜') : null),
        el('span', { class: 'fc-box-sub' }, goal ? weightText(goal.weight) : ''))),
    ...(prevAll.length ? [el('div', { class: 'fc-prev-row' },
      el('span', { class: 'fc-prev-label' }, '前回'),
      ...prevAll.map((x, k) => el('span', { class: `fc-prev-set${k === i ? ' now' : ''}${k < done ? ' done' : ''}` },
        `${x.weight === 0 ? '' : `${x.weight}×`}${x.reps}`)))] : []),
    ...((state.profile.novice || plan?.first) && plan && !adj && !plan.eased ? [el('p', { class: 'fc-adj' }, plan.reason)] : []),
    ...(plan?.lightDay && !adj ? [el('p', { class: 'fc-adj' }, '前回は軽めの日と見て、その前を基準にしています')] : []),
    ...(plan?.eased && !adj ? [el('p', { class: 'fc-adj' }, state.pain[name] || state.painTry[name] ? '軽めで試します。痛ければやめましょう' : '痛みがあるので、増やしません')] : []),
    ...(adj && done < plan.sets.length ? [el('p', { class: 'fc-adj' }, adj.short || { up: '増えたので、目標も合わせました', down: '落ちてきたので、目標を上げていません', same: plan.eased ? '痛みがあるので、増やしません' : '直前のセットに合わせています' }[adj.dir])] : []),
  );

  // はじめての人には、フォームのポイントもこの画面に出す
  const tips = state.profile.novice ? tipsFor(name) : null;
  $('#fc-tips').classList.toggle('hidden', !tips);
  $('#fc-tips ul').replaceChildren(...(tips || []).map((t) => el('li', {}, t)));

  // アップ（ふだんの画面に出ているときだけ）
  const warm = !$('#warmup').classList.contains('hidden');
  $('#fc-warmup').classList.toggle('hidden', !warm);
  if (warm) $('#fc-warmup').textContent = `アップ ${$('#warmup-text').textContent} → 終わったら押す`;

  if (document.activeElement !== $('#fc-weight')) $('#fc-weight').value = $('#weight').value;
  if (document.activeElement !== $('#fc-reps')) $('#fc-reps').value = $('#reps').value;
  focusGoal = goal?.reps;
  renderDrop();
  renderDropNext();
  renderUndo();
  renderLogLabel();

  $('#fc-add').classList.toggle('hidden', !menu);
  $('#fc-hint').classList.toggle('hidden', !menu || !showEditHint());
  $('#fc-hint').textContent = EDIT_HINT;
  $('#fc-missing').replaceChildren(...missingRow());
  $('#fc-list').replaceChildren(...(menu?.items || []).map((it, k) => {
    const d = doneSets(date, it.exercise);
    const cls = it.exercise === name ? 'now' : d >= it.sets ? 'done' : '';
    return swipeToDelete(el('li', { class: cls },
      el('button', { type: 'button', onclick: () => setExercise(it.exercise) },
        el('span', {}, d >= it.sets ? '✓ ' : '', it.exercise, state.pain[it.exercise] ? el('small', { class: 'rest-tag' }, restText(it.exercise)) : null),
        el('span', { class: 'fc-count' }, `${d}/${it.sets}`)),
      dragHandle(it.exercise, k)), it.exercise);
  }));
}

const FC_C = 2 * Math.PI * 52;
function renderFocusTimer() {
  const box = $('#fc-timer');
  const shown = !$('#timer').classList.contains('hidden');
  box.classList.toggle('hidden', !shown);
  if (!shown) return;
  const finished = !T.running && T.remaining <= 0;
  box.classList.toggle('finished', finished);
  box.classList.toggle('paused', !T.running && !finished);
  $('#fc-t-time').textContent = finished ? '0:00' : fmtSec(T.remaining);
  $('#fc-t-state').textContent = finished ? '休憩終了' : T.running ? '休憩中' : '一時停止';
  $('#fc-t-label').textContent = finished ? '次のセットへ。押すと閉じます' : T.label;
  const frac = T.total > 0 ? Math.max(0, T.remaining) / T.total : 0;
  const ring = $('#fc-ring');
  ring.style.strokeDasharray = FC_C;
  ring.style.strokeDashoffset = FC_C * (1 - frac);
}

document.querySelectorAll('.fc-step').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.target === 'weight') {
    slideBase = parseFloat($('#weight').value) || 0;
    setWeight(weightAt(Math.sign(Number(b.dataset.delta))));
    return;
  }
  document.querySelector(`.step[data-target="${b.dataset.target}"][data-delta="${b.dataset.delta}"]`)?.click();
  renderFocus();
}));
document.querySelectorAll('#fc-sides button').forEach((b) => b.addEventListener('click', () => { setSide(b.dataset.side); renderFocus(); }));
$('#fc-warmup').addEventListener('click', () => $('#warmup-done').click());
// 数字を直接打ったときは、ふだんの入力欄にもそのまま入れる
['weight', 'reps'].forEach((k) => $(`#fc-${k}`).addEventListener('input', (e) => { $(`#${k}`).value = e.target.value; renderLogLabel(); renderDropNext(); }));
$('#fc-log').addEventListener('click', () => { if (!justGestured()) logReps(shownReps()); });
$('#fc-undo').addEventListener('click', undoLast);
$('#fc-dial').addEventListener('click', () => {
  if (T.running) pauseTimer();
  else if (T.remaining > 0) startTimer();
  else stopTimer();
});
$('#fc-t-minus').addEventListener('click', () => adjustTimer(-15));
$('#fc-t-plus').addEventListener('click', () => adjustTimer(15));
$('#fc-t-close').addEventListener('click', stopTimer);
$('#fc-copy').addEventListener('click', () => copyToday());

$('#timer-toggle').addEventListener('click', () => (T.running ? pauseTimer() : startTimer()));
$('#timer-plus').addEventListener('click', () => adjustTimer(15));
$('#timer-minus').addEventListener('click', () => adjustTimer(-15));
$('#timer-stop').addEventListener('click', stopTimer);
$('#dial').addEventListener('click', () => { if (!T.running && T.remaining <= 0) stopTimer(); });
// 設定：音を試す（残り20秒 → 3・2・1 → 終了の順に鳴らす）
$('#sound-test').addEventListener('click', () => {
  ensureAudio();
  if (!state.settings.sound) { alert('「音」がオフになっています'); return; }
  soundReady20();
  [3, 2, 1].forEach((n, i) => setTimeout(() => soundTick(n), 1800 + i * 1000));
  setTimeout(playGo, 4800);
});

// アプリに戻ってきたとき：時間を合わせ直し、音も何も聞かずに再開する
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (T.running) { requestWake(); timerLoop(); }
  if (!audio || !state.settings.sound || soundReady()) return;
  audio.resume().catch(() => {});
  setTimeout(() => { audioStale = !!audio && !soundReady(); }, 300);
});

// ---------- 続けている日数・メモ ----------
function renderStreak() {
  const days = Object.keys(state.workouts).filter((d) => workSets(state.workouts[d]).length);
  const monday = (iso) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d); return addDays(iso, -((x.getDay() + 6) % 7)); };
  const weeks = new Set(days.map(monday));
  const thisMon = monday(today());
  let streak = 0;
  let w = weeks.has(thisMon) ? thisMon : addDays(thisMon, -7);
  while (weeks.has(w)) { streak++; w = addDays(w, -7); }
  const thisWeek = days.filter((d) => monday(d) === thisMon).length;
  $('#streak').replaceChildren(
    el('span', {}, '今週 ', el('b', {}, String(thisWeek)), '日'),
    el('span', {}, '連続 ', el('b', {}, String(streak)), '週'),
    el('span', {}, '通算 ', el('b', {}, String(days.length)), '日'),
  );
}

let dayNoteTimer = null;
$('#day-note').addEventListener('input', (e) => {
  const date = dateInput.value || today();
  clearTimeout(dayNoteTimer);
  dayNoteTimer = setTimeout(() => {
    const v = e.target.value.trim();
    if (v) state.notes[date] = e.target.value; else delete state.notes[date];
    save();
    $('#day-note-saved').textContent = '保存しました';
    setTimeout(() => { $('#day-note-saved').textContent = ''; }, 1500);
  }, 500);
});


// ---------- 分析 ----------
function tile(label, value, sub, cls = '') {
  return el('div', { class: `tile ${cls}` },
    el('div', { class: 't-label' }, label),
    el('div', { class: 't-value' }, ...(Array.isArray(value) ? value : [value])),
    sub ? el('div', { class: 't-sub' }, sub) : null,
  );
}

renderers.analysis = function renderAnalysis() {
  const p = state.profile;
  const t = targetsFor(p);
  const { rows, weak, over, lowFreq } = weakPoints(state);
  const ic = intensityCheck(state);
  const st = stagnation(state);
  const end = today();
  const from = addDays(end, -6);
  const days = Object.keys(state.workouts).filter((d) => d >= from && d <= end);
  const totalSets = days.reduce((n, d) => n + workSets(state.workouts[d]).length, 0);
  const hasData = totalSets > 0;
  const cards = [];

  // ひとことまとめ
  let headline, sub;
  if (!hasData) {
    headline = 'まずは今週のトレーニングを記録しましょう';
    sub = '記録すると、部位ごとの量や弱点をここで分析します。';
  } else if (weak.some((r) => !soreMuscle(state, r.muscle))) {
    headline = `${weak.filter((r) => !soreMuscle(state, r.muscle)).slice(0, 2).map((r) => MUSCLES[r.muscle]).join('と')}が少なめです`;
    sub = `ほかの部位とのバランスを取ると、見た目も力も伸びやすくなります。`;
  } else {
    headline = weak.length ? '痛いところを休ませながら進めましょう' : '主な部位をバランスよく鍛えられています';
    sub = weak.length ? '痛くない種目だけを続けて、増やすのは治ってからにしましょう。' : 'この調子で、重さか回数を少しずつ増やしていきましょう。';
  }
  cards.push(el('div', { class: 'card hero' },
    el('h2', {}, `今週の分析・${GOALS[p.goal].short}`),
    el('p', { class: 'headline' }, headline),
    el('p', {}, sub),
  ));

  // 数字のタイル
  const rirCls = ic.avgRir == null ? '' : ic.avgRir > t.rir[1] || ic.avgRir < t.rir[0] ? 'warn' : 'ok';
  cards.push(el('div', { class: 'tiles' },
    tile('トレーニング', [String(days.length), el('small', {}, ' 日')], '直近7日'),
    tile('合計', [String(totalSets), el('small', {}, ' セット')], '直近7日'),
    tile('平均の余力', ic.avgRir == null ? '—' : [String(ic.avgRir), el('small', {}, ' 回')], `目安 ${t.rir[0]}〜${t.rir[1]}回`, rirCls),
  ));

  const look = lookCard(rows);
  if (look) cards.push(look);

  // 改善ポイント
  const items = [];
  for (const r of weak) {
    if (soreMuscle(state, r.muscle)) {
      items.push(el('li', { class: 'warn' }, el('strong', {}, `${MUSCLES[r.muscle]}：週 ${r.sets} セット`), el('p', { class: 'hint' }, '少なめですが、痛い場所に近いので、増やすのは治ってからにしましょう。')));
      continue;
    }
    const ex = suggestExercises(state, r.muscle, 2);
    items.push(el('li', { class: 'bad' },
      el('strong', {}, `${MUSCLES[r.muscle]}：週 ${r.sets} セット`),
      el('p', { class: 'hint' }, `目安は ${r.target.lo}〜${r.target.hi} セット。あと ${round1(r.target.lo - r.sets)} セット以上を目指しましょう。`),
      ...ex.map(tryRow),
    ));
  }
  for (const r of lowFreq) {
    items.push(el('li', { class: 'warn' }, el('strong', {}, `${MUSCLES[r.muscle]}：週1回だけ`), el('p', { class: 'hint' }, '量は足りています。週2回に分けると、1回の質を保ちやすくなります。')));
  }
  for (const r of over) {
    items.push(el('li', { class: 'warn' }, el('strong', {}, `${MUSCLES[r.muscle]}：週 ${r.sets} セット`), el('p', { class: 'hint' }, `目安（〜${r.target.hi}）を大きく超えています。疲れが抜けないときは減らしましょう。`)));
  }
  for (const s of st) {
    items.push(el('li', { class: 'warn' }, el('strong', {}, `${s.name}が伸び悩み中`), el('p', { class: 'hint' }, `直近3週間のベスト（推定1RM ${s.bestRecent}kg）が、それ以前（${s.bestBefore}kg）を超えていません。睡眠とたんぱく質を見直す、回数の範囲を変える、1週間だけ量を半分にする、などを試しましょう。`)));
  }
  cards.push(el('div', { class: 'card' },
    el('h2', {}, '改善ポイント'),
    !hasData ? illustration('chart', '直近7日の記録がありません', '記録すると、ここに改善ポイントが出ます')
      : items.length ? el('div', {}, el('ul', { class: 'advice' }, ...items.slice(0, 2)),
        items.length > 2 ? el('details', { class: 'more' }, el('summary', {}, `ほか ${items.length - 2} 件を見る`), el('ul', { class: 'advice' }, ...items.slice(2))) : null)
        : el('ul', { class: 'advice' }, el('li', { class: 'good' }, el('strong', {}, '気になるところはありません'), el('p', { class: 'hint' }, '主な部位はすべて目安の範囲です。'))),
    evidence('volume', 'frequency', 'progression', 'autoreg'),
  ));

  // 部位ごとの週のセット数
  const maxSets = Math.max(...rows.map((r) => Math.max(r.sets, r.target?.hi || 0)), 1);
  cards.push(el('div', { class: 'card' },
    el('h2', {}, '部位ごとのセット数'),
    el('div', { class: 'bars' }, ...rows.map((r) => {
      const status = !r.target ? 'skip' : r.sets < r.target.lo ? (r.target.minor ? 'minor' : 'low') : r.sets > r.target.hi ? 'high' : 'ok';
      return el('div', { class: `bar-row ${status}` },
        el('span', { class: 'bar-label' }, MUSCLES[r.muscle]),
        el('span', { class: 'bar-track' },
          r.target && el('span', { class: 'bar-target', style: `left:${(r.target.lo / maxSets) * 100}%;width:${((r.target.hi - r.target.lo) / maxSets) * 100}%` }),
          el('span', { class: 'bar-fill', style: `width:${(r.sets / maxSets) * 100}%` }),
        ),
        el('span', { class: 'bar-value' }, r.target ? `${r.sets}` : '—'),
      );
    })),
    el('div', { class: 'legend' },
      el('span', {}, el('i', { style: 'background:color-mix(in srgb, var(--accent) 25%, transparent)' }), '目安の範囲'),
      el('span', {}, el('i', { style: 'background:var(--accent)' }), '十分'),
      el('span', {}, el('i', { style: 'background:var(--low)' }), '不足'),
      el('span', {}, el('i', { style: 'background:var(--high)' }), '多すぎ'),
      el('span', {}, el('i', { style: 'background:var(--muted)' }), '補助の部位'),
    ),
    el('p', { class: 'hint' }, '直近7日。補助的に使った部位は 0.5 セットとして数えています。'),
  ));

  // 追い込み度と回数
  if (ic.total) {
    const list = [];
    if (ic.avgRir == null) list.push(el('li', {}, el('strong', {}, '余力を記録してみましょう'), el('p', { class: 'hint' }, '追い込み度が目的に合っているかを判定できます。')));
    else if (ic.avgRir > t.rir[1]) list.push(el('li', { class: 'warn' }, el('strong', {}, `余力 ${ic.avgRir}回：まだ余裕があります`), el('p', { class: 'hint' }, '重さか回数を増やしましょう。')));
    else if (ic.avgRir < t.rir[0]) list.push(el('li', { class: 'warn' }, el('strong', {}, `余力 ${ic.avgRir}回：追い込みすぎかも`), el('p', { class: 'hint' }, '毎回限界を超えると疲れがたまります。少し余裕を残しましょう。')));
    else list.push(el('li', { class: 'good' }, el('strong', {}, `余力 ${ic.avgRir}回：ちょうどいい追い込み度です`)));
    if (ic.inRange != null) {
      list.push(el('li', { class: ic.inRange >= 60 ? 'good' : 'warn' },
        el('strong', {}, `目安の回数に入ったセット：${ic.inRange}%`),
        el('p', { class: 'hint' }, ic.inRange >= 60 ? `目安は ${t.reps[0]}〜${t.reps[1]}回。いい範囲で行えています。`
          : p.goal === 'strength' ? '筋力を伸ばすには、重めの重量で少ない回数のセットを増やしましょう。' : `重さを調整して、${t.reps[0]}〜${t.reps[1]}回で限界近くになるようにしましょう。`)));
    }
    cards.push(el('div', { class: 'card' },
      el('h2', {}, '追い込み度と回数'),
      el('ul', { class: 'advice' }, ...list),
      el('p', { class: 'hint' }, '直近14日の記録から判定しています。'),
      evidence('rir', 'reps'),
    ));
  }

  // 調子と生理周期
  if (p.cycle) {
    const phases = [['生理中（1〜5日目）', 1, 5], ['6〜14日目', 6, 14], ['15日目以降', 15, 60]];
    const stats = phases.map(([label, a, b]) => {
      const v = Object.entries(state.conditions).filter(([d]) => { const c = cycleDay(state.periods, d); return c && c >= a && c <= b; }).map(([, x]) => x);
      return { label, n: v.length, avg: v.length ? round1(v.reduce((s, x) => s + x, 0) / v.length) : null };
    });
    cards.push(el('div', { class: 'card' },
      el('h2', {}, '調子と生理周期'),
      el('table', { class: 'targets' }, ...stats.map((s) => el('tr', {}, el('th', {}, s.label), el('td', {}, s.avg == null ? '記録なし' : `調子 ${s.avg} / 5（${s.n}日）`)))),
      el('p', { class: 'hint' }, '周期によって調子が変わるかは個人差が大きいので、自分のパターンを知る参考にしてください。'),
      evidence('sex'),
    ));
  }

  // あなたの目安
  const perSession = p.days > 0 ? `週${p.days}日なら、同じ部位を週2〜3回に分けて、1回あたり ${Math.ceil(t.sets[0] / Math.min(p.days, 3))}〜${Math.ceil(t.sets[1] / Math.min(p.days, 3))} セットほど。` : '';
  cards.push(el('div', { class: 'card' },
    el('h2', {}, `あなたの目安（${EXPERIENCE[p.experience].split('（')[0]}）`),
    el('table', { class: 'targets' },
      el('tr', {}, el('th', {}, '週のセット数'), el('td', {}, `1部位 ${t.sets[0]}〜${t.sets[1]}`)),
      el('tr', {}, el('th', {}, '回数'), el('td', {}, `${t.reps[0]}〜${t.reps[1]} 回`)),
      el('tr', {}, el('th', {}, '余力'), el('td', {}, `あと ${t.rir[0]}〜${t.rir[1]} 回`)),
      el('tr', {}, el('th', {}, '休憩'), el('td', {}, `${restSeconds()} 秒`)),
    ),
    perSession && el('p', { class: 'hint' }, perSession),
    evidence('volume', 'rir', 'reps', ...(p.sex ? ['sex'] : [])),
  ));

  $('#analysis').replaceChildren(...cards);
};

// ---------- 進捗 ----------
let metric = 'max';
const METRIC_LABEL = { max: '最大重量', e1rm: '推定1RM', volume: '総挙上量' };

document.querySelectorAll('#metric-select button').forEach((btn) => btn.addEventListener('click', () => {
  metric = btn.dataset.metric;
  document.querySelectorAll('#metric-select button').forEach((b) => b.classList.toggle('on', b === btn));
  renderGraph();
}));
$('#graph-exercise').addEventListener('change', renderGraph);

function renderGraph() {
  const history = exerciseHistory(state.workouts, $('#graph-exercise').value);
  const container = $('#graph');
  if (!history.length) {
    container.replaceChildren(illustration('line', 'この種目の記録はまだありません', '記録が増えると、伸びがグラフでわかります'));
    return;
  }
  // 自重だけの種目（チンニングなど）は、重さが0kgのままなので回数で伸びを見る
  if (history.every((h) => h.max === 0)) { renderBodyweightGraph(history, container); return; }
  const points = history.map((h) => ({ date: h.date, value: round1(h[metric]) }));
  // 見出しはベスト（同じ値なら新しい日）。重い日と軽い日を交互にやる人でも、最後の日が軽いだけで「下がった」と見えないようにする
  const bestIdx = points.reduce((b, p, i) => (p.value >= points[b].value ? i : b), 0);
  const best = points[bestIdx], first = points[0], last = points.at(-1);
  const diff = round1(best.value - first.value);
  // 最大重量のときは、その重さで何回できたかも出す
  const md = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
  const bestReps = metric === 'max' ? Math.max(...history[bestIdx].sets.filter((s) => s.weight === history[bestIdx].max).map((s) => s.reps)) : null;
  container.replaceChildren(
    el('div', { class: 't-label hint' }, `${METRIC_LABEL[metric]}のベスト（${md(best.date)}）`),
    el('div', { class: 'graph-head' },
      el('p', { class: 'big' }, `${best.value}`, el('small', {}, ' kg'), bestReps ? el('small', {}, ` × ${bestReps}回`) : null),
      points.length > 1 ? el('span', { class: `delta${diff < 0 ? ' neg' : ''}` }, `最初から ${diff >= 0 ? '+' : ''}${diff}kg`) : null,
    ),
    bestIdx !== points.length - 1 ? el('p', { class: 'hint graph-latest' }, `最新（${md(last.date)}）：${last.value}kg`) : '',
    lineChart(points, 'kg'),
  );
}

const shortDate = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

// 自重の種目：その日のいちばん多い回数をグラフにし、見出しは「自重 × ベストの回数」
function renderBodyweightGraph(history, container) {
  const points = history.map((h) => ({ date: h.date, value: Math.max(...h.sets.map((s) => s.reps)) }));
  const bestIdx = points.reduce((b, p, i) => (p.value >= points[b].value ? i : b), 0);
  const best = points[bestIdx], first = points[0], last = points.at(-1);
  const diff = best.value - first.value;
  container.replaceChildren(
    el('div', { class: 't-label hint' }, `自重の回数のベスト（${shortDate(best.date)}）`),
    el('div', { class: 'graph-head' },
      el('p', { class: 'big' }, el('small', {}, '自重 × '), `${best.value}`, el('small', {}, '回')),
      points.length > 1 ? el('span', { class: `delta${diff < 0 ? ' neg' : ''}` }, `最初から ${diff >= 0 ? '+' : ''}${diff}回`) : null,
    ),
    bestIdx !== points.length - 1 ? el('p', { class: 'hint graph-latest' }, `最新（${shortDate(last.date)}）：自重 × ${last.value}回`) : '',
    lineChart(points, '回'),
  );
}

function renderHistory() {
  const dates = [...new Set([...Object.keys(state.workouts), ...Object.keys(state.cardio)])].sort().reverse();
  const container = $('#history-list');
  if (!dates.length) {
    container.replaceChildren(el('div', { class: 'card' }, illustration('calendar', 'まだ記録がありません', '記録した日が、ここに並びます')));
    return;
  }
  container.replaceChildren(...dates.map((d) => {
    const summary = [
      ...[...groupByExercise(workSets(state.workouts[d] || []))].map(([name, list]) => `${name} ${list.filter((x) => x.side !== '右').length}セット`),
      ...(state.cardio[d] || []).map(cardioText),
    ].join('・');
    return el('button', { type: 'button', class: 'card history-day', onclick: () => { dateInput.value = d; setFocusMode(false); showTab('log'); pickExerciseForDay(); renderLog(); } },
      el('span', { style: 'text-align:left' },
        el('span', { class: 'date', style: 'display:block' }, formatDate(d)),
        el('span', { class: 'summary', style: 'display:block' }, summary),
      ),
    );
  }));
}

renderers.progress = () => { renderGraph(); renderHistory(); };

// 今週のまとめ画像
$('#share-week').addEventListener('click', async () => {
  const end = today();
  const from = addDays(end, -6);
  const { rows } = weakPoints(state, end);
  const days = Object.keys(state.workouts).filter((d) => d >= from && d <= end);
  const totalSets = days.reduce((n, d) => n + workSets(state.workouts[d]).length, 0);
  // 今週、自己ベスト（推定1RM）を更新した種目
  const prs = [];
  for (const ex of state.exercises) {
    const h = exerciseHistory(state.workouts, ex.name);
    const before = h.filter((x) => x.date < from);
    const week = h.filter((x) => x.date >= from && x.date <= end);
    if (!week.length || !before.length) continue;
    const best = Math.max(...week.map((x) => x.e1rm));
    const prev = Math.max(...before.map((x) => x.e1rm));
    if (best > prev) prs.push(`${ex.name} +${round1(best - prev)}kg`);
  }

  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1350;
  const g = c.getContext('2d');
  const font = (size, weight = 400) => `${weight} ${size}px "M PLUS 1", system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  g.fillStyle = '#0E0E10'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#EF3340'; g.font = font(44, 700); g.fillText('今週の筋トレ', 80, 130);
  g.fillStyle = '#9ca3af'; g.font = font(32); g.fillText(`${formatDate(from)} 〜 ${formatDate(end)}`, 80, 185);
  g.fillStyle = '#f3f4f6'; g.font = font(120, 700); g.fillText(`${days.length}日`, 80, 350);
  g.font = font(40); g.fillStyle = '#9ca3af'; g.fillText(`合計 ${totalSets} セット`, 420, 350);

  g.font = font(36, 700); g.fillStyle = '#f3f4f6'; g.fillText('部位ごとのセット数', 80, 460);
  const shown = rows.filter((r) => r.sets > 0).sort((a, b) => b.sets - a.sets).slice(0, 6);
  const maxV = Math.max(...shown.map((r) => r.sets), 1);
  shown.forEach((r, i) => {
    const y = 510 + i * 70;
    g.font = font(32); g.fillStyle = '#d1d5db'; g.fillText(MUSCLES[r.muscle], 80, y + 34);
    g.fillStyle = '#1f2937'; g.fillRect(320, y + 8, 560, 32);
    g.fillStyle = '#EF3340'; g.fillRect(320, y + 8, (560 * r.sets) / maxV, 32);
    g.fillStyle = '#f3f4f6'; g.fillText(String(r.sets), 900, y + 34);
  });

  const prY = 510 + Math.max(shown.length, 1) * 70 + 60;
  g.font = font(36, 700); g.fillStyle = '#f3f4f6'; g.fillText('自己ベスト更新', 80, prY);
  g.font = font(32); g.fillStyle = prs.length ? '#EF3340' : '#9ca3af';
  (prs.length ? prs.slice(0, 4) : ['今週はなし。次は更新しよう！']).forEach((t, i) => g.fillText(t, 80, prY + 55 + i * 50));

  // ロゴ
  const logo = new Image();
  logo.src = LOGO_SRC;
  try {
    await logo.decode();
    g.save();
    g.beginPath(); g.roundRect(80, 1210, 96, 96, 22); g.clip();
    g.drawImage(logo, 80, 1210, 96, 96);
    g.restore();
  } catch { /* ロゴが読めなくても画像は作る */ }
  g.font = font(34, 800); g.fillStyle = '#F4F4F5'; g.fillText('WILL', 196, 1252);
  g.font = font(24, 500); g.fillStyle = '#9A9AA6'; g.fillText('科学で鍛える筋トレ記録', 196, 1290);

  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const file = new File([blob], `kintore-${end}.png`, { type: 'image/png' });
  const preview = $('#share-preview');
  preview.src = URL.createObjectURL(blob);
  preview.classList.remove('hidden');
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: '今週の筋トレ' });
      return;
    }
  } catch (e) {
    if (e.name === 'AbortError') return;
  }
  const a = el('a', { href: preview.src, download: file.name });
  a.click();
});

// ---------- 体 ----------
$('#bw-date').value = today();
$('#ms-date').value = today();

$('#bodyweight-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = parseFloat($('#bw-value').value);
  if (!(v > 0)) return;
  state.bodyweights[$('#bw-date').value || today()] = v;
  $('#bw-value').value = '';
  save();
  renderBody();
});

$('#measure-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const entry = {};
  document.querySelectorAll('#measure-form input[data-key]').forEach((i) => {
    const v = parseFloat(i.value);
    if (v > 0) entry[i.dataset.key] = v;
  });
  if (!Object.keys(entry).length) return;
  const d = $('#ms-date').value || today();
  state.measurements[d] = { ...(state.measurements[d] || {}), ...entry };
  document.querySelectorAll('#measure-form input[data-key]').forEach((i) => { i.value = ''; });
  save();
  renderBody();
});

const MEASURE_LABEL = { waist: 'ウエスト', chest: '胸囲', arm: '腕', thigh: '太もも', hip: 'お尻' };

function renderBody() {
  // 体重
  const adv = weightAdvice(state);
  const pt0 = proteinTarget(state);
  const rate = adv.trend.rate;
  $('#body-tiles').replaceChildren(
    tile('体重', adv.trend.cur != null ? [String(adv.trend.cur), el('small', {}, ' kg')] : (latestWeightText() || '—'), adv.bmi ? `BMI ${adv.bmi}` : '7日平均'),
    tile('週の変化', rate == null ? '—' : [`${rate > 0 ? '+' : ''}${rate}`, el('small', {}, ' %')], `目安 ${adv.range.lo}〜${adv.range.hi}%`, rate == null ? '' : adv.level === 'warn' ? 'warn' : adv.level === 'good' ? 'ok' : ''),
    tile('たんぱく質', pt0 ? [String(pt0.grams[0]), el('small', {}, 'g〜')] : '—', '1日の目安'),
  );
  const bwDates = Object.keys(state.bodyweights).sort();
  $('#bw-value').placeholder = bwDates.length ? `前回 ${state.bodyweights[bwDates.at(-1)]} kg` : '体重 (kg)';
  $('#bw-summary').replaceChildren(
    el('div', { class: `notice ${adv.level}` }, ...adv.messages.map((m) => el('p', {}, m))),
    evidence('weightRate', ...(state.profile.sex === 'female' ? ['sex'] : [])),
  );
  const recent = bwDates.slice(-60).map((d) => ({ date: d, value: state.bodyweights[d] }));
  $('#bw-graph').replaceChildren(recent.length >= 2 ? lineChart(recent, 'kg') : illustration('scale', '体重を2日分記録すると、グラフが出ます', '毎朝、同じ条件ではかるのがおすすめです'));

  // たんぱく質
  const pt = proteinTarget(state);
  $('#protein-card').replaceChildren(
    el('h2', {}, 'たんぱく質の目安'),
    pt ? el('p', { class: 'big' }, `1日 ${pt.grams[0]}〜${pt.grams[1]} g`) : el('p', { class: 'empty' }, '体重を記録すると計算します'),
    pt ? el('p', { class: 'hint' }, `体重 ${pt.weight}kg × ${pt.perKg[0]}〜${pt.perKg[1]}g。目安：鶏むね肉100g ≈ 23g、卵1個 ≈ 6g、納豆1パック ≈ 7g、プロテイン1杯 ≈ 20g`) : '',
    el('p', { class: 'hint' }, '腎臓の病気がある方は、たんぱく質の量を医師に相談してください。'),
    evidence('protein'),
  );

  // サイズ
  const msDates = Object.keys(state.measurements).sort();
  const latest = {}, first = {};
  for (const d of msDates) for (const [k, v] of Object.entries(state.measurements[d])) { first[k] ??= v; latest[k] = v; }
  $('#measure-summary').replaceChildren(...(Object.keys(latest).length ? [el('table', { class: 'targets' },
    ...Object.keys(MEASURE_LABEL).filter((k) => k in latest).map((k) => {
      const diff = round1(latest[k] - first[k]);
      return el('tr', {}, el('th', {}, MEASURE_LABEL[k]), el('td', {}, `${latest[k]} cm${diff ? `（最初から ${diff > 0 ? '+' : ''}${diff}）` : ''}`));
    }))] : []));

  // 生理周期
  const cc = $('#cycle-card');
  cc.classList.toggle('hidden', !state.profile.cycle);
  if (state.profile.cycle) {
    const day = cycleDay(state.periods);
    const recentStarts = [...state.periods].sort().reverse().slice(0, 3);
    cc.replaceChildren(
      el('h2', {}, '生理周期'),
      el('p', {}, day ? `今日は ${day}日目` : '開始日が記録されていません'),
      el('button', { type: 'button', onclick: () => {
        const d = today();
        if (!state.periods.includes(d)) state.periods.push(d);
        save();
        renderBody();
      } }, '今日を開始日として記録'),
      recentStarts.length ? el('p', { class: 'hint' }, `最近の開始日：${recentStarts.map((d) => d.slice(5).replace('-', '/')).join('、')}`) : null,
      el('p', { class: 'hint' }, '記録は「調子」との関係を見るためのものです。周期に合わせてトレーニングを変える根拠は、今のところ弱いとされています。'),
    );
  }
}

function latestWeightText() {
  const dates = Object.keys(state.bodyweights).sort();
  return dates.length ? `${state.bodyweights[dates.at(-1)]}kg` : null;
}

renderers.body = renderBody;

// ---------- 設定 ----------
function chips(container, selected) {
  container.replaceChildren(...Object.entries(MUSCLES).map(([k, label]) =>
    el('label', { class: 'chip' }, el('input', { type: 'checkbox', value: k, checked: selected.includes(k) }), el('span', {}, label))));
}

function renderSettings() {
  const p = state.profile;
  $('#pf-goal').replaceChildren(...options(Object.fromEntries(Object.entries(GOALS).map(([k, g]) => [k, g.label])), p.goal));
  $('#pf-experience').replaceChildren(...options(EXPERIENCE, p.experience));
  $('#pf-novice').checked = !!p.novice;
  $('#pf-equipment').replaceChildren(...options(EQUIPMENT, p.equipment));
  $('#pf-days').value = p.days || '';
  $('#pf-height').value = p.height || '';
  $('#pf-sex').value = p.sex || '';
  $('#pf-cycle').checked = !!p.cycle;
  chips($('#pf-focus'), p.focus || []);
  chips($('#pf-avoid'), p.avoid || []);
  $('#rest-seconds').value = state.settings.rest ?? '';
  $('#rest-default').textContent = targetsFor(p).rest;

  $('#new-primary').replaceChildren(...options(MUSCLES));
  $('#new-secondary').replaceChildren(el('option', { value: '' }, 'なし'), ...options(MUSCLES));

  $('#exercise-list').replaceChildren(...state.exercises.map((ex) => {
    const parts = Object.entries(ex.muscles).sort((a, b) => b[1] - a[1]).map(([m, f]) => (f >= 1 ? MUSCLES[m] : `(${MUSCLES[m]})`));
    return el('li', {},
      el('span', {}, ex.name, el('span', { class: 'muscles' }, parts.join(' ') || '部位未設定')),
      el('button', { class: 'small danger', type: 'button', onclick: () => removeExercise(ex.name) }, '削除'),
    );
  }));
}

function renderTimerSettings() {
  $('#opt-bg').checked = !!bgSub();
  $('#bg-test').classList.toggle('hidden', !bgSub());
  for (const [id, key] of [['#opt-sound', 'sound'], ['#opt-vibe', 'vibe'], ['#opt-warn', 'warn'], ['#opt-warmup', 'warmup'], ['#opt-drop', 'drop']]) {
    $(id).checked = state.settings[key] !== false;
  }
}
for (const [id, key] of [['#opt-sound', 'sound'], ['#opt-vibe', 'vibe'], ['#opt-warn', 'warn'], ['#opt-warmup', 'warmup'], ['#opt-drop', 'drop']]) {
  $(id).addEventListener('change', (e) => { state.settings[key] = e.target.checked; save(); if (key === 'sound' && e.target.checked) ensureAudio(); });
}

function renderMenuSettings() {
  const m = state.menu;
  $('#mn-enabled').checked = !!m.enabled;
  $('#mn-split').replaceChildren(el('option', { value: 'auto' }, `自動（週${state.profile.days || 3}日 → ${SPLITS[splitAuto()].label}）`),
    ...Object.entries(SPLITS).map(([k, v]) => el('option', { value: k, selected: m.split === k }, v.label)));
  $('#mn-split').append(el('option', { value: 'custom' }, '自分で決める'));
  $('#mn-split').value = m.split || 'auto';
  const custom = m.split === 'custom';
  $('#mn-custom').classList.toggle('hidden', !custom);
  $('#mn-auto').classList.toggle('hidden', custom);
  if (custom) renderCustomDays();
  $('#mn-style').replaceChildren(...options(MENU_STYLES, m.style || 'auto'));
  $('#mn-size').value = m.size ? String(m.size) : '';
  const pins = Object.entries(m.pins || {});
  $('#mn-pins-info').textContent = pins.length ? `固定中：${pins.map(([, n]) => n).join('、')}` : '固定している種目はありません。';
  $('#mn-reset-pins').disabled = !pins.length;
}

function splitAuto() {
  const d = state.profile.days || 3;
  return d >= 5 ? 'ppl' : d === 4 ? 'upperlower' : 'full';
}

$('#mn-enabled').addEventListener('change', (e) => { state.menu.enabled = e.target.checked; save(); renderMenu(); });
$('#mn-split').addEventListener('change', (e) => {
  state.menu.split = e.target.value;
  dropMenuEdit(today());
  if (state.menu.split === 'custom' && !state.menu.custom?.length) state.menu.custom = [{ name: '1日目', items: [] }];
  save();
  renderMenuSettings();
  renderMenu();
});

// 自分で決めるメニューの編集。並びを変えたら、手で選んだ日の記録（番号）は消す
function editDays(fn, { structural = false } = {}) {
  fn(state.menu.custom);
  if (structural) { state.menu.overrides = {}; state.menu.edits = {}; }
  save();
  renderCustomDays();
  renderMenu();
}

// 「8-12」「8〜12」「12」→ [8, 12] / [12, 12]。空や読めないときは null（目的の目安を使う）
function parseReps(text) {
  const n = String(text).match(/\d+/g)?.map(Number) || [];
  if (!n.length) return null;
  return [Math.min(n[0], n[1] ?? n[0]), Math.max(n[0], n[1] ?? n[0])];
}

function moveUp(list, i) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; }

// 編集欄を出す場所（設定画面、または最初の設定）

const hasHistory = (name) => Object.values(state.workouts).some((d) => d.some((x) => x.exercise === name && !x.warmup && !x.drop));

// 一覧にない種目名を打ったときは、自分の種目として足す（主な部位はあとで選ぶ）
function ensureExercise(name) {
  if (!name || state.exercises.some((e) => e.name === name)) return;
  state.exercises.push({ name, muscles: {}, custom: true });
}

function renderCustomDays() {
  const days = state.menu.custom || [];
  const exMap = new Map(state.exercises.map((e) => [e.name, e]));
  // 回数が空欄のときに使う、目的の目安
  const goalReps = targetsFor(state.profile).reps.join('-');
  // 種目名の入力候補（打ち込んでも、候補から選んでもよい）
  let list = $('#ex-names');
  if (!list) { list = el('datalist', { id: 'ex-names' }); document.body.append(list); }
  list.replaceChildren(...state.exercises.map((e) => el('option', { value: e.name })));

  const itemRow = (day, it, ii) => {
    const ex = exMap.get(it.exercise);
    const needMuscle = it.exercise && (!ex || !primaryOf(ex));
    const base = state.baseline[it.exercise];
    return el('li', {},
      el('input', {
        type: 'text', class: 'mn-ex', list: 'ex-names', value: it.exercise, placeholder: '種目名（例：ベンチプレス）', 'aria-label': '種目',
        onchange: (e) => { it.exercise = e.target.value.trim(); ensureExercise(it.exercise); editDays(() => {}); },
      }),
      needMuscle ? el('label', { class: 'mn-wide mn-muscle' }, '主に鍛える部位',
        el('select', {
          'aria-label': `${it.exercise}の主な部位`,
          onchange: (e) => { const x = state.exercises.find((y) => y.name === it.exercise); if (x && e.target.value) x.muscles = { [e.target.value]: 1 }; editDays(() => {}); },
        }, el('option', { value: '' }, '選んでください'), ...options(MUSCLES))) : null,
      el('label', { class: 'mn-num' }, el('input', {
        type: 'number', min: 1, max: 10, step: 1, inputmode: 'numeric', value: it.sets, 'aria-label': 'セット数',
        onchange: (e) => { it.sets = Math.max(1, parseInt(e.target.value, 10) || 1); save(); renderMenu(); },
      }), 'セット'),
      el('label', { class: 'mn-num' }, el('input', {
        type: 'text', inputmode: 'numeric', value: it.reps ? repsText(it.reps).replace('〜', '-') : '', placeholder: goalReps, 'aria-label': '回数（空欄は目的の目安）',
        onchange: (e) => { const r = parseReps(e.target.value); if (r) it.reps = r; else delete it.reps; save(); renderMenu(); },
      }), '回'),
      ii > 0 ? el('button', { type: 'button', class: 'small', 'aria-label': `${it.exercise}を上へ`, onclick: () => editDays(() => moveUp(day.items, ii)) }, '↑') : el('span'),
      el('button', { type: 'button', class: 'small', 'aria-label': `${it.exercise || '種目'}を外す`, onclick: () => editDays(() => day.items.splice(ii, 1)) }, '×'),
      // まだ記録がない種目は、最近の重さ×回数を入れると初日から目標が出る
      it.exercise && !hasHistory(it.exercise) ? el('div', { class: 'mn-wide mn-base' },
        el('span', {}, '最近'),
        el('input', {
          type: 'number', min: 0, step: 0.5, inputmode: 'decimal', value: base ? base.weight : '', placeholder: 'kg', 'aria-label': `${it.exercise}の最近の重さ (kg)`,
          onchange: (e) => setBaseline(it.exercise, e.target.value, e.target.parentElement.querySelector('[data-b=reps]').value),
        }), 'kg ×',
        el('input', {
          type: 'number', min: 1, step: 1, inputmode: 'numeric', 'data-b': 'reps', value: base ? base.reps : '', placeholder: '回', 'aria-label': `${it.exercise}の最近の回数`,
          onchange: (e) => setBaseline(it.exercise, e.target.parentElement.querySelector('input').value, e.target.value),
        }), '回',
        el('span', { class: 'hint' }, '（自重は kg を空欄）')) : null,
    );
  };

  $('#mn-days').replaceChildren(...days.map((day, di) => el('div', { class: 'mn-day' },
    el('div', { class: 'mn-day-head' },
      el('input', {
        type: 'text', value: day.name, 'aria-label': `${di + 1}日目の名前`, placeholder: '例：胸',
        onchange: (e) => { day.name = e.target.value.trim() || `${di + 1}日目`; save(); renderMenu(); },
      }),
      di > 0 ? el('button', { type: 'button', class: 'small', 'aria-label': `${day.name}を上へ`, onclick: () => editDays((d) => moveUp(d, di), { structural: true }) }, '↑') : null,
      el('button', { type: 'button', class: 'small', 'aria-label': `${day.name}を削除`, onclick: () => editDays((d) => d.splice(di, 1), { structural: true }) }, '削除'),
    ),
    el('ul', { class: 'mn-items' }, ...day.items.map((it, ii) => itemRow(day, it, ii))),
    el('button', { type: 'button', class: 'small', onclick: () => editDays(() => day.items.push({ exercise: '', sets: 3 })) }, '＋ 種目を追加'),
  )));
}

// 最近の重さ×回数。回数が空なら消す。重さが空なら自重（0kg）
function setBaseline(name, kg, count) {
  const reps = parseInt(count, 10);
  if (reps >= 1) state.baseline[name] = { weight: parseFloat(kg) || 0, reps };
  else delete state.baseline[name];
  save();
  renderMenu();
}

$('#mn-add-day').addEventListener('click', () => editDays((d) => d.push({ name: `${d.length + 1}日目`, items: [] }), { structural: true }));
$('#mn-style').addEventListener('change', (e) => { state.menu.style = e.target.value; dropMenuEdit(today()); save(); renderMenu(); });
$('#mn-size').addEventListener('change', (e) => { state.menu.size = Number(e.target.value) || null; dropMenuEdit(today()); save(); renderMenu(); });
$('#mn-reset-pins').addEventListener('click', () => { state.menu.pins = {}; save(); renderMenuSettings(); renderMenu(); });

renderers.settings = () => { renderSettings(); renderMenuSettings(); renderTimerSettings(); renderAccount(); renderRestore(); };

$('#profile-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const p = state.profile;
  p.goal = $('#pf-goal').value;
  p.experience = $('#pf-experience').value;
  setNovice($('#pf-novice').checked);
  p.equipment = $('#pf-equipment').value;
  p.days = parseInt($('#pf-days').value, 10) || null;
  p.height = parseFloat($('#pf-height').value) || null;
  p.sex = $('#pf-sex').value;
  p.cycle = $('#pf-cycle').checked;
  p.focus = [...document.querySelectorAll('#pf-focus input:checked')].map((i) => i.value);
  p.avoid = [...document.querySelectorAll('#pf-avoid input:checked')].map((i) => i.value);
  save();
  refreshAll();
  $('#profile-saved').textContent = '保存しました';
  setTimeout(() => { $('#profile-saved').textContent = ''; }, 2000);
});

function removeExercise(name) {
  if (state.exercises.length <= 1) return;
  if (!confirm(`「${name}」を種目リストから外しますか？（これまでの記録は残ります）`)) return;
  state.exercises = state.exercises.filter((e) => e.name !== name);
  save();
  renderExerciseOptions();
  renderSettings();
}

$('#add-exercise-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#new-exercise').value.trim();
  if (!name || state.exercises.some((x) => x.name === name)) return;
  const muscles = { [$('#new-primary').value]: 1 };
  const secondary = $('#new-secondary').value;
  if (secondary && !(secondary in muscles)) muscles[secondary] = 0.5;
  state.exercises.push({ name, muscles, custom: true });
  $('#new-exercise').value = '';
  save();
  renderExerciseOptions();
  renderSettings();
});

$('#rest-seconds').addEventListener('change', (e) => {
  const v = e.target.value.trim();
  state.settings.rest = v === '' ? null : Math.max(0, parseInt(v, 10) || 0);
  save();
});

$('#export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `kintore-${today()}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || typeof data.workouts !== 'object') throw new Error('invalid');
    if (!confirm('今のデータを読み込んだデータで置き換えます。よろしいですか？')) return;
    state = normalize(data);
    state.profile.onboarded = true;
    save();
    refreshAll();
    alert('読み込みました');
  } catch {
    alert('ファイルを読み込めませんでした');
  } finally {
    e.target.value = '';
  }
});

// ---------- ログインとクラウド同期 ----------
const SKIP_KEY = 'will-skip-login';
let user = null;
let pushTimer = null;
let syncStatus = '';

const hasLocalData = () => state.profile.onboarded || Object.keys(state.workouts).length > 0;
const skipLogin = () => { try { return localStorage.getItem(SKIP_KEY) === '1'; } catch { return false; } };
const setSkip = (v) => { try { v ? localStorage.setItem(SKIP_KEY, '1') : localStorage.removeItem(SKIP_KEY); } catch { /* 無視 */ } };

function syncedText() {
  if (!state.sync.syncedAt) return '';
  const d = new Date(state.sync.syncedAt);
  return `最終同期 ${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 保存のたびに、少し待ってからクラウドへ送る（連続した操作は1回にまとめる）
function schedulePush() {
  if (!user) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, 1500);
}

const setBase = (at, workouts) => { syncBase = { at, workouts: JSON.parse(JSON.stringify(workouts || {})) }; };
const unsynced = () => !!user && state.sync.updatedAt !== syncBase?.at;

// クラウドの記録を取り込む。セットは両方を合わせ、メニューや設定は新しいほうを使う
function absorb(remote) {
  const mine = state.sync.updatedAt || 0;
  // 前回の同期の控えがないとき：全部送り終えていればこの端末は変わっていない。そうでなければ両方のセットを残す
  const base = syncBase?.workouts || (mine <= (state.sync.syncedAt || 0) ? state.workouts : null);
  const workouts = mergeWorkouts(base, state.workouts, remote.data.workouts || {});
  const strip = (x) => JSON.stringify({ ...x, sync: null });
  const before = strip(state);
  const sync = state.sync;
  if (remote.updatedAt > mine) state = normalize(remote.data);
  state.workouts = workouts;
  const same = JSON.stringify(workouts) === JSON.stringify(remote.data.workouts || {});
  state.sync = { ...sync, ownerId: user.id, syncedAt: Date.now(),
    updatedAt: same && remote.updatedAt >= mine ? remote.updatedAt : Math.max(Date.now(), mine, remote.updatedAt + 1) };
  setBase(remote.updatedAt, remote.data.workouts);
  const lostBefore = readLost().length;
  lostWhy = '別の端末で消した';
  writeLocal();
  lostWhy = 'この端末で消した';
  const gone = readLost().length - lostBefore;
  if (gone > 0) showToast(`別の端末で消えたセットが${gone}件あります`, ['見る', openRestore]);
  if (strip(state) === before) return;
  // 取り込んでも、選んでいた種目と、入力中の重さ・回数は変えない
  const [name, weight, reps] = ['#exercise-select', '#weight', '#reps'].map((id) => $(id).value);
  refreshAll();
  if (!name) return;
  if ($('#exercise-select').value !== name) setExercise(name);
  $('#weight').value = weight;
  $('#reps').value = reps;
  renderFocus();
}

// 同期：クラウドを読んで合わせてから送る。送る直前に別の端末が保存していたら、読み直してやり直す
let syncing = null;
function pushNow() {
  if (!user) return Promise.resolve();
  clearTimeout(pushTimer);
  syncing = (syncing || Promise.resolve()).then(syncOnce);
  return syncing;
}
async function syncOnce() {
  if (!user) return;
  try {
    for (let i = 0; ; i++) {
      const remote = await cloud.pull(user.id);
      if (remote && remote.updatedAt !== syncBase?.at) absorb(remote);
      if (remote && state.sync.updatedAt === remote.updatedAt) break; // 送るものがない
      const at = state.sync.updatedAt || Date.now();
      const copy = JSON.parse(JSON.stringify(state));
      if (await cloud.push(user.id, copy, at, remote?.rev)) { setBase(at, copy.workouts); break; }
      if (i >= 3) throw new Error('busy');
    }
    state.sync.syncedAt = Date.now();
    syncStatus = '';
    writeLocal();
  } catch (e) {
    syncStatus = 'クラウドに保存できませんでした。通信できるときに、もう一度保存します。';
  }
  renderAccount();
}

function replaceWithCloud(remote) {
  state = normalize(remote.data);
  state.sync = { ownerId: user.id, updatedAt: remote.updatedAt, syncedAt: Date.now() };
  setBase(remote.updatedAt, remote.data.workouts);
  writeLocal();
  refreshAll();
}

// ---------- 消えた記録を戻す ----------
const setText = (s) => `${s.exercise} ${s.side || ''}${weightText(s.weight)}×${s.reps}回${s.warmup ? '（アップ）' : s.drop ? '（ドロップ）' : ''}`;
// 足すだけで、今ある記録は消さない・上書きしない
function restoreSets(list, index = null) {
  const lost = readLost();
  list.forEach(({ date, set }) => {
    const i = lost.findIndex((x) => x.date === date && JSON.stringify(x.set) === JSON.stringify(set));
    if (i >= 0) lost.splice(i, 1);
    const sets = (state.workouts[date] ||= []);
    sets.splice(index ?? sets.length, 0, { ...set, exercise: state.aliases[set.exercise] || set.exercise });
  });
  writeLost(lost);
  save();
  renderLog({ keepInputs: true });
  renderRestore();
}
// 控えにあって、今はないセット
function missingFrom(b) {
  const data = normalize(JSON.parse(JSON.stringify(b.data)));
  Object.entries(state.aliases).forEach(([from, to]) => renameExercise(data, from, to));
  return lostSets(data.workouts, state.workouts);
}
function openRestore() { showTab('settings'); $('#restore-card').scrollIntoView({ block: 'start' }); }
async function renderRestore() {
  const time = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const md = (iso) => iso.slice(5).replace('-', '/');
  const row = (main, sub, ...btns) => el('li', {}, el('div', {}, el('strong', {}, main), el('small', {}, sub)), ...btns);
  const lost = readLost();
  $('#lost-list').replaceChildren(...(lost.length
    ? lost.slice(0, 30).map((x) => row(`${md(x.date)}　${setText(x.set)}`, `${time(x.at)} ${x.why}`,
      el('button', { type: 'button', onclick: () => restoreSets([x]) }, '戻す')))
    : [el('li', { class: 'hint' }, 'なくなったセットはありません')]));
  let days = [];
  try { days = await listBackups(); } catch { /* 使えない端末では空のまま */ }
  $('#backup-list').replaceChildren(...(days.length ? days.map((b) => {
    const miss = missingFrom(b);
    const menu = JSON.stringify(b.data.menu?.custom || []) !== JSON.stringify(state.menu.custom || []) && b.data.menu?.custom?.length;
    return row(`${md(b.day)} の控え`, `${Object.keys(b.data.workouts).length}日分の記録・${miss.length ? `今はないセットが${miss.length}件` : '消えた記録なし'}`,
      miss.length ? el('button', { type: 'button', onclick: () => {
        const some = miss.slice(0, 8).map((x) => `${md(x.date)} ${setText(x.set)}`).join('\n');
        if (confirm(`次の${miss.length}件を戻します。今ある記録は変わりません。\n\n${some}${miss.length > 8 ? `\nほか${miss.length - 8}件` : ''}`)) restoreSets(miss);
      } }, '記録を戻す') : null,
      menu ? el('button', { type: 'button', onclick: () => {
        if (!confirm(`メニューを ${md(b.day)} の内容に戻します。記録は変わりません。よろしいですか？`)) return;
        state.menu = { ...state.menu, custom: JSON.parse(JSON.stringify(b.data.menu.custom)), split: b.data.menu.split };
        save();
        refreshAll();
      } }, 'メニューを戻す') : null);
  }) : [el('li', { class: 'hint' }, '控えはまだありません。記録がある日に開くと、自動で残ります')]));
}
// 記録が空で始まったのに控えがあるとき（保存場所が壊れた・消されたとき）は、戻すかを聞く
async function offerBackup() {
  if (!startedEmpty) return;
  // 控えを読めない端末でも、起動が止まらないようにする
  const days = await Promise.race([listBackups(), new Promise((ok) => setTimeout(() => ok([]), 2000))]);
  const b = days.find((x) => Object.keys(x.data.workouts || {}).length);
  if (!b || !confirm(`記録が空になっています。${b.day.slice(5).replace('-', '/')} の控え（${Object.keys(b.data.workouts).length}日分）から戻しますか？`)) return;
  state = normalize(b.data);
  writeLocal();
  refreshAll();
}

// 端末とクラウドのどちらを使うかを聞く
function chooseData(remote) {
  return new Promise((resolve) => {
    const n = (s) => Object.keys(s?.workouts || {}).length;
    $('#choose-detail').textContent = `この端末：${n(state)}日分の記録　／　クラウド：${n(remote.data)}日分の記録`;
    $('#choose-data').classList.remove('hidden');
    const done = (v) => { $('#choose-data').classList.add('hidden'); resolve(v); };
    $('#choose-cloud').onclick = () => done('cloud');
    $('#choose-local').onclick = () => done('local');
  });
}

let signingIn = null;
// ログインの通知とフォームの両方から呼ばれても、同期は1回だけにする
function onSignedIn(u) {
  if (user && user.id === u.id && signingIn) return signingIn;
  signingIn = syncAfterSignIn(u).finally(() => { signingIn = null; });
  return signingIn;
}

async function syncAfterSignIn(u) {
  user = u;
  setSkip(false);
  $('#login').classList.add('hidden');
  syncStatus = '同期しています…';
  renderAccount();
  try {
    const remote = await cloud.pull(user.id);
    if (!remote) {
      // クラウドが空：この端末の記録を初めて保存する
      state.sync.ownerId = user.id;
      syncBase = null;
      if (!state.sync.updatedAt) state.sync.updatedAt = Date.now();
      await pushNow();
    } else if (state.sync.ownerId === user.id) {
      // 同じアカウント：両方の記録を合わせる
      await pushNow();
    } else if (hasLocalData()) {
      // ログイン前の記録とクラウドの記録が両方ある
      const pick = await chooseData(remote);
      if (pick === 'cloud') replaceWithCloud(remote);
      else { state.sync.ownerId = user.id; setBase(remote.updatedAt, remote.data.workouts); state.sync.updatedAt = Math.max(Date.now(), remote.updatedAt + 1); await pushNow(); }
    } else {
      replaceWithCloud(remote);
    }
    syncStatus = '';
  } catch (e) {
    syncStatus = 'クラウドと同期できませんでした。この端末の記録で続けます。';
  }
  renderAccount();
  refreshAll();
  if (!state.profile.onboarded) setupOnboarding();
}

// アプリに戻ってきたときは別の端末の記録を取り込み、離れるときはまだ送っていない記録をすぐ送る
document.addEventListener('visibilitychange', () => {
  if (!user || signingIn) return;
  if (document.visibilityState === 'visible' || unsynced()) pushNow();
});
window.addEventListener('online', () => { if (unsynced()) pushNow(); });

// ログイン画面
function showLogin() {
  $('#login-msg').textContent = '';
  $('#login-start').classList.remove('hidden');
  $('#code-form').classList.add('hidden');
  $('#onboarding').classList.add('hidden');
  $('#login').classList.remove('hidden');
}
function showCodeForm(prefill = '') {
  $('#code-msg').textContent = '';
  $('#code-input').value = prefill;
  $('#login-start').classList.add('hidden');
  $('#code-form').classList.remove('hidden');
  $('#login').classList.remove('hidden');
  if (!prefill) $('#code-input').focus();
}

const AUTH_ERRORS = [
  [/invalid login credentials|bad code/i, '引き継ぎコードが違います。もう一度確かめてください。'],
  [/rate limit|too many/i, '回数が多すぎます。少し時間をおいてから試してください。'],
  [/signups? not allowed|disabled/i, '今は新しく始められません。時間をおいて試してください。'],
];
const authMessage = (error) => AUTH_ERRORS.find(([re]) => re.test(error?.message || ''))?.[1] || '通信できませんでした。電波のよい場所で、もう一度試してください。';

$('#login-new').addEventListener('click', async () => {
  const btn = $('#login-new');
  btn.disabled = true;
  $('#login-msg').textContent = '';
  try {
    const { user: u, error } = await cloud.createAccount();
    if (error) { $('#login-msg').textContent = authMessage(error); return; }
    await onSignedIn(u);
    showTransfer(true);
  } catch (err) {
    $('#login-msg').textContent = authMessage(err);
  } finally {
    btn.disabled = false;
  }
});
$('#login-have-code').addEventListener('click', () => showCodeForm());
$('#code-back').addEventListener('click', showLogin);
$('#login-skip').addEventListener('click', () => {
  setSkip(true);
  $('#login').classList.add('hidden');
  if (!state.profile.onboarded) setupOnboarding();
  renderAccount();
});

async function signInWithCode(text, msgEl) {
  const { user: u, error } = await cloud.signInWithCode(text);
  if (error) { msgEl.textContent = authMessage(error); return false; }
  await onSignedIn(u);
  return true;
}

$('#code-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#code-submit');
  btn.disabled = true;
  $('#code-msg').textContent = '';
  try {
    await signInWithCode($('#code-input').value, $('#code-msg'));
  } catch (err) {
    $('#code-msg').textContent = authMessage(err);
  } finally {
    btn.disabled = false;
  }
});

// 引き継ぎコードの表示（QR コードつき）
function showTransfer(first = false) {
  const code = cloud.savedCode();
  if (!code) { alert('この端末には引き継ぎコードが保存されていません。'); return; }
  $('#transfer-title').textContent = first ? '引き継ぎコードを保存してください' : '引き継ぎコード';
  $('#transfer-code').textContent = cloud.formatCode(code);
  $('#transfer-qr').replaceChildren(qrSvg(cloud.transferLink(code)));
  $('#transfer').classList.remove('hidden');
}
$('#transfer-close').addEventListener('click', () => $('#transfer').classList.add('hidden'));
$('#transfer-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(cloud.formatCode(cloud.savedCode()));
    $('#transfer-copy').textContent = 'コピーしました';
    setTimeout(() => { $('#transfer-copy').textContent = 'コードをコピー'; }, 2000);
  } catch { /* コピーできないときは画面のコードを書き写してもらう */ }
});
$('#transfer-renew').addEventListener('click', async () => {
  if (!confirm('新しい引き継ぎコードを作ります。今のコードは使えなくなります。\nほかの端末でログイン中のままなら、そちらはそのまま使えます。よろしいですか？')) return;
  try {
    await cloud.renewCode();
    showTransfer();
    alert('新しいコードにしました。保存し直してください。');
  } catch {
    alert('作り直せませんでした。通信できる場所で、もう一度試してください。');
  }
});

// 設定のアカウント欄
function renderAccount() {
  const card = $('#account-card');
  if (!card) return;
  if (!cloud.cloudConfigured()) {
    card.replaceChildren(el('h2', {}, 'アカウント'),
      el('p', { class: 'hint' }, 'クラウド同期はまだ準備中です。今は記録をこの端末の中だけに保存しています。'));
    return;
  }
  if (!user) {
    card.replaceChildren(el('h2', {}, 'アカウント'),
      el('p', { class: 'hint' }, 'クラウドを使うと、記録がクラウドに保存され、スマホと PC で同じ記録を使えます。機種変更しても消えません。名前やメールアドレスの登録はいりません。'),
      el('button', { type: 'button', class: 'primary', onclick: showLogin }, 'クラウドを使う'));
    return;
  }
  card.replaceChildren(
    el('h2', {}, 'アカウント'),
    el('p', { class: 'hint' }, syncStatus || syncedText() || '同期待ち'),
    el('button', { type: 'button', class: 'primary', onclick: () => showTransfer() }, '引き継ぎコード（別の端末で使う）'),
    el('div', { class: 'row', style: 'margin-top:8px' },
      el('button', { type: 'button', onclick: () => pushNow() }, '今すぐ同期'),
      el('button', { type: 'button', onclick: logout }, 'ログアウト')),
    el('button', { type: 'button', class: 'small danger ghost', style: 'margin-top:12px', onclick: removeAccount }, 'アカウントを削除'),
  );
}

async function logout() {
  if (!confirm('ログアウトしますか？\nこの端末の記録は消えます。続きを使うには引き継ぎコードが必要です。コードを保存してあるか確かめてから進めてください。')) return;
  if (unsynced()) await pushNow();
  // 送れていない記録が残っていたら、端末から消さない
  if (unsynced()) { alert('まだクラウドに送れていない記録があるため、ログアウトを中止しました。通信できる場所でもう一度試してください。'); return; }
  await cloud.signOut();
  user = null;
  // 別の人がこの端末を使ってもいいように、端末の記録を消す
  state = normalize({});
  syncBase = null;
  await forgetCopies();
  writeLocal();
  refreshAll();
  showLogin();
}

async function removeAccount() {
  if (!confirm('アカウントとクラウドの記録をすべて削除します。元に戻せません。よろしいですか？')) return;
  try {
    await cloud.deleteAccount();
    user = null;
    state = normalize({});
    syncBase = null;
    await forgetCopies();
    writeLocal();
    refreshAll();
    showLogin();
    alert('アカウントを削除しました');
  } catch {
    alert('削除できませんでした。通信できる場所で、もう一度試してください。');
  }
}

// QR コードで開かれたとき：アドレスの # の後ろにある引き継ぎコードを読み、すぐにアドレスから消す
function codeFromLink() {
  const m = location.hash.match(/^#t=([0-9A-Za-z-]+)$/);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return cloud.normalizeCode(m[1]);
}

async function initAuth() {
  const linkCode = codeFromLink();
  if (!cloud.cloudConfigured()) {
    renderAccount();
    if (!state.profile.onboarded) setupOnboarding();
    return;
  }
  try {
    const u = await cloud.currentUser();
    if (linkCode && (!u || cloud.savedCode() !== linkCode)) {
      // 別のアカウントでログイン中なら、確かめてから切り替える
      if (u && !confirm('引き継ぎコードのアカウントに切り替えますか？\n今のアカウントからはログアウトします（記録はクラウドに残ります）。')) {
        await onSignedIn(u);
        return;
      }
      if (u) { if ((state.sync.updatedAt || 0) > (state.sync.syncedAt || 0)) { user = u; await pushNow(); } await cloud.signOut(); user = null; }
      showCodeForm(cloud.formatCode(linkCode));
      if (await signInWithCode(linkCode, $('#code-msg'))) return;
      return; // 失敗したときは入力画面のまま（理由を表示）
    }
    if (u) { await onSignedIn(u); return; }
  } catch { /* オフラインなどで読み込めないときは、端末の中だけで使う */
    renderAccount();
    if (!state.profile.onboarded) setupOnboarding();
    return;
  }
  renderAccount();
  if (!skipLogin()) showLogin();
  else if (!state.profile.onboarded) setupOnboarding();
}

// ---------- トレーナーからの記録の取り込み（リンク） ----------
// アドレスの # の後ろ（#m=…）に、圧縮した記録とメニューを入れて渡す。# の後ろはサーバーに送られない
// 今の記録は消さずに足す：まだ入っていないセットだけ入れる。メニューと種目の設定は置き換える
function mergeFromLink() {
  const m = location.hash.match(/^#m=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return m[1];
}

async function decodeMerge(text) {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(stream).text());
}

async function applyMerge(text) {
  let data;
  try { data = await decodeMerge(text); } catch { alert('リンクの記録を読み込めませんでした'); return; }
  // 前にまとめた種目は、残した名前に直してから取り込む
  Object.entries(state.aliases).forEach(([from, to]) => renameExercise(data, from, to));
  // 同じ日の記録があるときは、まだ入っていないセットだけを足す（種目・重さ・回数・左右・アップが同じものは同じセットとみなす）
  const key = (x) => [x.exercise, x.weight, x.reps, x.side || '', x.warmup ? 1 : x.drop ? 2 : 0].join('|');
  const days = Object.entries(data.workouts || {}).filter(([, sets]) => Array.isArray(sets)).map(([d, sets]) => {
    const have = new Map();
    (state.workouts[d] || []).forEach((x) => have.set(key(x), (have.get(key(x)) || 0) + 1));
    const add = sets.filter((x) => { const n = have.get(key(x)) || 0; if (n) { have.set(key(x), n - 1); return false; } return true; });
    return [d, add];
  }).filter(([, add]) => add.length);
  const parts = [];
  if (days.length) parts.push(`記録 ${days.map(([d, add]) => `${d.slice(5).replace('-', '/')}の${add.length}件`).join('、')}`);
  if (data.menu) parts.push('メニュー');
  if (data.exercises?.length) parts.push('種目の設定');
  if (!parts.length) { alert('新しく取り込むものはありませんでした'); return; }
  if (!confirm(`トレーナーから、${parts.join('・')}を取り込みます。今の記録は消えません。よろしいですか？`)) return;
  days.forEach(([d, add]) => { state.workouts[d] = [...(state.workouts[d] || []), ...add]; });
  (data.exercises || []).forEach((e) => {
    const cur = state.exercises.find((x) => x.name === e.name);
    if (cur) Object.assign(cur, e); else state.exercises.push({ muscles: {}, custom: true, ...e });
  });
  if (data.menu) state.menu = { ...state.menu, ...data.menu, overrides: state.menu.overrides || {}, extras: { ...(state.menu.extras || {}), ...(data.menu.extras || {}) } };
  save();
  // 取り込んだセットで今の種目が終わっていたら、メニューの次の種目に進める（記録モードもそれに合わせる）
  pickExerciseForDay(true);
  refreshAll();
  alert('取り込みました');
}

// ---------- 今日の記録をコピー（トレーナーに送る用） ----------
function todayText(date = dateInput.value || today()) {
  const sets = (state.workouts[date] || []).filter((s) => !s.warmup);
  if (!sets.length) return '';
  const lines = [...groupByExercise(sets)].map(([name, list]) => `${name}：${list.map((s) => `${s.drop ? 'ドロップ' : ''}${s.side ? `${s.side}` : ''}${s.weight === 0 ? '自重' : `${s.weight}kg`}×${s.reps}${Number.isFinite(s.rir) && s.rir > 0 ? `（余力${s.rir}）` : ''}`).join('、')}`);
  const sc = allMenuDone(date) ? dayScore(date) : null;
  return `【WILL ${date}】\n${lines.join('\n')}${sc ? `\n採点 ${sc.total}点（${sc.word}）` : ''}`;
}
async function copyToday() {
  const text = todayText();
  if (!text) { alert('この日の記録はまだありません'); return; }
  try { await navigator.clipboard.writeText(text); alert('今日の記録をコピーしました。トレーナーとのチャットに貼り付けてください。'); }
  catch { prompt('下の文字をコピーして、トレーナーとのチャットに貼り付けてください', text); }
}

// ---------- 起動 ----------
function refreshAll() {
  renderGoalBadge();
  renderExerciseOptions();
  pickExerciseForDay();
  renderLog();
  const active = document.querySelector('.tabbar button.on')?.dataset.tab;
  renderers[active]?.();
  askSameExercise();
}

hydrateIcons();
refreshAll();
syncSide(); renderSuggestion({ keepInputs: true });
const mergeData = mergeFromLink();
offerBackup().catch(() => {}).then(initAuth).catch(() => {}).finally(() => { if (mergeData) applyMerge(mergeData); });
syncFocus();
restoreTimer();
// 写真の画面で選んだ「気になる部位」を受け取り、おすすめを出す
{
  let look = null;
  try { look = JSON.parse(localStorage.getItem('will-look') || 'null'); localStorage.removeItem('will-look'); } catch { /* 無視 */ }
  if (Array.isArray(look)) {
    state.profile.focus = look.filter((m) => MUSCLES[m]);
    save();
    showTab('analysis');
    $('#look-card')?.scrollIntoView({ block: 'center' });
  }
}

// オフラインで使えるようにし、データが消されにくいようにする
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg?.update().catch(() => {}); });
  }).catch(() => {});
  // 開いたまま新しい版が出たら知らせる（閉じて開き直さなくても使えるように）
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) showToast('WILL が新しくなりました', ['更新する', () => location.reload()]); });
}
navigator.storage?.persist?.().catch(() => {});

// iPhone でダブルタップしても拡大しないようにする（CSS だけでは効かない画面があるため）
// 2回目のタップの拡大を止め、そのタップはふつうの「押した」として扱う（＋／−の連打はそのまま効く）
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEnd <= 350 && e.touches.length === 0 && !e.target.closest('input, textarea, select')) {
    e.preventDefault();
    const el = e.target.closest('button, a, label, [role="button"]') || e.target;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
  }
  lastTouchEnd = now;
}, { passive: false });
