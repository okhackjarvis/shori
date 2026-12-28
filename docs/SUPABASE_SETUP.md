# ログイン（Supabase）の準備

WILL のログインとクラウド同期には [Supabase](https://supabase.com)（無料プランで使えます）を使います。次の手順は一度だけです。

## 1. プロジェクトを作る

1. https://supabase.com で「Start your project」→ GitHub アカウントでサインイン
2. 「New project」を押す
   - Name：`will`
   - Database Password：「Generate a password」で作ってメモしておく（アプリには使いません）
   - Region：`Northeast Asia (Tokyo)`
3. 「Create new project」。1〜2分待つ

## 2. 表を作る

1. 左のメニューの「SQL Editor」を開く
2. このリポジトリの `supabase/schema.sql` の中身を全部貼り付けて「Run」
3. 「Success. No rows returned」と出れば OK

## 3. ログインの設定

アカウントは「引き継ぎコード」方式です。名前やメールアドレスはあずからず、アプリが内部用のアドレス（`t〇〇〇@users.will-kintore.app`、メールは送らない）と、ランダムな16文字の合言葉を自動で作って登録します。

「Authentication」の中で、次のようにします（名前は画面の更新で少し変わることがあります）。

| 場所 | 設定 |
|---|---|
| Sign In / Providers → Email | **Confirm email をオフ**（内部用アドレスなのでメールは届かない。オンだと始められない） |
| Sign In / Providers → Email | **Minimum password length を 16**（合言葉は必ず16文字。これより弱いものを受け付けない） |
| Sign In / Providers → Email | **Password requirements は「No required characters」**（合言葉は数字と英字がランダムに並ぶので、片方がないこともある） |
| Sign In / Providers | **Allow new users to sign up をオン**。Email 以外（Phone、Anonymous など）はオフのまま |
| Rate Limits | 初期値のまま（ログインの試行回数を制限している） |
| URL Configuration | Site URL：`https://okhackjarvis.github.io/shori/`（メールは送らないが、念のため公開先だけにしておく） |

あわせて、**GitHub と Supabase のアカウントの2段階認証（2FA）をオン**にしてください。どちらかのアカウントを乗っ取られると、アプリを書き換えられてしまうためです。

- GitHub：右上のアイコン →「Settings」→「Password and authentication」→「Enable two-factor authentication」
- Supabase：右上のアイコン →「Account preferences」→「Multi-factor authentication」

## 4. 接続先を `js/config.js` に書く

1. 左下の歯車「Project Settings」→「API」（または「Data API」と「API Keys」）
2. 次の2つをコピー
   - Project URL（`https://xxxx.supabase.co`）
   - anon public キー（`eyJ...` で始まる長い文字列）
3. `js/config.js` に貼り付ける

```js
export const SUPABASE_URL = 'https://xxxx.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJ...';
```

anon キーは公開してよいキーです（アプリの中に入れて使う前提のもの）。記録は表の権限設定（RLS）で、本人しか読み書きできないようにしています。
**service_role キー（新しい画面では secret キー）は絶対に貼らないでください**（すべてのデータを操作できてしまいます）。間違えて貼っても、アプリは使わずにエラーを出すようにしています。

## しくみ（安全のために気をつけていること）

- **個人情報をあずからない**：名前・メールアドレス・電話番号は使わない。クラウドにあるのは記録だけ
- **引き継ぎコード**：はじめたときに、ID（8文字）と合言葉（16文字）をランダムに作る。2つをつなげた24文字が引き継ぎコード。合言葉は80ビット分のランダムさがあり、総当たりでは当てられない
- **QR コード**：引き継ぎ用のリンク（`…/shori/#t=コード`）を QR にする。コードは `#` の後ろなのでサーバーには送られず、開いたらすぐにアドレスから消す。QR はアプリの中で作る（外部のサービスにコードを送らない）
- **コードを作り直せる**：人に見られたかもしれないときは、設定から作り直すと古いコードは使えなくなる
- **記録は本人だけ**：表に行レベルセキュリティ（RLS）をかけ、ログインした本人の行しか読み書きできない。ログインしていない人は表に触れない
- **外部のスクリプトを読まない**：ログイン用ライブラリは npm の公式版をそのまま `vendor/` に置いて使う。Content-Security-Policy で、このサイト以外のスクリプトを実行できないようにしている
- **ログアウトすると端末の記録を消す**：共用の端末でも、次の人に記録が見えない（クラウドには残る）
- 1人あたりの保存容量に上限（2MB）をつけている
- 弱点：コードをなくして、ログイン中の端末もなくすと、記録は取り戻せない（メールがないので本人確認ができない）。そのため、はじめたときにコードの保存をうながしている

## 補足

- 無料プランのプロジェクトは、1週間アクセスがないと一時停止します（ダッシュボードから再開できます）。
- 体の写真はクラウドに送らず、これまでどおり端末の中だけに保存します（ログアウトしても消えないので、共用の端末では写真の画面で削除してください）。

## 休憩終了の通知（アプリを閉じていても届く）

関数を先に、SQL をあとに入れます。

1. 左のメニューの「Edge Functions」→「Deploy a new function」→「Via Editor」
2. 名前を `rest-alarm` にし、中身を全部消して `supabase/functions/rest-alarm/index.ts` を貼り付け →「Deploy function」
3. その関数の設定（Details / Settings）で **Verify JWT をオフ** にして保存
4. 「SQL Editor」に `supabase/rest-alarm.sql` を全部貼り付けて「Run」
5. ホーム画面のアイコンから WILL を開き、設定 → 休憩タイマー →「画面を消しても、別のアプリでも通知する」をオン →「通知を試す」

通知用の鍵は関数が自動で作り、利用者から見えない表（`push_keys`）にしまいます。コピーや貼り付けは要りません。
