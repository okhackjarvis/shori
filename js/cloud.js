// ログインとクラウド同期（Supabase）。設定がないとき・読み込めないときは null を返し、アプリは端末の中だけで動く
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// ライブラリは外部の配信サービスから読まず、このサイトに置いたもの（npm の公式版をそのままコピー）を使う
const SDK_PATH = 'vendor/supabase-2.45.4.js';
let client = null;

// 公開してよいキー（anon / publishable）だけを使う。管理者用のキーが書かれていたら使わない
function isSecretKey(key) {
  if (key.startsWith('sb_secret_')) return true;
  try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
}
const keyIsSafe = !!SUPABASE_ANON_KEY && !isSecretKey(SUPABASE_ANON_KEY);
if (SUPABASE_ANON_KEY && !keyIsSafe) console.error('js/config.js に管理者用のキーが書かれています。anon public キーに差し替えてください。');

export const cloudConfigured = () => !!(SUPABASE_URL.startsWith('https://') && keyIsSafe);

function loadSdk() {
  if (window.supabase?.createClient) return Promise.resolve(window.supabase);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SDK_PATH;
    s.onload = () => (window.supabase?.createClient ? resolve(window.supabase) : reject(new Error('sdk')));
    s.onerror = () => reject(new Error('sdk'));
    document.head.append(s);
  });
}

export async function getClient() {
  if (!cloudConfigured()) return null;
  if (client) return client;
  // オフラインでもアプリ本体は動くように、ここで必要になったときだけ読み込む
  const { createClient } = await loadSdk();
  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    // メールのリンクは使わないので、アドレスバーからログイン情報を読む機能は切っておく
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return client;
}

export async function currentUser() {
  const c = await getClient();
  if (!c) return null;
  const { data } = await c.auth.getSession();
  return data.session?.user || null;
}

// ---------- 引き継ぎコードのアカウント ----------
// 名前・メールアドレスなどの個人情報は一切あずからない。
// はじめたときに「番号（ID）」と「合言葉」をランダムに作り、その2つをつなげたものが引き継ぎコードになる。
// Supabase のログインはメールアドレスの形が必要なので、ID から内部用のアドレスを作って使う（メールは送らない・届かない）。
const ID_LEN = 8;
const SECRET_LEN = 16; // 32種類の文字 × 16桁 = 80ビット。総当たりでは当てられない長さ
const CODE_LEN = ID_LEN + SECRET_LEN;
// 読み間違えやすい 0/O・1/I/L・U を除いた32文字（Crockford Base32）
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const INTERNAL_EMAIL_DOMAIN = 'users.will-kintore.app';
const CODE_KEY = 'will-transfer-code';

function randomChars(n) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => ALPHABET[b % 32]).join(''); // 256 は 32 で割り切れるので偏りなし
}

// 入力された引き継ぎコードをそろえる：空白・ハイフンを除き、大文字にし、読み間違えやすい文字を直す
export function normalizeCode(text) {
  const s = (text || '').normalize('NFKC').toUpperCase().replace(/[\s\-ー]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  return s.length === CODE_LEN && [...s].every((ch) => ALPHABET.includes(ch)) ? s : null;
}

// 見やすいように4文字ずつ区切る
export const formatCode = (code) => code.match(/.{1,4}/g).join('-');

const emailFor = (code) => `t${code.slice(0, ID_LEN).toLowerCase()}@${INTERNAL_EMAIL_DOMAIN}`;
const secretOf = (code) => code.slice(ID_LEN);

// この端末に引き継ぎコードを覚えておく（設定画面でいつでも見られるように）。ログイン情報と同じ場所・同じ扱い
export const savedCode = () => { try { return localStorage.getItem(CODE_KEY); } catch { return null; } };
const saveCode = (code) => { try { code ? localStorage.setItem(CODE_KEY, code) : localStorage.removeItem(CODE_KEY); } catch { /* 無視 */ } };

// 新しいアカウントを作る
export async function createAccount() {
  const c = await getClient();
  for (let i = 0; i < 3; i++) {
    const code = randomChars(CODE_LEN);
    const { data, error } = await c.auth.signUp({ email: emailFor(code), password: secretOf(code) });
    if (!error && data?.session) { saveCode(code); return { user: data.user, code }; }
    // ID がたまたま使われていた（ほぼ起きない）ときだけ作り直す
    if (!/already registered/i.test(error?.message || '')) return { user: null, error: error || new Error('no session') };
  }
  return { user: null, error: new Error('retry') };
}

// 引き継ぎコードでログインする
export async function signInWithCode(text) {
  const code = normalizeCode(text);
  if (!code) return { user: null, error: new Error('bad code') };
  const c = await getClient();
  const { data, error } = await c.auth.signInWithPassword({ email: emailFor(code), password: secretOf(code) });
  if (!error) saveCode(code);
  return { user: data?.user || null, error };
}

// 引き継ぎコードを作り直す（ID はそのままで合言葉だけ変える。古いコードは使えなくなる）
export async function renewCode() {
  const old = savedCode();
  if (!old) throw new Error('no code');
  const code = old.slice(0, ID_LEN) + randomChars(SECRET_LEN);
  const c = await getClient();
  const { error } = await c.auth.updateUser({ password: secretOf(code) });
  if (error) throw error;
  saveCode(code);
  return code;
}

// 引き継ぎ用のリンク（QR コードに入れる）。コードは # の後ろに置くので、サーバーには送られない
export const transferLink = (code) => `${location.origin}${location.pathname}#t=${code}`;

export async function signOut() {
  const c = await getClient();
  if (c) await c.auth.signOut();
  saveCode(null);
}

export async function onAuthChange(fn) {
  const c = await getClient();
  if (c) c.auth.onAuthStateChange((event, session) => fn(event, session?.user || null));
}

// 記録は1人1行（user_data テーブル）に JSON でまとめて保存する
export async function pull(userId) {
  const c = await getClient();
  const { data, error } = await c.from('user_data').select('data, updated_at').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data ? { data: data.data, updatedAt: Date.parse(data.updated_at), rev: data.updated_at } : null;
}

// rev：直前に読んだクラウドの版。そのあいだに別の端末が保存していたら、上書きせず false を返す
export async function push(userId, data, updatedAt, rev = null) {
  const c = await getClient();
  const row = { data, updated_at: new Date(updatedAt).toISOString() };
  if (!rev) {
    const { error } = await c.from('user_data').insert({ user_id: userId, ...row });
    if (error?.code === '23505') return false; // 別の端末が先に作っていた
    if (error) throw error;
    return true;
  }
  const { data: done, error } = await c.from('user_data').update(row).eq('user_id', userId).eq('updated_at', rev).select('user_id');
  if (error) throw error;
  return done.length > 0;
}

export async function deleteAccount() {
  const c = await getClient();
  const { error } = await c.rpc('delete_user');
  if (error) throw error;
  await c.auth.signOut();
  saveCode(null);
}

// ---------- 休憩終了の通知（アプリを閉じていても届く。supabase/rest-alarm.sql と functions/rest-alarm） ----------
export async function alarmKey() {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/rest-alarm`, { cache: 'no-store' });
  if (!res.ok) throw new Error('not ready');
  return (await res.json()).key;
}
export async function setAlarm(userId, fireAt, label, subscription) {
  const c = await getClient();
  const { error } = await c.from('rest_alarms').upsert({ user_id: userId, fire_at: new Date(fireAt).toISOString(), label: label.slice(0, 80), subscription });
  if (error) throw error;
}
export async function clearAlarm(userId) {
  const c = await getClient();
  const { error } = await c.from('rest_alarms').delete().eq('user_id', userId);
  if (error) throw error;
}

// ---------- 「ここ直してほしい」（supabase/suggestions.sql） ----------
export async function sendSuggestion(body) {
  const c = await getClient();
  const { error } = await c.from('suggestions').insert({ body });
  if (error) throw error;
}
export async function mySuggestions() {
  const c = await getClient();
  const { data, error } = await c.from('suggestions').select('id, body, status, created_at').order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  return data;
}
