// 끌기 경로를 도로 연결 명령으로 바꾼다 (SPEC 8절). Phaser와 DOM 없이 돈다.
import type { Cell, Command, Site } from '@mileage/rules';

// 칸 하나에 무엇이 있는지. 길 찾기와 입구 고르기에 쓴다.
export type Spot =
  | { kind: 'free' }
  | { kind: 'house' }
  | { kind: 'site'; site: number; entrance: number }
  | { kind: 'block' };

export type BoardMap = {
  w: number;
  h: number;
  sites: Site[];
  at: (c: Cell) => Spot;
};

type Snap = {
  size: { w: number; h: number };
  houses: { x: number; y: number }[];
  sites: Site[];
  roundabouts: Cell[];
};

export function boardMap(s: Snap): BoardMap {
  const { w, h } = s.size;
  const spots = new Map<number, Spot>();
  const k = (x: number, y: number) => y * w + x;
  for (const hs of s.houses) spots.set(k(hs.x, hs.y), { kind: 'house' });
  s.sites.forEach((site, i) => {
    for (let y = site.y; y < site.y + site.h; y++) for (let x = site.x; x < site.x + site.w; x++) spots.set(k(x, y), { kind: 'site', site: i, entrance: -1 });
    site.entrances.forEach((e, j) => spots.set(k(e.in[0], e.in[1]), { kind: 'site', site: i, entrance: j }));
  });
  // 회전교차로의 고리는 도로처럼 이을 수 있지만 가운데 칸은 막혀 있다.
  for (const [x, y] of s.roundabouts) spots.set(k(x, y), { kind: 'block' });
  const free: Spot = { kind: 'free' };
  return {
    w,
    h,
    sites: s.sites,
    at: ([x, y]) => (x < 0 || y < 0 || x >= w || y >= h ? { kind: 'block' } : (spots.get(k(x, y)) ?? free)),
  };
}

const same = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1];
const inside = (m: BoardMap, [x, y]: Cell) => x >= 0 && y >= 0 && x < m.w && y < m.h;

// 대각선을 허용한 거리. 대각선 한 칸은 √2로 센다.
export function octile(a: Cell, b: Cell): number {
  const dx = Math.abs(a[0] - b[0]);
  const dy = Math.abs(a[1] - b[1]);
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

// a에서 b까지의 곧은 칸 줄. 같은 칸이 두 번 나오지 않고 이웃한 칸끼리 이어진다.
export function line(a: Cell, b: Cell): Cell[] {
  const out: Cell[] = [[a[0], a[1]]];
  let [x, y] = a;
  while (x !== b[0] || y !== b[1]) {
    const dx = b[0] - x;
    const dy = b[1] - y;
    const n = Math.max(Math.abs(dx), Math.abs(dy));
    // 남은 거리에서 가장 가까운 방향으로 한 칸씩 간다.
    x += Math.round(dx / n);
    y += Math.round(dy / n);
    out.push([x, y]);
  }
  return out;
}

const DIRS: Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// 지나갈 수 있는 칸인지. 끝 칸은 무엇이 있든 들어갈 수 있다.
const passable = (m: BoardMap, c: Cell) => m.at(c).kind === 'free';

// from에서 to까지 칸 경로. 곧은 줄이 막히면 건물을 돌아가는 가장 짧은 길을 찾는다. 길이 없으면 null.
export function route(m: BoardMap, from: Cell, to: Cell): Cell[] | null {
  if (!inside(m, from) || !inside(m, to)) return null;
  if (same(from, to)) return [[from[0], from[1]]];
  const straight = line(from, to);
  if (straight.slice(1, -1).every((c) => passable(m, c))) return straight;

  const { w, h } = m;
  const key = (c: Cell) => c[1] * w + c[0];
  const goal = key(to);
  const dist = new Float64Array(w * h).fill(Infinity);
  const prev = new Int32Array(w * h).fill(-1);
  const open: number[] = [key(from)];
  dist[key(from)] = 0;
  while (open.length > 0) {
    // 판이 작으므로 단순한 선택으로 충분하다. 같은 거리면 목표에 가까운 칸을 먼저 본다.
    let bi = 0;
    for (let i = 1; i < open.length; i++) {
      const a = open[i];
      const b = open[bi];
      const fa = dist[a] + octile([a % w, Math.floor(a / w)], to);
      const fb = dist[b] + octile([b % w, Math.floor(b / w)], to);
      if (fa < fb - 1e-9) bi = i;
    }
    const cur = open.splice(bi, 1)[0];
    if (cur === goal) break;
    const cx = cur % w;
    const cy = Math.floor(cur / w);
    for (const [dx, dy] of DIRS) {
      const n: Cell = [cx + dx, cy + dy];
      if (!inside(m, n)) continue;
      const nk = key(n);
      if (nk !== goal && !passable(m, n)) continue;
      const d = dist[cur] + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
      if (d < dist[nk] - 1e-9) {
        if (dist[nk] === Infinity) open.push(nk);
        dist[nk] = d;
        prev[nk] = cur;
      }
    }
  }
  if (dist[goal] === Infinity) return null;
  const path: Cell[] = [];
  for (let c = goal; c !== -1; c = prev[c]) path.push([c % w, Math.floor(c / w)]);
  return path.reverse();
}

// 건물에서 끌기 시작했을 때 나올 입구. 향하는 칸에 바깥 칸이 가까운 입구를, 같으면 누른 곳에 가까운 입구를 고른다.
export function chooseEntrance(site: Site, toward: Cell, press: Cell): number {
  let best = 0;
  let bestD = Infinity;
  let bestP = Infinity;
  site.entrances.forEach((e, i) => {
    const d = octile(e.out, toward);
    const p = octile(e.in, press);
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && p < bestP)) {
      best = i;
      bestD = d;
      bestP = p;
    }
  });
  return best;
}

export type Stroke = {
  // 다음 연결이 시작될 칸. 건물에서 시작해 아직 입구를 정하지 않았으면 null.
  anchor: Cell | null;
  // 건물에서 시작했으면 그 건물과 누른 칸.
  from: { site: number; press: Cell } | null;
  links: [Cell, Cell][];
  // 지금 손가락이 있는 칸. 미리 보기에 쓴다.
  last: Cell;
};

function addLinks(s: Stroke, path: Cell[]) {
  for (let i = 1; i < path.length; i++) addLink(s, path[i - 1], path[i]);
}

function addLink(s: Stroke, a: Cell, b: Cell) {
  const has = s.links.some(([p, q]) => (same(p, a) && same(q, b)) || (same(p, b) && same(q, a)));
  if (!has) s.links.push([a, b]);
}

export function startStroke(m: BoardMap, cell: Cell): Stroke {
  const spot = m.at(cell);
  if (spot.kind === 'site') return { anchor: null, from: { site: spot.site, press: cell }, links: [], last: cell };
  return { anchor: [cell[0], cell[1]], from: null, links: [], last: cell };
}

// 끌기가 cell에 닿았을 때. 새 stroke를 돌려준다.
export function extendStroke(m: BoardMap, stroke: Stroke, cell: Cell): Stroke {
  if (!inside(m, cell) || same(cell, stroke.last)) return stroke;
  const s: Stroke = { ...stroke, links: [...stroke.links], last: cell };
  const spot = m.at(cell);

  if (s.anchor === null) {
    const from = s.from as { site: number; press: Cell };
    // 아직 시작한 건물 안이면 기다린다.
    if (spot.kind === 'site' && spot.site === from.site) return s;
    const site = m.sites[from.site];
    const e = site.entrances[chooseEntrance(site, cell, from.press)];
    addLink(s, e.in, e.out);
    s.anchor = [e.out[0], e.out[1]];
    if (same(cell, e.out)) return s;
  }
  return reach(m, s, cell);
}

function reach(m: BoardMap, s: Stroke, cell: Cell): Stroke {
  const anchor = s.anchor as Cell;
  if (same(anchor, cell)) return s;
  const spot = m.at(cell);
  if (spot.kind === 'block') return s;
  if (spot.kind === 'site') {
    // 입구 칸에 닿으면 그 입구의 바깥 칸까지 와서 잇는다. 건물의 다른 칸은 끝낼 때 정한다.
    if (spot.entrance < 0) return s;
    const e = m.sites[spot.site].entrances[spot.entrance];
    if (same(anchor, e.in)) return s;
    const path = route(m, anchor, e.out);
    if (!path) return s;
    addLinks(s, path);
    addLink(s, e.out, e.in);
    s.anchor = [e.out[0], e.out[1]];
    return s;
  }
  // 집은 진입로가 하나다. 이은 뒤에도 끌기의 시작점은 집 앞 칸에 둔다. 그래야 계속 끌어도 진입로가 돌지 않는다.
  if (spot.kind === 'house' && m.at(anchor).kind !== 'house') {
    const path = route(m, anchor, cell);
    if (!path) return s;
    addLinks(s, path);
    const before = path[path.length - 2];
    s.anchor = [before[0], before[1]];
    return s;
  }
  const path = route(m, anchor, cell);
  if (!path) return s;
  addLinks(s, path);
  s.anchor = [cell[0], cell[1]];
  return s;
}

// 손을 뗄 때. 다른 건물 위에서 떼면 시작점에 가까운 입구로 잇는다.
export function finishStroke(m: BoardMap, stroke: Stroke): Stroke {
  if (stroke.anchor === null) return stroke;
  const spot = m.at(stroke.last);
  if (spot.kind !== 'site' || spot.entrance >= 0) return stroke;
  const site = m.sites[spot.site];
  if (stroke.from?.site === spot.site) return stroke;
  const anchor = stroke.anchor;
  const e = site.entrances[chooseEntrance(site, anchor, stroke.last)];
  return reach(m, { ...stroke, links: [...stroke.links] }, e.in);
}

export function strokeCommands(stroke: Stroke): Command[] {
  return stroke.links.map(([from, to]) => ({ type: 'link', from, to }));
}

// 미리 보기에서 새 도로가 될 칸. 이미 도로인 칸, 집, 입구는 세지 않는다.
export function freshCells(m: BoardMap, stroke: Stroke, roads: Set<string>): Cell[] {
  const out: Cell[] = [];
  const seen = new Set<string>();
  for (const pair of stroke.links) {
    for (const c of pair) {
      const k = `${c[0]},${c[1]}`;
      if (seen.has(k) || roads.has(k)) continue;
      seen.add(k);
      if (m.at(c).kind === 'free') out.push(c);
    }
  }
  return out;
}
