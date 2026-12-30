// 플레이어 한 명의 도시: 집, 건물, 도로, 다리, 자원 (SPEC 3절, 6절).
import { inBounds, inRect, terrainAt, type Cell, type Grid, type Rect } from './grid.ts';
import { copyEntrances, siteCells, type Site } from './layout.ts';

export type Inventory = { roads: number; bridges: number; overpasses: number; roundabouts: number };

export type House = { x: number; y: number; type: number };

export type Building = { site: number; type: number; waiting: number; warning: number };

// 칸을 차지한 것. entrance가 -1이면 입구가 아닌 터의 칸이다.
export type Occupant = { kind: 'house'; index: number } | { kind: 'site'; index: number; entrance: number };

export type Reject =
  | 'bounds'
  | 'not-adjacent'
  | 'inactive'
  | 'hill'
  | 'rail-water'
  | 'occupied'
  | 'entrance'
  | 'erasing'
  | 'crossing'
  | 'no-roads'
  | 'no-bridges'
  | 'bridge-shape'
  | 'nothing';

export type Board = {
  grid: Grid;
  houses: House[];
  sites: Site[];
  buildings: Building[];
  // 도로 자원을 쓴 칸. 집과 입구 칸은 들지 않는다.
  roads: Set<number>;
  // 이어진 이웃 칸. 도로, 집의 진입로, 입구의 연결이 모두 여기에 있다.
  adj: Map<number, Set<number>>;
  // 지우기를 받아 다음 시간 진행에서 사라질 칸.
  erasing: Set<number>;
  // 지금까지 받은 자원. 남은 수는 inventory()로 센다.
  owned: Inventory;
  occupant: Map<number, Occupant>;
};

export function newBoard(grid: Grid, owned: Inventory): Board {
  return { grid, houses: [], sites: [], buildings: [], roads: new Set(), adj: new Map(), erasing: new Set(), owned: { ...owned }, occupant: new Map() };
}

export function index(g: Grid, x: number, y: number): number {
  return y * g.w + x;
}

export function cellAt(g: Grid, i: number): Cell {
  return [i % g.w, Math.floor(i / g.w)];
}

export function addHouse(b: Board, h: House): void {
  b.occupant.set(index(b.grid, h.x, h.y), { kind: 'house', index: b.houses.length });
  b.houses.push({ ...h });
}

export function addSite(b: Board, s: Site): void {
  const n = b.sites.length;
  for (const [x, y] of siteCells(s)) {
    const entrance = s.entrances.findIndex(e => e.in[0] === x && e.in[1] === y);
    b.occupant.set(index(b.grid, x, y), { kind: 'site', index: n, entrance });
  }
  b.sites.push({ ...s, types: [...s.types], entrances: copyEntrances(s.entrances) });
  for (const type of s.types) b.buildings.push({ site: n, type, waiting: 0, warning: 0 });
}

export function hasEdge(b: Board, a: number, c: number): boolean {
  return b.adj.get(a)?.has(c) ?? false;
}

function addEdge(b: Board, a: number, c: number): void {
  for (const [p, q] of [[a, c], [c, a]]) {
    let s = b.adj.get(p);
    if (!s) b.adj.set(p, (s = new Set()));
    s.add(q);
  }
}

function dropEdges(b: Board, a: number): void {
  for (const n of b.adj.get(a) ?? []) b.adj.get(n)?.delete(a);
  b.adj.delete(a);
}

export function isLinked(b: Board, [ax, ay]: Cell, [cx, cy]: Cell): boolean {
  const g = b.grid;
  if (!inBounds(g, ax, ay) || !inBounds(g, cx, cy)) return false;
  return hasEdge(b, index(g, ax, ay), index(g, cx, cy));
}

type End = { kind: 'road' } | { kind: 'house' } | { kind: 'entrance'; out: number };

// 도로의 한쪽 끝이 될 수 있는 칸인지 본다.
function endpoint(b: Board, active: Rect, i: number): End | Reject {
  const g = b.grid;
  const o = b.occupant.get(i);
  if (o?.kind === 'house') return { kind: 'house' };
  if (o?.kind === 'site') {
    if (o.entrance < 0) return 'occupied';
    const [ox, oy] = b.sites[o.index].entrances[o.entrance].out;
    return { kind: 'entrance', out: inBounds(g, ox, oy) ? index(g, ox, oy) : -1 };
  }
  const [x, y] = cellAt(g, i);
  if (!inRect(active, x, y)) return 'inactive';
  const t = terrainAt(g, x, y);
  if (t === 'hill') return 'hill';
  if (t === 'railWater') return 'rail-water';
  return { kind: 'road' };
}

function isWater(b: Board, i: number): boolean {
  return b.grid.cells[i] === 'water';
}

// 물 위의 도로 덩어리 수 = 쓴 다리 수. extra로 아직 놓지 않은 칸과 연결을 더해 셀 수 있다.
export function bridgesUsed(b: Board, extraCells: number[] = [], extraEdge?: [number, number]): number {
  const water = new Set<number>();
  for (const i of b.roads) if (isWater(b, i)) water.add(i);
  for (const i of extraCells) if (isWater(b, i)) water.add(i);
  const seen = new Set<number>();
  let count = 0;
  for (const start of water) {
    if (seen.has(start)) continue;
    count++;
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const i = stack.pop() as number;
      const near = [...(b.adj.get(i) ?? [])];
      if (extraEdge?.[0] === i) near.push(extraEdge[1]);
      if (extraEdge?.[1] === i) near.push(extraEdge[0]);
      for (const n of near) {
        if (water.has(n) && !seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
  }
  return count;
}

export function inventory(b: Board): Inventory {
  return {
    roads: b.owned.roads - b.roads.size,
    bridges: b.owned.bridges - bridgesUsed(b),
    overpasses: b.owned.overpasses,
    roundabouts: b.owned.roundabouts,
  };
}

// 물 위에서는 꺾거나 갈라질 수 없다. w에 o 쪽 연결을 더해도 곧은 한 줄인지 본다.
function staysStraight(b: Board, w: number, o: number): boolean {
  const near = b.adj.get(w);
  if (!near || near.size === 0) return true;
  if (near.size >= 2) return false;
  const g = b.grid;
  const [wx, wy] = cellAt(g, w);
  const [ox, oy] = cellAt(g, o);
  const [nx, ny] = cellAt(g, [...near][0]);
  return nx - wx === wx - ox && ny - wy === wy - oy;
}

// 이웃한 두 칸을 잇는다. 받아들이면 null, 거절하면 이유를 돌려준다. 거절하면 아무것도 바꾸지 않는다.
export function link(b: Board, active: Rect, [ax, ay]: Cell, [cx, cy]: Cell): Reject | null {
  const g = b.grid;
  if (!inBounds(g, ax, ay) || !inBounds(g, cx, cy)) return 'bounds';
  const dx = cx - ax;
  const dy = cy - ay;
  if ((dx === 0 && dy === 0) || Math.abs(dx) > 1 || Math.abs(dy) > 1) return 'not-adjacent';
  const a = index(g, ax, ay);
  const c = index(g, cx, cy);
  if (hasEdge(b, a, c)) return null;

  const ea = endpoint(b, active, a);
  if (typeof ea === 'string') return ea;
  const ec = endpoint(b, active, c);
  if (typeof ec === 'string') return ec;
  // 집과 입구는 도로 칸과만 잇는다. 입구는 정해진 바깥 칸과만 잇는다.
  if (ea.kind !== 'road' && ec.kind !== 'road') return 'occupied';
  if (ea.kind === 'entrance' && ea.out !== c) return 'entrance';
  if (ec.kind === 'entrance' && ec.out !== a) return 'entrance';
  if (b.erasing.has(a) || b.erasing.has(c)) return 'erasing';
  if (dx !== 0 && dy !== 0 && hasEdge(b, index(g, ax + dx, ay), index(g, ax, ay + dy))) return 'crossing';

  const fresh: number[] = [];
  if (ea.kind === 'road' && !b.roads.has(a)) fresh.push(a);
  if (ec.kind === 'road' && !b.roads.has(c)) fresh.push(c);
  if (inventory(b).roads < fresh.length) return 'no-roads';

  if (isWater(b, a) || isWater(b, c)) {
    if (isWater(b, a) && !staysStraight(b, a, c)) return 'bridge-shape';
    if (isWater(b, c) && !staysStraight(b, c, a)) return 'bridge-shape';
    const before = bridgesUsed(b);
    const after = bridgesUsed(b, fresh, [a, c]);
    if (after > before && after > b.owned.bridges) return 'no-bridges';
  }

  // 집의 진입로는 하나다. 새 방향으로 이으면 이전 연결은 끊긴다.
  if (ea.kind === 'house') dropEdges(b, a);
  if (ec.kind === 'house') dropEdges(b, c);
  for (const i of fresh) b.roads.add(i);
  addEdge(b, a, c);
  return null;
}

// 물 위의 도로 칸 하나가 속한 다리 전체.
function waterChunk(b: Board, start: number): number[] {
  const chunk = [start];
  const seen = new Set(chunk);
  for (let k = 0; k < chunk.length; k++) {
    for (const n of b.adj.get(chunk[k]) ?? []) {
      if (b.roads.has(n) && isWater(b, n) && !seen.has(n)) {
        seen.add(n);
        chunk.push(n);
      }
    }
  }
  return chunk;
}

// 지우기를 받는다. 실제로 사라지는 것은 다음 시간 진행이다(flushErase).
export function erase(b: Board, [x, y]: Cell): Reject | null {
  const g = b.grid;
  if (!inBounds(g, x, y)) return 'bounds';
  const i = index(g, x, y);
  if (b.erasing.has(i)) return null;
  if (b.roads.has(i)) {
    // 다리는 한 덩어리로 지운다. 가운데만 지우면 다리 하나가 둘로 나뉘기 때문이다.
    for (const n of isWater(b, i) ? waterChunk(b, i) : [i]) b.erasing.add(n);
    return null;
  }
  // 집의 진입로나 입구의 연결만 끊는다.
  if (b.occupant.has(i) && (b.adj.get(i)?.size ?? 0) > 0) {
    b.erasing.add(i);
    return null;
  }
  return 'nothing';
}

// 지우기를 받은 칸 중 busy가 아닌 칸을 없애고 자원을 돌려준다. busy는 아직 지나갈 차가 있는 칸이다.
export function flushErase(b: Board, busy: (i: number) => boolean = () => false): void {
  for (const i of [...b.erasing]) {
    if (busy(i)) continue;
    dropEdges(b, i);
    b.roads.delete(i);
    b.erasing.delete(i);
  }
}

function freeCell(b: Board, active: Rect, x: number, y: number): boolean {
  const g = b.grid;
  if (!inBounds(g, x, y) || !inRect(active, x, y)) return false;
  const i = index(g, x, y);
  return terrainAt(g, x, y) === 'land' && !b.occupant.has(i) && !b.roads.has(i);
}

function around(b: Board, x: number, y: number, x1: number, y1: number, pick: (o: Occupant) => boolean): number {
  let n = 0;
  for (let yy = y; yy <= y1; yy++) {
    for (let xx = x; xx <= x1; xx++) {
      if (!inBounds(b.grid, xx, yy)) continue;
      const o = b.occupant.get(index(b.grid, xx, yy));
      if (o && pick(o)) n++;
    }
  }
  return n;
}

// 집이 생길 수 있는 칸인지 본다. 터와 붙지 않고, 주변 8칸의 집이 maxCrowd채 이하여야 한다.
export function canPlaceHouse(b: Board, active: Rect, x: number, y: number, maxCrowd: number): boolean {
  if (!freeCell(b, active, x, y)) return false;
  if (around(b, x - 1, y - 1, x + 1, y + 1, o => o.kind === 'site') > 0) return false;
  return around(b, x - 1, y - 1, x + 1, y + 1, o => o.kind === 'house') <= maxCrowd;
}

// 터가 생길 수 있는 자리인지 본다. 모든 칸이 빈 땅이고, 둘레 한 칸에 다른 터와 집이 없고, 입구 바깥 칸에 도로를 놓을 수 있어야 한다.
export function canPlaceSite(b: Board, active: Rect, s: Site): boolean {
  for (const [x, y] of siteCells(s)) if (!freeCell(b, active, x, y)) return false;
  if (around(b, s.x - 1, s.y - 1, s.x + s.w, s.y + s.h, () => true) > 0) return false;
  for (const e of s.entrances) {
    const [x, y] = e.out;
    if (!inBounds(b.grid, x, y) || !inRect(active, x, y)) return false;
    const t = terrainAt(b.grid, x, y);
    if (t === 'hill' || t === 'railWater') return false;
  }
  return true;
}
