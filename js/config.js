// クラウド同期（Supabase）の設定。
// Supabase のプロジェクトを作ったら、Project URL と anon public キーをここに入れる（手順：docs/SUPABASE_SETUP.md）。
// anon キーは公開して大丈夫なキー。データは supabase/schema.sql の行レベルセキュリティで本人以外読めない。
// 空のままなら、ログインなしで、これまでどおり端末の中だけで動く。
export const SUPABASE_URL = 'https://fbdwoquprjgrmivofksd.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_d2-CRoDFcOboT2QKadb_WQ_dVHu6VSq';
// アフィリエイトの ID（リンクに載る公開の番号で、秘密ではない）。空のあいだは、ふつうの検索ページへのリンクになる。
// amazon：アソシエイトの ID（例 xxxx-22）／ rakuten：楽天アフィリエイト ID
export const AFFILIATE = { amazon: '', rakuten: '' };
