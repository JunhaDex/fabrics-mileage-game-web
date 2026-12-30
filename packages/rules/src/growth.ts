// 도시의 성장: 유형 열림, 건물과 역 생성, 집 생성, 시작 배치 (SPEC 2절, 5절).
import { addHouse, addSite, canPlaceHouse, canPlaceSite, type Board } from './board.ts';
import type { BuildingKind, Config } from './config.ts';
import { inRect, type Grid, type Rect } from './grid.ts';
import { siteCells, siteEntrances, type Site } from './layout.ts';
import { between, int, makeRng, next, type Rng } from './random.ts';

export type Growth = {
  rng: Rng;
  // 다음 건물과 다음 집까지 남은 초.
  dest: number;
  house: number;
  // 칸마다 속한 강가(물로 나뉜 땅 덩어리)의 번호. 물 칸은 -1이다.
  banks: number[];
  // 첫 건물이 선 강가. 처음 두 주의 건물은 여기에만 생긴다.
  firstBank: number;
};

// 판의 진행 상태 중 성장이 읽는 값.
export type GrowthContext = { config: Config; active: Rect; week: number; mode: 'single' | 'multi' };

const EPS = 1e-9;
// 난수 흐름 번호. 수요(2)와 제시(1)와 겹치지 않게 한다.
const GROWTH_STREAM = 3;
// "약 몇 초마다"의 흔들림. 수요 간격과 같은 ±30%다 (SPEC 4절).
const JITTER = 0.3;
// 처음 두 주는 작은 건물만, 첫 건물의 강가에만 생긴다. 다섯째 주부터 역, 여섯째 주부터 복합 단지 (SPEC 5절).
const EARLY_WEEKS = 2;
const STATION_WEEK = 4;
const DOUBLE_WEEK = 5;

function isWet(g: Grid, i: number): boolean {
  return g.cells[i] === 'water' || g.cells[i] === 'railWater';
}

// 물이 아닌 칸을 가로세로 이웃으로 묶은 덩어리. 강의 이웃한 줄은 서로 겹치므로 대각선으로는 건너지 않는다.
export function riverBanks(g: Grid): number[] {
  const banks = Array<number>(g.w * g.h).fill(-1);
  let id = 0;
  for (let s = 0; s < banks.length; s++) {
    if (banks[s] >= 0 || isWet(g, s)) continue;
    const stack = [s];
    banks[s] = id;
    while (stack.length) {
      const i = stack.pop() as number;
      const x = i % g.w;
      const y = Math.floor(i / g.w);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
        const n = ny * g.w + nx;
        if (banks[n] < 0 && !isWet(g, n)) {
          banks[n] = id;
          stack.push(n);
        }
      }
    }
    id++;
  }
  return banks;
}

function jittered(r: Rng, base: number): number {
  return base * between(r, 1 - JITTER, 1 + JITTER);
}

function destGap(c: GrowthContext, r: Rng): number {
  const rules = c.config.rules;
  return jittered(r, rules.destEvery / (1 + rules.destSpeedup * c.week));
}

export function newGrowth(config: Config, grid: Grid, seed: number): Growth {
  const rng = makeRng(seed, GROWTH_STREAM);
  const c: GrowthContext = { config, active: { x: 0, y: 0, w: 0, h: 0 }, week: 0, mode: 'single' };
  return { rng, dest: destGap(c, rng), house: jittered(rng, config.rules.houseEvery), banks: riverBanks(grid), firstBank: -1 };
}

// 열린 유형의 수. 유형 번호는 0부터 이 수 미만이다.
export function openTypes(config: Config, week: number): number {
  return config.rules.typeWeeks.filter(w => week >= w).length;
}

// 유형마다 필요한 집의 수. 수요는 그 유형 건물들의 1초당 사람 수이고(SPEC 4절), 건물이 없는 유형은 0채다.
export function housesNeeded(b: Board, c: GrowthContext, type: number): number {
  const r = c.config.rules;
  const growth = 1 + r[c.mode].rateGrowth * c.week;
  let demand = 0;
  for (const bd of b.buildings) {
    if (bd.type === type) demand += (c.config.buildings[b.sites[bd.site].kind].rate * growth) / r.requestEvery;
  }
  if (demand <= 0) return 0;
  return Math.max(2, Math.ceil((demand * r.tripTime) / r.carsPerHouse * r.spare - EPS));
}

function buildingCount(b: Board, types: number): number[] {
  const n = Array<number>(types).fill(0);
  for (const bd of b.buildings) if (bd.type < types) n[bd.type]++;
  return n;
}

// 건물이 가장 적은 유형부터의 순서. 같으면 번호가 작은 유형이 먼저다.
function typesByFewest(b: Board, types: number): number[] {
  const n = buildingCount(b, types);
  return [...n.keys()].sort((a, c) => n[a] - n[c] || a - c);
}

function makeSite(config: Config, kind: BuildingKind, x: number, y: number, types: number[], parkingTop = false): Site {
  const { w, h } = config.buildings[kind];
  return { kind, x, y, w, h, types, parkingTop, entrances: siteEntrances(x, y, w, h, parkingTop) };
}

function pick<T>(r: Rng, list: T[]): T | null {
  return list.length ? list[int(r, list.length)] : null;
}

function onBank(gr: Growth, b: Board, s: Site, bank: number): boolean {
  return siteCells(s).every(([x, y]) => gr.banks[y * b.grid.w + x] === bank);
}

// 열린 영역 안에 놓을 수 있는 터 중 하나를 고른다. bank가 0 이상이면 그 강가 안의 자리만 본다.
function placeSite(gr: Growth, b: Board, c: GrowthContext, kind: BuildingKind, types: number[], bank: number): boolean {
  const { w, h } = c.config.buildings[kind];
  const a = c.active;
  const spots: Site[] = [];
  for (let y = a.y; y + h <= a.y + a.h; y++) {
    for (let x = a.x; x + w <= a.x + a.w; x++) {
      const s = makeSite(c.config, kind, x, y, types);
      if (canPlaceSite(b, a, s) && (bank < 0 || onBank(gr, b, s, bank))) spots.push(s);
    }
  }
  const s = pick(gr.rng, spots);
  if (!s) return false;
  addSite(b, s);
  return true;
}

// 지도를 가로지르는 가로 철로의 줄 번호.
function railRows(g: Grid): number[] {
  const rows: number[] = [];
  for (let y = 0; y < g.h; y++) {
    let full = true;
    for (let x = 0; x < g.w && full; x++) {
      const t = g.cells[y * g.w + x];
      full = t === 'rail' || t === 'railWater';
    }
    if (full) rows.push(y);
  }
  return rows;
}

// 역은 본체 줄이 가로 철로에 붙고 주차장은 그 반대쪽 끝 줄이다. 세로 철로에는 놓지 않는다(QUESTIONS 3).
function placeStation(gr: Growth, b: Board, c: GrowthContext, type: number): boolean {
  const { w, h } = c.config.buildings.station;
  const a = c.active;
  const spots: Site[] = [];
  for (const ry of railRows(b.grid)) {
    for (const [y, parkingTop] of [[ry - h, true], [ry + 1, false]] as [number, boolean][]) {
      if (y < a.y || y + h > a.y + a.h) continue;
      for (let x = a.x; x + w <= a.x + a.w; x++) {
        const s = makeSite(c.config, 'station', x, y, [type], parkingTop);
        if (canPlaceSite(b, a, s)) spots.push(s);
      }
    }
  }
  const s = pick(gr.rng, spots);
  if (!s) return false;
  addSite(b, s);
  return true;
}

function hasKind(b: Board, kind: BuildingKind): boolean {
  return b.sites.some(s => s.kind === kind);
}

// growMix의 비율로 종류를 고른다. 아는 종류(small, large, double)만 본다.
function mixKind(r: Rng, mix: Record<string, number>): BuildingKind {
  const kinds = (['small', 'large', 'double'] as BuildingKind[]).filter(k => (mix[k] ?? 0) > 0);
  const total = kinds.reduce((s, k) => s + mix[k], 0);
  if (total <= 0) return 'small';
  let roll = next(r) * total;
  for (const k of kinds) {
    roll -= mix[k];
    if (roll < 0) return k;
  }
  return kinds[kinds.length - 1];
}

// 새 건물 하나. 역과 복합 단지를 먼저 시도하고, 아니면 비율로 고른 종류를, 자리가 없으면 작은 건물을 놓는다.
function growBuilding(gr: Growth, b: Board, c: GrowthContext): void {
  const types = openTypes(c.config, c.week);
  if (types < 1) return;
  const order = typesByFewest(b, types);
  if (c.week < EARLY_WEEKS) {
    placeSite(gr, b, c, 'small', [order[0]], gr.firstBank);
    return;
  }
  if (c.week >= STATION_WEEK && !hasKind(b, 'station') && railRows(b.grid).length && placeStation(gr, b, c, order[0])) return;
  if (c.week >= DOUBLE_WEEK && !hasKind(b, 'double') && types >= 2 && placeSite(gr, b, c, 'double', [order[0], order[1]], -1)) return;
  let kind = mixKind(gr.rng, c.config.rules.growMix);
  if (kind === 'double' && types < 2) kind = 'small';
  const chosen = kind === 'double' ? [order[0], order[1]] : [order[0]];
  if (placeSite(gr, b, c, kind, chosen, -1)) return;
  if (kind !== 'small') placeSite(gr, b, c, 'small', [order[0]], -1);
}

// 터까지의 거리. 가로와 세로 칸 수 중 큰 값이다.
function distanceTo(s: Site, x: number, y: number): number {
  const dx = Math.max(s.x - x, 0, x - (s.x + s.w - 1));
  const dy = Math.max(s.y - y, 0, y - (s.y + s.h - 1));
  return Math.max(dx, dy);
}

// 유형의 집 하나를 놓는다. 같은 유형의 가장 가까운 건물과의 거리가 houseRange 안인 칸을 먼저 고르고,
// 그런 칸이 없으면 열린 영역의 가능한 칸 아무 곳에 놓는다.
function placeHouse(gr: Growth, b: Board, c: GrowthContext, type: number): boolean {
  const r = c.config.rules;
  const [lo, hi] = r.houseRange;
  const mine = b.sites.filter(s => s.types.includes(type));
  const near: [number, number][] = [];
  const any: [number, number][] = [];
  const a = c.active;
  for (let y = a.y; y < a.y + a.h; y++) {
    for (let x = a.x; x < a.x + a.w; x++) {
      if (!inRect(a, x, y) || !canPlaceHouse(b, a, x, y, r.maxCrowd)) continue;
      any.push([x, y]);
      const d = Math.min(...mine.map(s => distanceTo(s, x, y)));
      if (d >= lo && d <= hi) near.push([x, y]);
    }
  }
  const at = pick(gr.rng, near.length ? near : any);
  if (!at) return false;
  addHouse(b, { x: at[0], y: at[1], type });
  return true;
}

// 집이 가장 모자란 유형. 모자란 유형이 없으면 -1이다. 같으면 번호가 작은 유형이 먼저다.
function shortType(b: Board, c: GrowthContext): number {
  const types = openTypes(c.config, c.week);
  const have = Array<number>(types).fill(0);
  for (const h of b.houses) if (h.type < types) have[h.type]++;
  let best = -1;
  let gap = 0;
  for (let t = 0; t < types; t++) {
    const lack = housesNeeded(b, c, t) - have[t];
    if (lack > gap) {
      best = t;
      gap = lack;
    }
  }
  return best;
}

// 시작 배치: 첫 유형의 작은 건물 하나와 그 유형에 필요한 수의 집. 모두 처음 열린 영역 안에 놓는다 (SPEC 2절).
export function seedCity(gr: Growth, b: Board, c: GrowthContext): void {
  if (!placeSite(gr, b, c, 'small', [0], -1)) return;
  const s = b.sites[b.sites.length - 1];
  gr.firstBank = gr.banks[s.y * b.grid.w + s.x];
  const need = housesNeeded(b, c, 0);
  for (let n = 0; n < need; n++) if (!placeHouse(gr, b, c, 0)) break;
}

// 한 step 동안의 성장. 건물과 집의 시계를 줄이고 때가 되면 하나씩 놓는다.
export function grow(gr: Growth, b: Board, c: GrowthContext): void {
  const step = c.config.rules.step;
  gr.dest -= step;
  if (gr.dest <= EPS) {
    growBuilding(gr, b, c);
    gr.dest += destGap(c, gr.rng);
  }
  gr.house -= step;
  if (gr.house <= EPS) {
    const t = shortType(b, c);
    if (t >= 0) placeHouse(gr, b, c, t);
    gr.house += jittered(gr.rng, c.config.rules.houseEvery);
  }
}
