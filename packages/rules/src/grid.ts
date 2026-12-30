// 지도, 활성 영역, 무작위 지도 생성 (SPEC 2절).
import type { Rules } from './config.ts';
import { between, int, makeRng, next, type Rng } from './random.ts';

export type Cell = [number, number];
export type Terrain = 'land' | 'water' | 'hill' | 'rail' | 'railWater';
export type Grid = { w: number; h: number; cells: Terrain[] };
export type Rect = { x: number; y: number; w: number; h: number };

// data/maps/*.json의 legend를 따른다.
const FROM_CHAR: Record<string, Terrain> = { '.': 'land', '~': 'water', '^': 'hill', '=': 'rail', '#': 'railWater' };
const TO_CHAR: Record<Terrain, string> = { land: '.', water: '~', hill: '^', rail: '=', railWater: '#' };

// 난수 흐름 번호. 지도와 판 진행이 서로의 난수 사용량에 영향을 주지 않게 나눈다.
export const MAP_STREAM = 1;

export function parseGrid(rows: string[]): Grid {
  const h = rows.length;
  const w = h ? rows[0].length : 0;
  if (!w) throw new Error('지도가 비어 있다');
  const cells: Terrain[] = [];
  for (const row of rows) {
    if (row.length !== w) throw new Error('지도 줄의 길이가 서로 다르다');
    for (const ch of row) {
      const t = FROM_CHAR[ch];
      if (!t) throw new Error(`알 수 없는 칸: ${ch}`);
      cells.push(t);
    }
  }
  return { w, h, cells };
}

export function gridRows(g: Grid): string[] {
  const rows: string[] = [];
  for (let y = 0; y < g.h; y++) {
    let row = '';
    for (let x = 0; x < g.w; x++) row += TO_CHAR[g.cells[y * g.w + x]];
    rows.push(row);
  }
  return rows;
}

export function inBounds(g: Grid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < g.w && y < g.h;
}

export function terrainAt(g: Grid, x: number, y: number): Terrain {
  return g.cells[y * g.w + x];
}

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

// 지도가 세로로 길면 단계의 가로와 세로를 바꾼다.
export function levelSize(g: Grid, level: number[]): [number, number] {
  const [a, b] = level;
  return g.h > g.w ? [b, a] : [a, b];
}

// weekIndex(0부터)에 열린 가운데 영역.
export function activeRect(g: Grid, rules: Rules, weekIndex: number): Rect {
  let level = 0;
  rules.levelWeeks.forEach((wk, i) => {
    if (weekIndex >= wk) level = i;
  });
  const [lw, lh] = levelSize(g, rules.levels[Math.min(level, rules.levels.length - 1)]);
  const w = Math.min(lw, g.w);
  const h = Math.min(lh, g.h);
  return { x: Math.floor((g.w - w) / 2), y: Math.floor((g.h - h) / 2), w, h };
}

// 시작 번호로 강, 산, 철로를 만든다. 가로로 긴 지도로 만든 뒤 portrait이면 뒤집는다.
export function generateMap(rules: Rules, seed: number, portrait = false): Grid {
  const r = makeRng(seed, MAP_STREAM);
  const [W, H] = rules.levels[rules.levels.length - 1];
  const g: Grid = { w: W, h: H, cells: Array<Terrain>(W * H).fill('land') };
  carveRiver(g, r);
  layRail(g, r, rules.railChance);
  raiseHills(g, r, rules);
  return portrait ? transpose(g) : g;
}

// 위에서 아래로 흐르며 한 번 꺾이는 강. 폭은 두 칸이고 가끔 세 칸이다.
// 줄마다 왼쪽 끝이 한 칸까지만 움직여서 비스듬한 도로가 강의 모서리로 빠져나가지 못한다.
function carveRiver(g: Grid, r: Rng): void {
  const { w, h } = g;
  const top = between(r, w * 0.3, w * 0.7);
  const bendY = between(r, h * 0.3, h * 0.7);
  const bendX = clamp(top + between(r, -0.15, 0.15) * w, w * 0.2, w * 0.8);
  const bottom = clamp(bendX + between(r, -0.15, 0.15) * w, w * 0.2, w * 0.8);
  let prev = -1;
  for (let y = 0; y < h; y++) {
    const cx = y <= bendY ? top + ((bendX - top) * y) / bendY : bendX + ((bottom - bendX) * (y - bendY)) / (h - 1 - bendY);
    let left = Math.round(cx - 1);
    if (prev >= 0) left = clamp(left, prev - 1, prev + 1);
    left = clamp(left, 0, w - 3);
    prev = left;
    const width = next(r) < 0.3 ? 3 : 2;
    for (let x = left; x < left + width && x < w; x++) g.cells[y * w + x] = 'water';
  }
}

// railChance의 확률로 지도를 끝까지 가로지르는 곧은 철로 한 줄. 세로 철로는 강과 나란히 겹치지 않는 열에 놓는다.
function layRail(g: Grid, r: Rng, chance: number): void {
  if (next(r) >= chance) return;
  const { w, h } = g;
  if (next(r) < 0.5) {
    const y = 2 + int(r, h - 4);
    for (let x = 0; x < w; x++) g.cells[y * w + x] = g.cells[y * w + x] === 'water' ? 'railWater' : 'rail';
    return;
  }
  const dry: number[] = [];
  for (let x = 2; x < w - 2; x++) {
    let wet = false;
    for (let y = 0; y < h; y++) if (g.cells[y * w + x] === 'water') wet = true;
    if (!wet) dry.push(x);
  }
  if (!dry.length) return;
  const x = dry[int(r, dry.length)];
  for (let y = 0; y < h; y++) g.cells[y * w + x] = 'rail';
}

// hillCount개의 산. 처음 열린 영역 밖에 중심을 두어 시작 배치를 막지 않는다.
function raiseHills(g: Grid, r: Rng, rules: Rules): void {
  const first = activeRect(g, rules, 0);
  for (let n = 0; n < rules.hillCount; n++) {
    let cx = -1;
    let cy = -1;
    for (let tries = 0; tries < 50; tries++) {
      const x = int(r, g.w);
      const y = int(r, g.h);
      if (g.cells[y * g.w + x] === 'land' && !inRect(first, x, y)) {
        cx = x;
        cy = y;
        break;
      }
    }
    if (cx < 0) continue;
    const radius = between(r, 1.2, 2.2);
    const reach = Math.ceil(radius + 1);
    for (let y = cy - reach; y <= cy + reach; y++) {
      for (let x = cx - reach; x <= cx + reach; x++) {
        if (!inBounds(g, x, y) || g.cells[y * g.w + x] !== 'land') continue;
        if (Math.hypot(x - cx, y - cy) + between(r, -0.4, 0.4) <= radius) g.cells[y * g.w + x] = 'hill';
      }
    }
  }
}

function transpose(g: Grid): Grid {
  const cells: Terrain[] = [];
  for (let y = 0; y < g.w; y++) for (let x = 0; x < g.h; x++) cells.push(g.cells[x * g.w + y]);
  return { w: g.h, h: g.w, cells };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
