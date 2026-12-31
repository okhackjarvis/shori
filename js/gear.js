// 種目に合う筋トレ道具（筋トレ用品だけ）。食品・サプリは出さない。
// アフィリエイトの ID（js/config.js の AFFILIATE）が空のあいだは、ただの検索ページへのリンクになる
import { AFFILIATE } from './config.js';

const GEAR = [
  [/ラットプル|懸垂|チンニング|ロウ|ロー(?!プ|テ)|デッドリフト|シュラッグ/, 'パワーグリップ', '握力より先に、背中を使い切りたいとき'],
  [/デッドリフト|^(?!ブルガリアン).*スクワット/, 'トレーニングベルト', '重い重さで、お腹に力を入れやすくする'],
  [/ベンチプレス|ショルダープレス|ダンベルプレス|インクライン|スミス/, 'リストラップ', '重い重さで、手首がぶれるとき'],
  [/ディップス|懸垂|チンニング/, 'ディッピングベルト', '自重で軽くなってきて、おもりを足すとき'],
  [/腕立て/, 'プッシュアップバー', '床より深く下ろしたいとき'],
  [/クランチ|腹筋|プランク|レッグレイズ|シットアップ/, 'トレーニングマット', '床が硬くて、背中が当たるとき'],
  [/スクワット|レッグプレス/, 'ニースリーブ', 'ひざまわりを温かく保ちたいとき'],
];
export const gearFor = (name) => (name ? GEAR.filter(([re]) => re.test(name)).slice(0, 2).map(([, label, why]) => ({ label, why })) : []);

const amazonId = /^[\w-]+-22$/.test(AFFILIATE.amazon) ? AFFILIATE.amazon : '';
const rakutenId = /^[\w.]+$/.test(AFFILIATE.rakuten) ? AFFILIATE.rakuten : '';
// 広告のリンクになっているか（なっていたら、画面に「広告」と出す）
export const hasAds = !!(amazonId || rakutenId);
export function gearLinks(label) {
  const q = encodeURIComponent(`${label} 筋トレ`);
  const rakuten = `https://search.rakuten.co.jp/search/mall/${q}/`;
  return [
    { shop: 'Amazon', ad: !!amazonId, url: `https://www.amazon.co.jp/s?k=${q}${amazonId ? `&tag=${amazonId}` : ''}` },
    { shop: '楽天', ad: !!rakutenId, url: rakutenId ? `https://hb.afl.rakuten.co.jp/hgc/${rakutenId}/?pc=${encodeURIComponent(rakuten)}` : rakuten },
  ];
}
