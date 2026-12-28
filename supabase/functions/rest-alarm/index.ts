// 休憩終了の通知を送る（アプリを閉じていても、画面が消えていても届くように）
//   GET  … 通知の登録に使う公開鍵を返す（最初の1回だけ鍵を作り、push_keys にしまう）
//   POST … もうすぐ終わる休憩（rest_alarms）を探し、時刻ちょうどに送る。pg_cron が10秒ごとに呼ぶ
// だれが呼んでも「予定どおりに送る」以外のことは起きないので、呼び出しにログインは要らない（Verify JWT はオフ）
import webpush from 'npm:web-push@3.6.7';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || (Object.values(secretKeys)[0] as string);
const SITE = 'https://okhackjarvis.github.io/shori/';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
// 送り先は、ブラウザ各社の通知サーバーだけ
const HOSTS = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function db(path: string, init: RequestInit = {}) {
  const auth: Record<string, string> = { apikey: KEY };
  if (!KEY.startsWith('sb_')) auth.Authorization = `Bearer ${KEY}`;
  const res = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...auth, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`db ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function keys(): Promise<{ public_key: string; private_key: string }> {
  const read = async () => (await db('push_keys?id=eq.1&select=public_key,private_key'))[0];
  const found = await read();
  if (found) return found;
  const k = webpush.generateVAPIDKeys();
  // 同時に2回作られても、先に入ったほうを使う
  await db('push_keys?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ id: 1, public_key: k.publicKey, private_key: k.privateKey }) });
  return await read();
}

type Alarm = { user_id: string; fire_at: string; label: string; subscription: webpush.PushSubscription };

async function send(a: Alarm, k: { public_key: string; private_key: string }) {
  const due = Date.parse(a.fire_at);
  await new Promise((r) => setTimeout(r, Math.max(0, due - Date.now())));
  // 送る直前に消す。止めた・時間を変えた・ほかの呼び出しが送ったときは、何も消えないので送らない
  const mine = await db(`rest_alarms?user_id=eq.${a.user_id}&fire_at=eq.${encodeURIComponent(a.fire_at)}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  if (!mine?.length || Date.now() - due > 60_000 || !HOSTS.test(a.subscription.endpoint)) return;
  const d = webpush.generateRequestDetails(a.subscription, JSON.stringify({ title: '休憩終了', body: a.label }), {
    vapidDetails: { subject: SITE, publicKey: k.public_key, privateKey: k.private_key }, TTL: 60, urgency: 'high',
  });
  const res = await fetch(d.endpoint, { method: 'POST', headers: d.headers as Record<string, string>, body: d.body });
  if (!res.ok) console.error('push', res.status, (await res.text()).slice(0, 200));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    const k = await keys();
    if (req.method === 'GET') return json({ key: k.public_key });
    const until = new Date(Date.now() + 12_000).toISOString();
    const alarms: Alarm[] = await db(`rest_alarms?fire_at=lte.${encodeURIComponent(until)}&select=*`);
    const done = await Promise.allSettled(alarms.map((a) => send(a, k)));
    done.forEach((r) => r.status === 'rejected' && console.error(r.reason));
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
