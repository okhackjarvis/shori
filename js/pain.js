// 「痛い」：痛い場所ごとに、どの種目が負担になりやすいかの目安（0 = ほぼなし、1 = 軽め、2 = ふつう、3 = 大きい）
// 診断ではない。原因は分からないので「安全」とは言わず、増やさない・軽く試す・受診をすすめる、だけに使う
export const PAIN_PARTS = { shoulder: '肩', elbow: '肘', wrist: '手首', back: '腰', knee: '膝' };

// 痛い間は「もっとやろう」と言わない部位
export const PAIN_MUSCLES = { shoulder: ['shoulders', 'chest'], elbow: ['biceps', 'triceps'], wrist: [], back: ['hamstrings', 'glutes'], knee: ['quads'] };

const LEG = /レッグ|スクワット|ランジ|ブルガリアン|カーフ|サイ$|アダクター|アブダクター|ヒップ|デッドリフト|ルーマニアン/;
export function painLoad(part, name, muscles = {}) {
  const m = (k) => muscles[k] || 0;
  const leg = LEG.test(name);
  if (part === 'shoulder') {
    if (/リア|フェイスプル/.test(name)) return 1;
    if (/ディップス|アップライト|オーバーヘッド|フレンチ|プルオーバー|チンニング|チンアップ|懸垂|ミリタリー/.test(name)) return 3;
    // 胸や肩で「押す」種目どうしは、代わりに出さない（押すと痛いことが多いため）
    if (/ショルダープレス|ベンチ|サイベックス|腕立て/.test(name) || (/プレス|スミス/.test(name) && !leg) || ((m('chest') >= 1 || m('shoulders') >= 1) && m('triceps') > 0)) return 3;
    if (m('shoulders') >= 1 || m('chest') >= 1 || /ラットプル|プルダウン|ライイング|スカルクラッシャー/.test(name)) return 2;
    if (/デッドリフト|ルーマニアン|スクワット/.test(name) && !/マシン|V/.test(name)) return 1;
    return m('back') >= 1 || m('shoulders') > 0 ? 1 : 0;
  }
  if (part === 'elbow') {
    if (/ライイング|スカルクラッシャー|フレンチ|プリーチャー|ディップス|ナローベンチ|バーベルカール|オーバーヘッドエクステンション/.test(name)) return 3;
    if (m('biceps') >= 1 || m('triceps') >= 1 || /チンニング|懸垂|チンアップ/.test(name)) return 2;
    return m('biceps') > 0 || m('triceps') > 0 ? 1 : 0;
  }
  if (part === 'wrist') {
    if (leg) return /デッドリフト|ルーマニアン|ダンベル|ブルガリアン/.test(name) ? 1 : 0;
    if (/バーベルカール|リスト|腕立て|アップライト/.test(name)) return 3;
    if (/ベンチ|ディップス|プレス|カール|ライイング|インクライン/.test(name)) return 2;
    return m('back') > 0 || m('chest') > 0 || m('shoulders') > 0 || m('triceps') > 0 ? 1 : 0;
  }
  if (part === 'back') {
    if (/デッドリフト|ルーマニアン|ベントオーバー|グッドモーニング|バックエクステンション|バーベルロウ/.test(name)) return 3;
    if (/スクワット/.test(name)) return /V|ハック|スミス|ブルガリアン/.test(name) ? 2 : 3;
    if (/レッグプレス|ダンベルロウ|Tバー|クランチ|シットアップ|レッグレイズ|ランジ|ブルガリアン|ヒップスラスト|ミリタリー/.test(name)) return 2;
    return /ショルダープレス|ロウ|ロー/.test(name) ? 1 : 0;
  }
  if (part === 'knee') {
    if (/スクワット|ランジ|ブルガリアン|レッグエクステンション/.test(name)) return 3;
    if (m('quads') >= 1) return 2;
    return m('hamstrings') > 0 || m('glutes') > 0 || m('calves') > 0 ? 1 : 0;
  }
  return 0;
}

// 動きの動画をさがすリンク（外の YouTube を開く。種目名だけを渡す）
// 「片手」「片脚ずつ」などは自分のやり方として付けた言葉なので、外して元の動きをさがす
export const howToName = (name) => name.replace(/(片手|片腕|片脚|片足)(ずつ)?/g, ' ').replace(/[（）()]/g, ' ').replace(/\s+/g, ' ').trim() || name;
export const howToUrl = (name) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${howToName(name)} やり方 筋トレ`)}`;
