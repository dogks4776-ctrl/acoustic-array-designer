// 入力欄の説明と、3D上で強調する場所
import { derive, dirOf } from './layout.js';

export const HELP = {
  Di: '半球の内側の直径です。スピーカーはこの球の中心を向きます。',
  depth: 'ふちから底までの深さです。内半径と同じにすると、ちょうど半球になります。',
  thick: 'ドームの壁の厚さです。',
  base: 'ドームを置くための台を付けます。',
  posts: '同じドーム2枚を向かい合わせるための耳を、ふちの4か所に付けます。',
  gap: '向かい合わせるときの、ふちとふちの間隔です。',
  d: 'スピーカー1個の直径です。',
  clearance: '穴をスピーカーより大きくする量(直径の差)です。きつければ増やします。',
  count: '置くスピーカーの数です。右の「最大数」まで置けます。',
  layout: '同心円リングがおすすめです。このアプリで一番密に詰められ、研究では密に詰めるほど縦の保持力が上がる傾向がありました。',
  hole: '段付き穴は奥で止まります。貫通穴は止まりません。',
  pocket: '内側の面から、段(止まる所)までの深さです。',
  wire: '段の奥を抜ける、端子と配線のための穴の直径です。',
  bodyH: 'スピーカーの高さです。穴より高いと、内側に出る分を考えて配置します。',
  standH: '土台の底から、ドームの突起が載る面までの高さです。低くするとドームの下のすき間が減ります。60〜200 mm。',
  pegHole: '土台の円柱(8 mm)にはめる穴の直径です。土台試験片を印刷して、ちょうどよいものを選んでください。',
  standTabs: '使い回せる土台の円柱に上からはめるための突起を、ふちの4か所に付けます。内径160 mmまで。',
  autoGap: '穴が少ないときに、一番外の穴が約41度に来るまで間隔を広げます。浮きやすさを保証するものではありません。',
  ribs: '穴の中に縦の細い筋を3本付けて、スピーカーを軽く締めて保持します。',
  fit: '突起がスピーカーに食い込む量(直径の差)です。大きいほどきつくなります。まず試験片で確かめてください。',
  chamfer: '穴の入口の角を斜めに落として、スピーカーを入れやすくします。壁が薄いと自動で小さくします。',
  stepNumbers: 'STEPにも穴番号を彫ります。出力に時間がかかります。',
  wall: 'となり合う穴の間に、最低限残す壁の厚さです。',
  split: '大きいドームを小さい部品に分けて印刷します。黄色い面で切ります。',
  pins: '切り口に穴を開け、ピンを差して位置を合わせます。',
  numbers: '穴のそばの外側に番号を彫ります。',
  groupMode: '穴を色と記号で分けて表示します。表示と対応表だけで、駆動の制御はしません。',
  groups: '分けるグループの数です。',
  quality: '細かいほど丸い面がなめらかになり、ファイルが大きくなります。',
};

// 強調表示する線・輪・面
export function highlightOf(name, p, dirs, result) {
  const g = derive(p);
  const rimIn = Math.sqrt(g.Ri ** 2 - g.zRim ** 2), rimOut = Math.sqrt(g.Ro ** 2 - g.zRim ** 2);
  const at = (u, r) => u.map((v) => v * r);
  const rings = (r, dist) => dirs.map((u) => ({ at: at(u, dist), normal: u, r }));
  const circle = (r, z) => ({ at: [0, 0, z], normal: [0, 0, 1], r });
  switch (name) {
    case 'Di': return { lines: [[[-rimIn, 0, g.zRim], [rimIn, 0, g.zRim]]], rings: [circle(rimIn, g.zRim)] };
    case 'depth': return { lines: [[[0, 0, g.zRim], [0, 0, -g.Ri]]] };
    case 'thick': return { lines: [0, 90, 180, 270].map((d) => { const c = Math.cos(d * Math.PI / 180), s = Math.sin(d * Math.PI / 180); return [[rimIn * c, rimIn * s, g.zRim], [rimOut * c, rimOut * s, g.zRim]]; }) };
    case 'd': case 'clearance': return { rings: rings(g.a, g.Ri - 0.3) };
    case 'wire': return p.hole === 'step' ? { rings: rings(p.wire / 2, g.Ro + 0.3) } : {};
    case 'pocket': return p.hole === 'step' ? { rings: rings(g.a, g.Ri + p.pocket) } : {};
    case 'bodyH': return { lines: dirs.map((u) => [at(u, g.Ri + p.pocket - p.bodyH), at(u, g.Ri + p.pocket)]) };
    case 'wall': {
      // 一番近い2つの穴の間
      let best = -2, pair;
      for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
        const d = dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1] + dirs[i][2] * dirs[j][2];
        if (d > best) { best = d; pair = [dirs[i], dirs[j]]; }
      }
      return pair ? { rings: pair.map((u) => ({ at: at(u, g.Ri - 0.3), normal: u, r: g.a })), lines: [pair.map((u) => at(u, g.Ri - 0.5))] } : {};
    }
    case 'ribs': case 'fit': return { rings: rings(g.a, g.Ri + (p.hole === 'step' ? p.pocket : p.thick) / 2) };
    case 'chamfer': return { rings: rings(g.a, g.Ri - 0.3) };
    case 'count': case 'layout': case 'numbers': return { rings: rings(g.a, g.Ri - 0.3) };
    case 'split': case 'pins': return p.split === 1 ? {} : { planes: (p.split === 2 ? [[0, 1, 0]] : [[0, 1, 0], [1, 0, 0]]).map((normal) => ({ normal, size: g.Ro * 2.3, z: (g.zRim - g.Ro) / 2 })) };
    case 'gap': case 'posts': return { rings: [circle(rimOut, g.zRim)], lines: p.posts ? [[[rimOut + 7, 0, g.zRim], [rimOut + 7, 0, g.zRim + p.gap]]] : [] };
    default: return {};
  }
}
