// 플레이어 한 명의 도시: 집, 건물, 도로, 다리, 자원 (SPEC 3절, 6절).
import { inBounds, inRect, terrainAt, type Cell, type Grid, type Rect } from './grid.ts';
import { copyEntrances, siteCells, type Site } from './layout.ts';

export type Inventory = { roads: number; bridges: number; overpasses: number; roundabouts: number };

export type House = { x: number; y: number; type: number };

export type Building = { site: number; type: number; waiting: number; warning: number };

// 회전교차로는 가운데 칸으로 가리킨다. 3×3칸 중 바깥 8칸이 고리다.
export type Roundabout = { x: number; y: number };

// 고가도로의 두 끝 칸.
export type Overpass = { from: Cell; to: Cell };

// 칸을 차지한 것. entrance가 -1이면 입구가 아닌 터의 칸이다. center는 회전교차로 가운데 칸의 번호다.
export type Occupant =
  | { kind: 'house'; index: number }
  | { kind: 'site'; index: number; entrance: number }
  | { kind: 'roundabout'; center: number };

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
  | 'terrain'
  | 'no-roundabouts'
  | 'no-overpasses'
  | 'overpass-short'
  | 'overpass-direction'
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
  // 가운데 칸 번호 → 회전교차로.
  roundabouts: Map<number, Roundabout>;
  // 작은 쪽 끝 칸 번호 → 고가도로. 두 끝 칸은 adj에서 서로 이어진다.
  overpasses: Map<number, Overpass>;
  // 고가도로 끝 칸 번호 → 그 고가도로의 overpasses 열쇠. 끝 칸은 도로 칸이지만 도로 자원을 쓰지 않는다.
  ramps: Map<number, number>;
};

export function newBoard(grid: Grid, owned: Inventory): Board {
  return {
    grid,
    houses: [],
    sites: [],
    buildings: [],
    roads: new Set(),
    adj: new Map(),
    erasing: new Set(),
    owned: { ...owned },
    occupant: new Map(),
    roundabouts: new Map(),
    overpasses: new Map(),
    ramps: new Map(),
  };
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

type End = { kind: 'road' } | { kind: 'house' } | { kind: 'entrance'; out: number } | { kind: 'ring'; center: number };

// 도로의 한쪽 끝이 될 수 있는 칸인지 본다.
function endpoint(b: Board, active: Rect, i: number): End | Reject {
  const g = b.grid;
  const o = b.occupant.get(i);
  if (o?.kind === 'house') return { kind: 'house' };
  // 회전교차로는 바깥 고리 칸으로만 잇는다.
  if (o?.kind === 'roundabout') return o.center === i ? 'occupied' : { kind: 'ring', center: o.center };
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
    overpasses: b.owned.overpasses - b.overpasses.size,
    roundabouts: b.owned.roundabouts - b.roundabouts.size,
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
  // 집과 입구는 도로 칸(회전교차로의 고리 포함)과만 잇는다. 입구는 정해진 바깥 칸과만 잇는다.
  const roadLike = (e: End) => e.kind === 'road' || e.kind === 'ring';
  if (!roadLike(ea) && !roadLike(ec)) return 'occupied';
  // 고리 안의 연결은 놓을 때 정해진다.
  if (ea.kind === 'ring' && ec.kind === 'ring' && ea.center === ec.center) return 'occupied';
  if (ea.kind === 'entrance' && ea.out !== c) return 'entrance';
  if (ec.kind === 'entrance' && ec.out !== a) return 'entrance';
  if (b.erasing.has(a) || b.erasing.has(c)) return 'erasing';
  if (dx !== 0 && dy !== 0 && hasEdge(b, index(g, ax + dx, ay), index(g, ax, ay + dy))) return 'crossing';

  const fresh: number[] = [];
  if (ea.kind === 'road' && !b.roads.has(a) && !b.ramps.has(a)) fresh.push(a);
  if (ec.kind === 'road' && !b.roads.has(c) && !b.ramps.has(c)) fresh.push(c);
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
  // 회전교차로와 고가도로는 어느 칸을 지워도 전체가 함께 사라진다.
  const whole = structureCells(b, i);
  if (whole) {
    for (const n of whole) b.erasing.add(n);
    return null;
  }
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
// 회전교차로와 고가도로는 모든 칸이 비었을 때 한꺼번에 없앤다.
export function flushErase(b: Board, busy: (i: number) => boolean = () => false): void {
  const seen = new Set<number>();
  for (const i of [...b.erasing]) {
    if (seen.has(i)) continue;
    const whole = structureCells(b, i);
    const group = whole ?? [i];
    for (const n of group) seen.add(n);
    if (group.some(busy)) continue;
    for (const n of group) {
      dropEdges(b, n);
      b.roads.delete(n);
      b.erasing.delete(n);
    }
    if (whole) removeStructure(b, i);
  }
}

// i가 회전교차로나 고가도로의 칸이면 그 구조물의 모든 칸을, 아니면 null을 돌려준다.
function structureCells(b: Board, i: number): number[] | null {
  const o = b.occupant.get(i);
  if (o?.kind === 'roundabout') return squareCells(b.grid, o.center);
  const key = b.ramps.get(i);
  if (key === undefined) return null;
  return rampCells(b, key);
}

function rampCells(b: Board, key: number): number[] {
  const op = b.overpasses.get(key) as Overpass;
  return [index(b.grid, op.from[0], op.from[1]), index(b.grid, op.to[0], op.to[1])];
}

function removeStructure(b: Board, i: number): void {
  const o = b.occupant.get(i);
  if (o?.kind === 'roundabout') {
    for (const n of squareCells(b.grid, o.center)) b.occupant.delete(n);
    b.roundabouts.delete(o.center);
    return;
  }
  const key = b.ramps.get(i) as number;
  for (const n of rampCells(b, key)) b.ramps.delete(n);
  b.overpasses.delete(key);
}

// 가운데 칸을 둘러싼 3×3칸. 경계 밖은 놓기 전에 거른다.
function squareCells(g: Grid, center: number): number[] {
  const [x, y] = cellAt(g, center);
  const out: number[] = [];
  for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) out.push(index(g, xx, yy));
  return out;
}

// 가운데를 둘러싼 고리 8칸을 한 바퀴 도는 순서. 화면(y가 아래로 는다)에서 시계 방향이다.
export const RING: Cell[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];

// 놓을 칸을 본다. 땅이어야 하고, 아무것도 차지하지 않았고, 지우는 중이 아니어야 한다. 도로는 있어도 된다.
function buildable(b: Board, active: Rect, x: number, y: number): Reject | null {
  const g = b.grid;
  if (!inBounds(g, x, y)) return 'bounds';
  if (!inRect(active, x, y)) return 'inactive';
  const t = terrainAt(g, x, y);
  if (t === 'hill') return 'hill';
  if (t !== 'land') return 'terrain';
  const i = index(g, x, y);
  if (b.occupant.has(i) || b.ramps.has(i)) return 'occupied';
  if (b.erasing.has(i)) return 'erasing';
  return null;
}

// 회전교차로를 [x, y]를 가운데로 하는 3×3칸에 놓는다. 덮인 도로 칸은 자원으로 돌아오고,
// 덮인 칸끼리의 연결은 끊기며, 바깥에서 고리 칸으로 들어오던 연결은 남는다.
export function placeRoundabout(b: Board, active: Rect, [x, y]: Cell): Reject | null {
  const g = b.grid;
  for (let yy = y - 1; yy <= y + 1; yy++) {
    for (let xx = x - 1; xx <= x + 1; xx++) {
      const r = buildable(b, active, xx, yy);
      if (r) return r;
    }
  }
  if (inventory(b).roundabouts < 1) return 'no-roundabouts';
  const center = index(g, x, y);
  const cells = squareCells(g, center);
  const inside = new Set(cells);
  for (const i of cells) {
    for (const n of [...(b.adj.get(i) ?? [])]) {
      if (!inside.has(n)) continue;
      b.adj.get(i)?.delete(n);
      b.adj.get(n)?.delete(i);
    }
  }
  for (const i of cells) {
    b.roads.delete(i);
    b.occupant.set(i, { kind: 'roundabout', center });
  }
  const ring = RING.map(([dx, dy]) => index(g, x + dx, y + dy));
  ring.forEach((i, k) => addEdge(b, i, ring[(k + 1) % ring.length]));
  b.roundabouts.set(center, { x, y });
  return null;
}

// 고가도로를 놓는다. 두 끝은 가로, 세로, 45도 대각선 중 한 방향으로 세 칸 이상 떨어진 땅이다.
// 사이에 산이 있으면 안 된다. 두 끝은 도로 칸이 되지만 도로 자원을 쓰지 않으며, 이미 도로였으면 돌려준다.
// 두 끝은 서로 이어질 뿐 지나가는 칸의 지상 도로와는 만나지 않는다.
export function placeOverpass(b: Board, active: Rect, from: Cell, to: Cell): Reject | null {
  const g = b.grid;
  const [ax, ay] = from;
  const [cx, cy] = to;
  if (!inBounds(g, ax, ay) || !inBounds(g, cx, cy)) return 'bounds';
  const dx = cx - ax;
  const dy = cy - ay;
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) return 'overpass-direction';
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  if (n < 3) return 'overpass-short';
  for (const [x, y] of [from, to]) {
    const r = buildable(b, active, x, y);
    if (r) return r;
  }
  for (let k = 1; k < n; k++) {
    if (terrainAt(g, ax + (dx / n) * k, ay + (dy / n) * k) === 'hill') return 'hill';
  }
  if (inventory(b).overpasses < 1) return 'no-overpasses';
  const a = index(g, ax, ay);
  const c = index(g, cx, cy);
  const key = Math.min(a, c);
  b.roads.delete(a);
  b.roads.delete(c);
  b.overpasses.set(key, { from: [ax, ay], to: [cx, cy] });
  b.ramps.set(a, key);
  b.ramps.set(c, key);
  addEdge(b, a, c);
  return null;
}

function freeCell(b: Board, active: Rect, x: number, y: number): boolean {
  const g = b.grid;
  if (!inBounds(g, x, y) || !inRect(active, x, y)) return false;
  const i = index(g, x, y);
  return terrainAt(g, x, y) === 'land' && !b.occupant.has(i) && !b.roads.has(i) && !b.ramps.has(i);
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
