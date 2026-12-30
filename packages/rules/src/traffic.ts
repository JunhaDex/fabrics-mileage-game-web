// 자동차와 열차: 길 찾기, 출발, 주차, 태우기, 귀가, 간격, 교차로, 회전교차로, 건널목 (SPEC 7절).
import { cellAt, hasEdge, index, RING, type Board } from './board.ts';
import type { Config, Rules } from './config.ts';
import type { Cell, Grid } from './grid.ts';

// home: 집에 있다(rest가 남았으면 쉬는 중). out: 건물로 가는 길(주차 칸이 없으면 입구 앞에서 기다린다).
// parked: 주차해 사람을 태운다(load가 0이 되면 나갈 차례를 기다린다). back: 집으로 돌아가는 길.
export type CarState = 'home' | 'out' | 'parked' | 'back';

export type Car = {
  id: number;
  house: number;
  state: CarState;
  rest: number;
  load: number;
  // 가는 건물의 번호. 집에 있으면 -1이다.
  building: number;
  // 지금 달리는 길(칸 번호)과 각 칸까지의 누적 길이. 주차 중에는 가는 길이 남는다.
  path: number[];
  cum: number[];
  // 출발할 때 정해 둔 돌아올 길.
  back: number[];
  // 길 위의 위치(누적 길이)와 지금 지나는 연결의 번호(path[seg] → path[seg + 1]).
  d: number;
  seg: number;
  // 움직이지 못한 시간, 길이 끊긴 채 지난 시간.
  stuck: number;
  stranded: number;
  // 잡고 있는 교차로 잠금의 path 번호.
  held: number[];
};

// 지도를 끝에서 끝까지 곧게 가로지르는 철로 한 줄. cells는 열차가 지나는 순서다.
export type RailLine = { cells: number[]; start: Cell; dir: Cell };

// head는 열차 머리의 위치다. 줄의 k번째 칸은 [k - 0.5, k + 0.5]를 차지하고, 열차는 [head - 길이, head]를 차지한다.
export type Train = { running: boolean; head: number; clock: number };

export type Traffic = {
  cars: Car[];
  // 차를 만들어 준 집의 수. 집이 늘면 그만큼 차를 더한다.
  houses: number;
  // 교차로 칸 → 잠근 차의 id.
  locks: Map<number, number>;
  lines: RailLine[];
  trains: Train[];
  // 칸 → 그 칸을 지나는 철로 줄과 줄 안의 순서.
  rail: Map<number, { line: number; k: number }[]>;
  // 이번 step에서 연결(차선)마다 그 위에 있는 차.
  lanes: Map<number, { car: Car; k: number }[]>;
};

export type CarView = { x: number; y: number; state: Exclude<CarState, 'home'>; house: number; building: number };
export type TrainView = { head: [number, number]; dir: Cell; length: number };

const EPS = 1e-9;
// 교차로, 회전교차로, 건널목에 들어가기 전에 서는 곳. 칸의 가운데에서 반 칸 앞, 곧 칸의 경계다.
const HALF = 0.5;

function railLines(g: Grid): RailLine[] {
  const isRail = (x: number, y: number) => {
    const t = g.cells[index(g, x, y)];
    return t === 'rail' || t === 'railWater';
  };
  const lines: RailLine[] = [];
  for (let y = 0; y < g.h; y++) {
    const cells: number[] = [];
    for (let x = 0; x < g.w && isRail(x, y); x++) cells.push(index(g, x, y));
    if (cells.length === g.w) lines.push({ cells, start: [0, y], dir: [1, 0] });
  }
  for (let x = 0; x < g.w; x++) {
    const cells: number[] = [];
    for (let y = 0; y < g.h && isRail(x, y); y++) cells.push(index(g, x, y));
    if (cells.length === g.h) lines.push({ cells, start: [x, 0], dir: [0, 1] });
  }
  return lines;
}

export function newTraffic(g: Grid): Traffic {
  const lines = railLines(g);
  const rail = new Map<number, { line: number; k: number }[]>();
  lines.forEach((l, line) =>
    l.cells.forEach((i, k) => {
      const list = rail.get(i) ?? [];
      list.push({ line, k });
      rail.set(i, list);
    }),
  );
  return {
    cars: [],
    houses: 0,
    locks: new Map(),
    lines,
    trains: lines.map(() => ({ running: false, head: 0, clock: 0 })),
    rail,
    lanes: new Map(),
  };
}

// --- 길 ---

function length(g: Grid, a: number, c: number): number {
  const [ax, ay] = cellAt(g, a);
  const [cx, cy] = cellAt(g, c);
  return Math.hypot(cx - ax, cy - ay);
}

function ringIndex(b: Board, i: number): number {
  const o = b.occupant.get(i);
  if (o?.kind !== 'roundabout') return -1;
  const [cx, cy] = cellAt(b.grid, o.center);
  const [x, y] = cellAt(b.grid, i);
  return RING.findIndex(([dx, dy]) => cx + dx === x && cy + dy === y);
}

function sameRing(b: Board, a: number, c: number): boolean {
  const oa = b.occupant.get(a);
  const oc = b.occupant.get(c);
  return oa?.kind === 'roundabout' && oc?.kind === 'roundabout' && oa.center === oc.center;
}

// 고리는 화면에서 시계 반대 방향으로만 돈다. RING은 시계 방향 순서이므로 번호가 하나 작은 칸으로 간다.
function canGo(b: Board, a: number, c: number): boolean {
  if (!sameRing(b, a, c)) return true;
  return ringIndex(b, c) === (ringIndex(b, a) + RING.length - 1) % RING.length;
}

// 고리 칸 i로 이어지는 고리 위의 앞 칸.
function ringBefore(b: Board, i: number): number {
  const o = b.occupant.get(i);
  if (o?.kind !== 'roundabout') return -1;
  const [cx, cy] = cellAt(b.grid, o.center);
  const [dx, dy] = RING[(ringIndex(b, i) + 1) % RING.length];
  return index(b.grid, cx + dx, cy + dy);
}

// 고리가 아닌 세 갈래 이상의 도로 칸.
function isJunction(b: Board, i: number): boolean {
  return !b.occupant.has(i) && (b.adj.get(i)?.size ?? 0) >= 3;
}

type Search = { dist: Map<number, number>; link: Map<number, number> };

// sources(입구 칸)에서 시작하는 가장 짧은 길. reverse면 sources로 들어오는 길을 거꾸로 찾는다.
// 집과 터의 칸은 지나가지 않는다. 지우는 중인 칸은 새 길에 쓰지 않는다.
function search(b: Board, sources: number[], reverse: boolean): Search {
  const dist = new Map<number, number>();
  const link = new Map<number, number>();
  const start = new Set(sources);
  const open: number[] = [];
  const done = new Set<number>();
  for (const s of sources) {
    dist.set(s, 0);
    open.push(s);
  }
  while (open.length) {
    let best = 0;
    for (let k = 1; k < open.length; k++) {
      const a = dist.get(open[k]) as number;
      const c = dist.get(open[best]) as number;
      if (a < c - EPS || (Math.abs(a - c) <= EPS && open[k] < open[best])) best = k;
    }
    const u = open.splice(best, 1)[0];
    if (done.has(u)) continue;
    done.add(u);
    const kind = b.occupant.get(u)?.kind;
    if (!start.has(u) && (kind === 'house' || kind === 'site')) continue;
    for (const n of b.adj.get(u) ?? []) {
      if (done.has(n) || b.erasing.has(n)) continue;
      if (b.occupant.get(n)?.kind === 'site') continue;
      if (reverse ? !canGo(b, n, u) : !canGo(b, u, n)) continue;
      const nd = (dist.get(u) as number) + length(b.grid, u, n);
      const cur = dist.get(n);
      if (cur === undefined || nd < cur - EPS) {
        dist.set(n, nd);
        link.set(n, u);
        open.push(n);
      }
    }
  }
  return { dist, link };
}

function trace(s: Search, from: number): number[] {
  const out = [from];
  let cur = from;
  while ((s.dist.get(cur) as number) > EPS) {
    cur = s.link.get(cur) as number;
    out.push(cur);
  }
  return out;
}

function cumulative(g: Grid, path: number[]): number[] {
  const cum = [0];
  for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + length(g, path[k - 1], path[k]));
  return cum;
}

// --- 차선 ---

function laneKey(g: Grid, a: number, c: number): number {
  return a * g.w * g.h + c;
}

function onRoad(c: Car): boolean {
  return c.state === 'out' || c.state === 'back';
}

function addLane(t: Traffic, g: Grid, c: Car): void {
  if (c.seg >= c.path.length - 1) return;
  const key = laneKey(g, c.path[c.seg], c.path[c.seg + 1]);
  const list = t.lanes.get(key) ?? [];
  list.push({ car: c, k: c.seg });
  t.lanes.set(key, list);
}

function buildLanes(t: Traffic, g: Grid): void {
  t.lanes.clear();
  for (const c of t.cars) if (onRoad(c)) addLane(t, g, c);
}

// 길 앞쪽에서 가장 가까운 차까지의 거리. reach보다 먼 곳은 보지 않는다.
function leaderRoom(t: Traffic, g: Grid, c: Car, reach: number): number {
  let best = Infinity;
  for (let k = c.seg; k < c.path.length - 1; k++) {
    const base = c.cum[k] - c.d;
    if (base > reach) break;
    for (const o of t.lanes.get(laneKey(g, c.path[k], c.path[k + 1])) ?? []) {
      if (o.car === c) continue;
      // 이번 step 안에 길을 바꾼 차(태우고 나섰거나 집에 돌아간 차)의 지난 기록은 건너뛴다.
      if (o.car.path[o.k] !== c.path[k] || o.car.path[o.k + 1] !== c.path[k + 1]) continue;
      const ahead = base + o.car.d - o.car.cum[o.k];
      // 같은 연결 위에서는 앞에 있는 차만 본다. 같은 곳에 겹치면 id가 작은 차가 앞이다.
      if (k === c.seg && (ahead < -EPS || (Math.abs(ahead) <= EPS && o.car.id > c.id))) continue;
      best = Math.min(best, ahead);
    }
  }
  return best;
}

function release(t: Traffic, c: Car): void {
  for (const k of c.held) if (t.locks.get(c.path[k]) === c.id) t.locks.delete(c.path[k]);
  c.held = [];
}

function goHome(t: Traffic, c: Car, r: Rules): void {
  release(t, c);
  c.state = 'home';
  c.rest = r.restTime;
  c.building = -1;
  c.path = [];
  c.cum = [];
  c.back = [];
  c.d = 0;
  c.seg = 0;
  c.stuck = 0;
  c.stranded = 0;
}

function setPath(g: Grid, c: Car, path: number[], d: number): void {
  c.path = path;
  c.cum = cumulative(g, path);
  c.d = d;
  c.seg = 0;
  while (c.seg < path.length - 2 && c.cum[c.seg + 1] <= d + EPS) c.seg++;
}

// --- 건널목 ---

function crossingClosed(t: Traffic, cell: number, r: Rules): boolean {
  for (const { line, k } of t.rail.get(cell) ?? []) {
    const tr = t.trains[line];
    if (!tr.running) continue;
    // 열차 머리가 한 열차 길이 앞까지 오면 닫고, 꼬리가 지나가면 연다.
    if (tr.head >= k - HALF - r.trainLength - EPS && tr.head - r.trainLength <= k + HALF + EPS) return true;
  }
  return false;
}

// 차가 칸 i 위에 있는지. 칸의 경계에 선 차는 들지 않는다.
function carOn(t: Traffic, i: number): boolean {
  for (const c of t.cars) {
    if (!onRoad(c)) continue;
    const k = c.path.indexOf(i);
    if (k >= 0 && Math.abs(c.d - c.cum[k]) < HALF - EPS) return true;
  }
  return false;
}

function stepTrains(t: Traffic, b: Board, r: Rules): void {
  t.lines.forEach((line, li) => {
    const tr = t.trains[li];
    tr.clock += r.step;
    if (!tr.running) {
      // trainEvery초마다 한 대가 줄의 첫 칸 바깥에서 들어온다. 앞 열차가 남아 있으면 다 지나간 뒤에 온다.
      if (tr.clock < r.trainEvery - EPS) return;
      tr.running = true;
      tr.head = -HALF;
      tr.clock = 0;
    }
    let move = r.trainSpeed * r.step;
    for (let k = 0; k < line.cells.length; k++) {
      const gate = k - HALF;
      if (gate < tr.head - EPS) continue;
      if (gate > tr.head + move + EPS) break;
      if ((b.adj.get(line.cells[k])?.size ?? 0) > 0 && carOn(t, line.cells[k])) {
        move = Math.max(0, gate - tr.head);
        break;
      }
    }
    tr.head += move;
    if (tr.head - r.trainLength >= line.cells.length - HALF - EPS) tr.running = false;
  });
}

// --- 자동차 ---

function syncCars(t: Traffic, b: Board, r: Rules): void {
  for (; t.houses < b.houses.length; t.houses++) {
    for (let n = 0; n < r.carsPerHouse; n++) {
      t.cars.push({
        id: t.cars.length,
        house: t.houses,
        state: 'home',
        rest: 0,
        load: 0,
        building: -1,
        path: [],
        cum: [],
        back: [],
        d: 0,
        seg: 0,
        stuck: 0,
        stranded: 0,
        held: [],
      });
    }
  }
}

function slotsOf(b: Board, cfg: Config, building: number): number {
  return cfg.buildings[b.sites[b.buildings[building].site].kind].slots;
}

// 터의 주차 칸을 쓰는 차. double의 두 건물은 주차 칸을 함께 쓴다.
function parkedAtSite(t: Traffic, b: Board, site: number): number {
  return t.cars.filter(c => c.state === 'parked' && b.buildings[c.building].site === site).length;
}

export function parkedAt(t: Traffic, building: number): number {
  return t.cars.filter(c => c.state === 'parked' && c.building === building).length;
}

export function carsOut(t: Traffic): number {
  return t.cars.filter(c => c.state !== 'home').length;
}

// 기다리는 사람을 태우러 가는 차. 이미 태운 차는 들지 않는다.
function going(t: Traffic, building: number): number {
  return t.cars.filter(c => c.building === building && (c.state === 'out' || (c.state === 'parked' && c.load > 0))).length;
}

function depart(t: Traffic, b: Board, r: Rules): void {
  const g = b.grid;
  b.buildings.forEach((bd, bi) => {
    if (bd.waiting <= going(t, bi)) return;
    const ready = (h: number) => t.cars.find(c => c.house === h && c.state === 'home' && c.rest <= EPS);
    const candidates = b.houses.map((h, hi) => ({ h, hi })).filter(({ h, hi }) => h.type === bd.type && ready(hi));
    if (!candidates.length) return;
    const site = b.sites[bd.site];
    const doors = site.entrances.map(e => index(g, e.in[0], e.in[1])).filter(i => !b.erasing.has(i));
    const to = search(b, doors, true);
    const from = search(b, doors, false);
    const ranked = candidates
      .map(({ h, hi }) => ({ hi, cell: index(g, h.x, h.y) }))
      .filter(({ cell }) => to.dist.has(cell) && from.dist.has(cell))
      .sort((a, c) => (to.dist.get(a.cell) as number) - (to.dist.get(c.cell) as number) || a.hi - c.hi);
    // 진입로 바로 앞에 차가 있어 나갈 수 없는 집은 건너뛰고 다음 집에서 보낸다.
    for (const { hi, cell } of ranked) {
      const car = ready(hi) as Car;
      setPath(g, car, trace(to, cell), 0);
      if (leaderRoom(t, g, car, r.gap) < r.gap - EPS) continue;
      car.state = 'out';
      car.building = bi;
      car.back = trace(from, cell).reverse();
      car.stuck = 0;
      car.stranded = 0;
      addLane(t, g, car);
      return;
    }
  });
}

function speedAt(b: Board, c: Car, r: Rules): number {
  const a = c.path[c.seg];
  const n = c.path[c.seg + 1];
  if (n === undefined) return r.carSpeed;
  if (length(b.grid, a, n) > Math.SQRT2 + EPS) return r.overpassSpeed;
  if (sameRing(b, a, n)) return r.ringSpeed;
  for (const k of [c.seg, c.seg + 1]) {
    if (isJunction(b, c.path[k]) && Math.abs(c.d - c.cum[k]) <= HALF + EPS) return r.junctionSpeed;
  }
  return r.carSpeed;
}

// path의 k번째 칸에 들어가도 되는지. 교차로는 잠금을 잡고, 고리는 안에서 도는 차에 양보하며, 건널목은 열려 있어야 한다.
// 꼼짝 못 한 시간이 yieldRelease를 넘으면 교차로와 고리의 양보는 풀지만 건널목은 풀지 않는다.
function mayEnter(t: Traffic, b: Board, c: Car, k: number, r: Rules): boolean {
  const i = c.path[k];
  if (t.rail.has(i) && crossingClosed(t, i, r)) return false;
  const free = c.stuck >= r.yieldRelease - EPS;
  if (isJunction(b, i)) {
    const holder = t.locks.get(i);
    if (holder === undefined || holder === c.id) {
      t.locks.set(i, c.id);
      if (!c.held.includes(k)) c.held.push(k);
    } else if (!free) return false;
  }
  if (!free && ringIndex(b, i) >= 0 && !sameRing(b, c.path[k - 1], i)) {
    const lane = t.lanes.get(laneKey(b.grid, ringBefore(b, i), i)) ?? [];
    if (lane.some(o => o.car !== c)) return false;
  }
  return true;
}

function moveCar(t: Traffic, b: Board, c: Car, cfg: Config): void {
  const r = cfg.rules;
  const g = b.grid;
  const last = c.path.length - 1;
  const move = speedAt(b, c, r) * r.step;
  let limit = move;

  // 지금 달리는 길이 끊겼으면 끊긴 곳까지만 간다.
  let broken = false;
  for (let k = c.seg; k < last; k++) {
    if (!hasEdge(b, c.path[k], c.path[k + 1])) {
      limit = Math.min(limit, c.cum[k] - c.d);
      broken = true;
      break;
    }
  }
  limit = Math.min(limit, leaderRoom(t, g, c, move + r.gap) - r.gap);

  // 가는 길의 끝은 입구 칸이다. 입구 칸에 들어설 때 주차 칸이 비어 있어야 한다.
  let park = false;
  for (let k = c.seg + 1; k <= last; k++) {
    const gate = c.cum[k] - HALF;
    if (gate < c.d - EPS) continue;
    if (gate > c.d + Math.max(0, limit) + EPS) break;
    if (k === last) {
      if (c.state !== 'out') break;
      if (parkedAtSite(t, b, b.buildings[c.building].site) < slotsOf(b, cfg, c.building)) park = true;
      else limit = Math.min(limit, gate - c.d);
      break;
    }
    if (!mayEnter(t, b, c, k, r)) {
      limit = Math.min(limit, gate - c.d);
      break;
    }
  }

  const step = Math.max(0, limit);
  c.d += step;
  while (c.seg < last - 1 && c.cum[c.seg + 1] <= c.d + EPS) c.seg++;
  c.stuck = step > EPS ? 0 : c.stuck + r.step;
  c.stranded = broken ? c.stranded + r.step : 0;
  c.held = c.held.filter(k => {
    if (c.d < c.cum[k] + HALF - EPS) return true;
    if (t.locks.get(c.path[k]) === c.id) t.locks.delete(c.path[k]);
    return false;
  });

  // 길이 끊긴 채 strandedTime이 지나면 집으로 되돌리고 쉬게 한다.
  if (c.stranded >= r.strandedTime - EPS) {
    goHome(t, c, r);
    return;
  }
  if (park && c.d >= c.cum[last] - HALF - EPS) {
    release(t, c);
    c.state = 'parked';
    c.load = r.loadTime;
    c.stuck = 0;
    // 자동차가 도착하면 경고가 arrivalRelief만큼 준다 (SPEC 4절).
    const bd = b.buildings[c.building];
    bd.warning = Math.max(0, bd.warning - r.arrivalRelief);
    return;
  }
  if (c.state === 'back' && c.d >= c.cum[last] - EPS) goHome(t, c, r);
}

// 다 태운 차는 앞이 비면 돌아올 길로 나간다. 입구 칸의 경계에서 출발한다.
function leave(t: Traffic, b: Board, c: Car, r: Rules): void {
  const g = b.grid;
  const out = { path: c.path, cum: c.cum, d: c.d, seg: c.seg };
  setPath(g, c, c.back, HALF);
  if (leaderRoom(t, g, c, r.gap) < r.gap - EPS) {
    Object.assign(c, out);
    return;
  }
  c.state = 'back';
  c.back = [];
  c.stuck = 0;
  c.stranded = 0;
  addLane(t, g, c);
}

// 한 step을 진행하고 얻은 점수를 돌려준다.
export function stepTraffic(t: Traffic, b: Board, cfg: Config): number {
  const r = cfg.rules;
  syncCars(t, b, r);
  stepTrains(t, b, r);
  buildLanes(t, b.grid);
  let score = 0;
  for (const c of t.cars) {
    if (c.state === 'home') {
      c.rest = Math.max(0, c.rest - r.step);
    } else if (c.state === 'parked') {
      if (c.load > EPS) {
        c.load -= r.step;
        if (c.load <= EPS) {
          c.load = 0;
          const bd = b.buildings[c.building];
          if (bd.waiting > 0) {
            bd.waiting--;
            score++;
          }
        }
      } else leave(t, b, c, r);
    } else moveCar(t, b, c, cfg);
  }
  depart(t, b, r);
  return score;
}

// 아직 지나갈 차가 있는 칸. 지우기는 이 칸이 비기를 기다린다.
export function busyCells(t: Traffic): Set<number> {
  const busy = new Set<number>();
  for (const c of t.cars) {
    if (c.state === 'home') continue;
    if (c.state !== 'parked') for (const i of c.path.slice(c.seg)) busy.add(i);
    for (const i of c.back) busy.add(i);
  }
  return busy;
}

export function carViews(t: Traffic, g: Grid): CarView[] {
  const views: CarView[] = [];
  for (const c of t.cars) {
    if (c.state === 'home') continue;
    let x: number;
    let y: number;
    if (c.state === 'parked') {
      [x, y] = cellAt(g, c.path[c.path.length - 1]);
    } else {
      const [ax, ay] = cellAt(g, c.path[c.seg]);
      const [nx, ny] = cellAt(g, c.path[Math.min(c.seg + 1, c.path.length - 1)]);
      const span = c.cum[Math.min(c.seg + 1, c.path.length - 1)] - c.cum[c.seg];
      const f = span > EPS ? Math.min(1, (c.d - c.cum[c.seg]) / span) : 0;
      x = ax + (nx - ax) * f;
      y = ay + (ny - ay) * f;
    }
    views.push({ x, y, state: c.state, house: c.house, building: c.building });
  }
  return views;
}

export function trainViews(t: Traffic, r: Rules): TrainView[] {
  const views: TrainView[] = [];
  t.lines.forEach((line, li) => {
    const tr = t.trains[li];
    if (!tr.running) return;
    const [sx, sy] = line.start;
    const [dx, dy] = line.dir;
    views.push({ head: [sx + dx * tr.head, sy + dy * tr.head], dir: [dx, dy], length: r.trainLength });
  });
  return views;
}

// 지금 닫힌 건널목 칸.
export function closedCrossings(t: Traffic, b: Board, r: Rules): number[] {
  return [...t.rail.keys()].filter(i => (b.adj.get(i)?.size ?? 0) > 0 && crossingClosed(t, i, r));
}
