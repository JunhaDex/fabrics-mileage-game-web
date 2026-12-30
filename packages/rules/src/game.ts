// 판 전체: 참가자 목록, 시작 번호, 고정 시간 간격, 명령 (SPEC 10절).
import {
  addHouse,
  addSite,
  cellAt,
  erase,
  flushErase,
  inventory,
  isLinked,
  link,
  newBoard,
  placeOverpass,
  placeRoundabout,
  type Board,
  type House,
  type Inventory,
  type Reject,
} from './board.ts';
import type { BuildingKind, Config } from './config.ts';
import { activeRect, generateMap, gridRows, parseGrid, type Cell, type Grid, type Rect } from './grid.ts';
import { copyEntrances, siteEntrances, type Entrance, type Site } from './layout.ts';
import { makeRng, type Rng } from './random.ts';
import {
  busyCells,
  carsOut,
  carViews,
  closedCrossings,
  newTraffic,
  parkedAt,
  stepTraffic,
  trainViews,
  type CarView,
  type Traffic,
  type TrainView,
} from './traffic.ts';

export type Mode = 'single' | 'multi';

export type Player = { board: Board; traffic: Traffic; score: number; over: boolean };

export type Game = {
  config: Config;
  grid: Grid;
  mode: Mode;
  seed: number;
  // false면 집, 건물, 사람이 저절로 생기지 않는다(합격 시험의 고정 배치).
  auto: boolean;
  rng: Rng;
  players: Player[];
  // 지난 step의 수. 시간은 ticks × step이다.
  ticks: number;
  // step에 못 미쳐 다음 진행으로 넘긴 시간.
  carry: number;
};

export type SiteInput = {
  kind: BuildingKind;
  x: number;
  y: number;
  // double은 [왼쪽, 오른쪽] 두 유형을 받는다.
  type: number | number[];
  entrances?: Entrance[];
  parkingTop?: boolean;
};

export type CreateOptions = {
  grid: string[];
  players?: number;
  mode?: Mode;
  houses?: House[];
  sites?: SiteInput[];
  inventory?: Partial<Inventory>;
  seed?: number;
  auto?: boolean;
};

export type RandomOptions = {
  seed: number;
  players?: number;
  mode?: Mode;
  // 화면이 세로로 길면 true. 판을 만들 때 한 번만 정한다.
  portrait?: boolean;
  // config.map이 있으면 화면이 data/maps/에서 읽어 넘긴다. 규칙은 파일을 읽지 않는다.
  grid?: string[];
};

export type Command =
  | { type: 'link'; from: Cell; to: Cell }
  | { type: 'erase'; at: Cell }
  | { type: 'overpass'; from: Cell; to: Cell }
  | { type: 'roundabout'; at: Cell }
  | { type: 'choose'; index: number };

export type CommandResult = { ok: true } | { ok: false; reason: Reject | 'over' | 'player' | 'unsupported' };

export type BuildingView = { waiting: number; parked: number; warning: number };

export type PlayerView = {
  time: number;
  week: number;
  score: number;
  over: boolean;
  choice: string[] | null;
  inventory: Inventory;
  carsOut: number;
  buildings: BuildingView[];
};

export type Snapshot = {
  seed: number;
  mode: Mode;
  time: number;
  week: number;
  size: { w: number; h: number };
  rows: string[];
  active: Rect;
  players: {
    score: number;
    over: boolean;
    inventory: Inventory;
    houses: House[];
    sites: Site[];
    buildings: { site: number; type: number; waiting: number; warning: number }[];
    roads: Cell[];
    // 지상의 도로 연결. 회전교차로 고리 안의 연결과 고가도로는 들지 않는다.
    links: [Cell, Cell][];
    // 회전교차로의 가운데 칸.
    roundabouts: Cell[];
    // 고가도로의 두 끝 칸.
    overpasses: [Cell, Cell][];
    erasing: Cell[];
    // 집 밖에 있는 자동차. 주차한 차는 입구 칸에 있다.
    cars: CarView[];
    // 지금 지나는 열차와 닫힌 건널목 칸.
    trains: TrainView[];
    closed: Cell[];
  }[];
};

function toSite(config: Config, s: SiteInput): Site {
  const { w, h } = config.buildings[s.kind];
  const parkingTop = s.parkingTop ?? false;
  const types = Array.isArray(s.type) ? [...s.type] : s.kind === 'double' ? [s.type, s.type] : [s.type];
  const entrances = s.entrances ?? siteEntrances(s.x, s.y, w, h, parkingTop);
  return { kind: s.kind, x: s.x, y: s.y, w, h, types, parkingTop, entrances };
}

function makeGame(config: Config, grid: Grid, o: Omit<CreateOptions, 'grid'>, owned: Inventory): Game {
  const seed = o.seed ?? 0;
  const count = o.players ?? 1;
  if (count < 1) throw new Error('참가자는 한 명 이상이다');
  const players: Player[] = [];
  for (let p = 0; p < count; p++) {
    const board = newBoard(grid, owned);
    for (const h of o.houses ?? []) addHouse(board, h);
    for (const s of o.sites ?? []) addSite(board, toSite(config, s));
    players.push({ board, traffic: newTraffic(grid), score: 0, over: false });
  }
  return { config, grid, mode: o.mode ?? 'single', seed, auto: o.auto ?? true, rng: makeRng(seed), players, ticks: 0, carry: 0 };
}

// 정해진 배치로 판을 만든다.
export function createGame(config: Config, o: CreateOptions): Game {
  const inv = o.inventory ?? {};
  const owned: Inventory = { roads: inv.roads ?? 0, bridges: inv.bridges ?? 0, overpasses: inv.overpasses ?? 0, roundabouts: inv.roundabouts ?? 0 };
  return makeGame(config, parseGrid(o.grid), o, owned);
}

// 시작 번호로 판을 만든다. 시작 배치(첫 건물과 집)는 도시의 성장 규칙(SPEC 5절)이 맡는다.
export function createRandomGame(config: Config, o: RandomOptions): Game {
  let grid: Grid;
  if (o.grid) grid = parseGrid(o.grid);
  else if (config.map === null) grid = generateMap(config.rules, o.seed, o.portrait ?? false);
  else throw new Error(`고정 지도 ${config.map}의 grid를 넘겨야 한다`);
  const r = config.rules;
  const owned: Inventory = { roads: r.startRoads, bridges: r.startBridges, overpasses: 0, roundabouts: 0 };
  return makeGame(config, grid, { seed: o.seed, players: o.players, mode: o.mode, auto: true }, owned);
}

export function gameTime(g: Game): number {
  return Math.round(g.ticks * g.config.rules.step * 1e6) / 1e6;
}

// 0부터 세는 주. 열린 영역과 유형은 이 값으로 정한다.
export function weekIndex(g: Game): number {
  return Math.floor(gameTime(g) / g.config.rules[g.mode].week + 1e-9);
}

export function activeArea(g: Game): Rect {
  return activeRect(g.grid, g.config.rules, weekIndex(g));
}

// 지우기를 먼저 처리해(지나갈 차가 남은 칸은 미룬다) 새로 나가는 차가 지워진 칸을 쓰지 않게 한다.
function tick(g: Game): void {
  for (const p of g.players) {
    const busy = busyCells(p.traffic);
    flushErase(p.board, i => busy.has(i));
    p.score += stepTraffic(p.traffic, p.board, g.config);
  }
  g.ticks++;
}

// 게임 시간을 seconds만큼 step 단위로 진행한다. 나누어떨어지지 않는 나머지는 다음 진행에 넘긴다.
export function advance(g: Game, seconds: number): void {
  const step = g.config.rules.step;
  g.carry += seconds;
  const n = Math.floor(g.carry / step + 1e-9);
  g.carry = Math.max(0, g.carry - n * step);
  for (let k = 0; k < n; k++) tick(g);
}

export function command(g: Game, player: number, c: Command): CommandResult {
  const p = g.players[player];
  if (!p) return { ok: false, reason: 'player' };
  if (p.over) return { ok: false, reason: 'over' };
  let reason: Reject | null;
  switch (c.type) {
    case 'link':
      reason = link(p.board, activeArea(g), c.from, c.to);
      break;
    case 'erase':
      reason = erase(p.board, c.at);
      break;
    case 'roundabout':
      reason = placeRoundabout(p.board, activeArea(g), c.at);
      break;
    case 'overpass':
      reason = placeOverpass(p.board, activeArea(g), c.from, c.to);
      break;
    default:
      return { ok: false, reason: 'unsupported' };
  }
  return reason ? { ok: false, reason } : { ok: true };
}

export function linked(g: Game, player: number, a: Cell, b: Cell): boolean {
  const p = g.players[player];
  return p ? isLinked(p.board, a, b) : false;
}

export function setWaiting(g: Game, player: number, building: number, count: number): void {
  const b = g.players[player]?.board.buildings[building];
  if (!b) throw new Error(`건물 없음: ${player}, ${building}`);
  b.waiting = count;
}

// 싱글은 그 한 명이 끝나면, 멀티는 남은 사람이 한 명 이하가 되면 판이 끝난다.
export function finished(g: Game): boolean {
  const alive = g.players.filter(p => !p.over).length;
  return g.mode === 'single' ? alive === 0 : alive <= 1;
}

// view의 week는 1부터 센다(화면에 보이는 주).
export function view(g: Game, player: number): PlayerView {
  const p = g.players[player];
  if (!p) throw new Error(`참가자 없음: ${player}`);
  return {
    time: gameTime(g),
    week: weekIndex(g) + 1,
    score: p.score,
    over: p.over,
    choice: null,
    inventory: inventory(p.board),
    carsOut: carsOut(p.traffic),
    buildings: p.board.buildings.map((b, i) => ({ waiting: b.waiting, parked: parkedAt(p.traffic, i), warning: b.warning })),
  };
}

// 화면이 그릴 전체 상태. 판과 공유하지 않는 사본이다.
export function snapshot(g: Game): Snapshot {
  return {
    seed: g.seed,
    mode: g.mode,
    time: gameTime(g),
    week: weekIndex(g) + 1,
    size: { w: g.grid.w, h: g.grid.h },
    rows: gridRows(g.grid),
    active: activeArea(g),
    players: g.players.map(p => {
      const b = p.board;
      const links: [Cell, Cell][] = [];
      for (const [i, near] of b.adj) {
        for (const n of near) {
          if (i > n) continue;
          const a = cellAt(g.grid, i);
          const c = cellAt(g.grid, n);
          // 이웃하지 않은 연결은 고가도로뿐이다.
          if (Math.max(Math.abs(a[0] - c[0]), Math.abs(a[1] - c[1])) > 1) continue;
          const oi = b.occupant.get(i);
          const on = b.occupant.get(n);
          if (oi?.kind === 'roundabout' && on?.kind === 'roundabout' && oi.center === on.center) continue;
          links.push([a, c]);
        }
      }
      return {
        score: p.score,
        over: p.over,
        inventory: inventory(b),
        houses: b.houses.map(h => ({ ...h })),
        sites: b.sites.map(s => ({ ...s, types: [...s.types], entrances: copyEntrances(s.entrances) })),
        buildings: b.buildings.map(x => ({ ...x })),
        roads: [...b.roads].map(i => cellAt(g.grid, i)),
        links,
        roundabouts: [...b.roundabouts.values()].map(r => [r.x, r.y] as Cell),
        overpasses: [...b.overpasses.values()].map(o => [[...o.from], [...o.to]] as [Cell, Cell]),
        erasing: [...b.erasing].map(i => cellAt(g.grid, i)),
        cars: carViews(p.traffic, g.grid),
        trains: trainViews(p.traffic, g.config.rules),
        closed: closedCrossings(p.traffic, b, g.config.rules).map(i => cellAt(g.grid, i)),
      };
    }),
  };
}
