// 穴の色分け(表示と対応表のためのグループ分け。駆動制御はしない)
export const GROUP_MODES = { none: '色分けしない', height: '高さ(リング)ごと', azimuth: '方位(向き)ごと', number: '番号順に等分' };
export const GROUP_COLORS = ['#e6550d', '#1f77d4', '#2ca02c', '#b0399a', '#c9a100', '#00999e', '#8c564b', '#6b6ecf'];
export const groupName = (i) => 'ABCDEFGH'[i];

export function groupOf(p, dirs) {
  const N = dirs.length, n = Math.min(p.groups, N);
  if (p.groupMode === 'none' || !N) return null;
  if (p.groupMode === 'number') return dirs.map((_, i) => Math.floor((i * n) / N));
  if (p.groupMode === 'azimuth') {
    return dirs.map((u) => {
      if (Math.hypot(u[0], u[1]) < 1e-9) return 0;
      const psi = (Math.atan2(u[1], u[0]) + 2 * Math.PI) % (2 * Math.PI);
      return Math.min(p.groups - 1, Math.floor((psi / (2 * Math.PI)) * p.groups + 1e-9));
    });
  }
  // 高さ: 同じ高さの穴は同じグループにしたまま、個数がなるべく均等になるように区切る
  const levels = new Map();
  dirs.forEach((u, i) => {
    const key = u[2].toFixed(4);
    if (!levels.has(key)) levels.set(key, []);
    levels.get(key).push(i);
  });
  const sorted = [...levels.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map((e) => e[1]);
  const out = new Array(N);
  if (sorted.length < n * 2 && sorted.length >= N * 0.8) {
    // 段がそろっていない配置は、低い順に等分
    sorted.flat().forEach((i, k) => { out[i] = Math.floor((k * n) / N); });
    return out;
  }
  // 連続する段を k 個に区切る。個数の二乗和が最小の区切りを選ぶ
  const L = sorted.length, k = Math.min(n, L), sum = [0];
  for (const level of sorted) sum.push(sum.at(-1) + level.length);
  const cost = [sum.map((v) => (v ? v * v : Infinity))], cut = [[]];
  for (let g = 1; g < k; g++) {
    cost.push(sum.map(() => Infinity)); cut.push([]);
    for (let j = g + 1; j <= L; j++) for (let i = g; i < j; i++) {
      const v = cost[g - 1][i] + (sum[j] - sum[i]) ** 2;
      if (v < cost[g][j]) { cost[g][j] = v; cut[g][j] = i; }
    }
  }
  for (let g = k - 1, j = L; g >= 0; g--) {
    const i = g ? cut[g][j] : 0;
    for (const level of sorted.slice(i, j)) for (const h of level) out[h] = g;
    j = i;
  }
  return out;
}
