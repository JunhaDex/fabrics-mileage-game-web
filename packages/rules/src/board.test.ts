import { describe, expect, it } from 'vitest';
import data from '../../../data/config.json' with { type: 'json' };
import type { Config } from './config.ts';
import { advance, command, createGame, linked, snapshot, view, type CreateOptions, type Game } from './game.ts';
import type { Cell } from './grid.ts';

const config: Config = data;
const W = 27;
const H = 18;
const blank = () => Array<string>(H).fill('.'.repeat(W));
const withCol = (x: number, n: number, k: string) => blank().map(r => r.slice(0, x) + k.repeat(n) + r.slice(x + n));
const inv = (roads: number, bridges = 0) => ({ roads, bridges, overpasses: 0, roundabouts: 0 });

// 집(8,9)과 작은 건물(15,7). 건물의 입구는 (15,9)와 (16,9), 바깥 칸은 (14,9)와 (17,9)이다.
function make(o: Partial<CreateOptions> = {}): Game {
  return createGame(config, {
    grid: blank(),
    houses: [{ x: 8, y: 9, type: 0 }],
    sites: [{ kind: 'small', x: 15, y: 7, type: 0 }],
    inventory: inv(40),
    auto: false,
    ...o,
  });
}

const link = (g: Game, from: Cell, to: Cell, player = 0) => command(g, player, { type: 'link', from, to });
const roads = (g: Game, player = 0) => view(g, player).inventory.roads;

describe('도로', () => {
  it('새 칸마다 하나씩 쓰고, 지우면 다음 시간 진행에서 돌아온다', () => {
    const g = make();
    link(g, [10, 12], [11, 12]);
    link(g, [11, 12], [12, 12]);
    expect(roads(g)).toBe(37);
    expect(link(g, [10, 12], [11, 12]).ok).toBe(true);
    expect(roads(g)).toBe(37);
    for (const x of [10, 11, 12]) expect(command(g, 0, { type: 'erase', at: [x, 12] }).ok).toBe(true);
    expect(roads(g)).toBe(37);
    advance(g, 0.2);
    expect(roads(g)).toBe(40);
    expect(linked(g, 0, [10, 12], [11, 12])).toBe(false);
  });

  it('이미 놓인 칸 사이를 잇는 데는 자원을 쓰지 않는다', () => {
    const g = make();
    link(g, [10, 12], [11, 12]);
    link(g, [11, 12], [11, 11]);
    link(g, [10, 12], [10, 11]);
    expect(roads(g)).toBe(36);
    expect(link(g, [10, 11], [11, 11]).ok).toBe(true);
    expect(roads(g)).toBe(36);
  });

  it('모자라면 거절하고 아무것도 바꾸지 않는다', () => {
    const g = make({ inventory: inv(1) });
    expect(link(g, [10, 12], [11, 12])).toEqual({ ok: false, reason: 'no-roads' });
    expect(roads(g)).toBe(1);
    expect(linked(g, 0, [10, 12], [11, 12])).toBe(false);
    expect(snapshot(g).players[0].roads).toEqual([]);
  });

  it('이웃하지 않은 칸이나 열리지 않은 칸은 잇지 않는다', () => {
    const g = make();
    expect(link(g, [10, 12], [12, 12])).toEqual({ ok: false, reason: 'not-adjacent' });
    expect(link(g, [10, 12], [10, 12])).toEqual({ ok: false, reason: 'not-adjacent' });
    expect(link(g, [2, 2], [3, 2])).toEqual({ ok: false, reason: 'inactive' });
    expect(link(g, [26, 17], [27, 17])).toEqual({ ok: false, reason: 'bounds' });
  });

  it('지우기를 받은 칸에는 새로 잇지 않는다', () => {
    const g = make();
    link(g, [10, 12], [11, 12]);
    command(g, 0, { type: 'erase', at: [11, 12] });
    expect(link(g, [11, 12], [12, 12])).toEqual({ ok: false, reason: 'erasing' });
    expect(command(g, 0, { type: 'erase', at: [5, 5] })).toEqual({ ok: false, reason: 'nothing' });
  });

  it('비스듬한 도로끼리는 엇갈릴 수 없다', () => {
    const g = make();
    expect(link(g, [10, 11], [11, 12]).ok).toBe(true);
    expect(link(g, [11, 11], [10, 12])).toEqual({ ok: false, reason: 'crossing' });
    expect(link(g, [10, 12], [11, 11])).toEqual({ ok: false, reason: 'crossing' });
    expect(link(g, [11, 11], [12, 12]).ok).toBe(true);
  });
});

describe('건물과 집', () => {
  it('건물은 정해진 입구 두 곳으로만 이어진다', () => {
    const g = make();
    expect(link(g, [15, 10], [15, 9])).toEqual({ ok: false, reason: 'entrance' });
    expect(link(g, [14, 7], [15, 7])).toEqual({ ok: false, reason: 'occupied' });
    expect(link(g, [14, 8], [15, 9])).toEqual({ ok: false, reason: 'entrance' });
    expect(link(g, [14, 9], [15, 9]).ok).toBe(true);
    expect(link(g, [17, 9], [16, 9]).ok).toBe(true);
    expect(roads(g)).toBe(38);
  });

  it('집의 진입로는 하나이고, 다시 이으면 돌아간다', () => {
    const g = make();
    for (const t of [[9, 9], [8, 10], [7, 8]] as Cell[]) expect(link(g, [8, 9], t).ok).toBe(true);
    expect(linked(g, 0, [8, 9], [9, 9])).toBe(false);
    expect(linked(g, 0, [8, 9], [8, 10])).toBe(false);
    expect(linked(g, 0, [8, 9], [7, 8])).toBe(true);
    // 끊긴 쪽 도로 칸은 남는다.
    expect(roads(g)).toBe(37);
  });

  it('집끼리, 집과 입구는 바로 잇지 않는다', () => {
    const g = make({ houses: [{ x: 8, y: 9, type: 0 }, { x: 9, y: 9, type: 0 }, { x: 14, y: 9, type: 0 }] });
    expect(link(g, [8, 9], [9, 9])).toEqual({ ok: false, reason: 'occupied' });
    expect(link(g, [14, 9], [15, 9])).toEqual({ ok: false, reason: 'occupied' });
  });

  it('집의 진입로를 지우면 연결만 끊긴다', () => {
    const g = make();
    link(g, [8, 9], [9, 9]);
    expect(command(g, 0, { type: 'erase', at: [8, 9] }).ok).toBe(true);
    advance(g, 0.05);
    expect(linked(g, 0, [8, 9], [9, 9])).toBe(false);
    expect(roads(g)).toBe(39);
    expect(snapshot(g).players[0].houses).toEqual([{ x: 8, y: 9, type: 0 }]);
  });
});

describe('지형과 다리', () => {
  it('강은 다리가 있어야 건너고, 다리는 곧아야 한다', () => {
    const grid = withCol(11, 2, '~');
    const no = make({ grid });
    expect(link(no, [9, 12], [10, 12]).ok).toBe(true);
    expect(link(no, [10, 12], [11, 12])).toEqual({ ok: false, reason: 'no-bridges' });

    const g = make({ grid, inventory: inv(40, 1) });
    expect(link(g, [10, 12], [11, 12]).ok).toBe(true);
    expect(link(g, [11, 12], [12, 11])).toEqual({ ok: false, reason: 'bridge-shape' });
    expect(link(g, [11, 12], [12, 12]).ok).toBe(true);
    expect(link(g, [12, 12], [13, 12]).ok).toBe(true);
    expect(view(g, 0).inventory.bridges).toBe(0);
    expect(link(g, [10, 5], [11, 5])).toEqual({ ok: false, reason: 'no-bridges' });
    // 물 위에서 갈라질 수도 없다.
    expect(link(g, [12, 12], [12, 13])).toEqual({ ok: false, reason: 'bridge-shape' });
  });

  it('다리를 지우면 한 덩어리가 함께 사라지고 다리와 도로가 돌아온다', () => {
    const g = make({ grid: withCol(11, 2, '~'), inventory: inv(40, 1) });
    link(g, [10, 12], [11, 12]);
    link(g, [11, 12], [12, 12]);
    link(g, [12, 12], [13, 12]);
    command(g, 0, { type: 'erase', at: [12, 12] });
    advance(g, 0.05);
    expect(view(g, 0).inventory).toEqual(inv(38, 1));
    expect(linked(g, 0, [9, 12], [10, 12])).toBe(false);
  });

  it('산에는 도로를 놓을 수 없다', () => {
    const g = make({ grid: withCol(11, 1, '^') });
    expect(link(g, [10, 12], [11, 12])).toEqual({ ok: false, reason: 'hill' });
  });

  it('철로에는 도로를 놓고, 물 위의 철로에는 놓지 않는다', () => {
    const grid = blank().map((r, y) => (y === 12 ? r.slice(0, 10) + '=#' + r.slice(12) : r));
    const g = make({ grid, inventory: inv(40, 1) });
    expect(link(g, [10, 11], [10, 12]).ok).toBe(true);
    expect(link(g, [11, 11], [11, 12])).toEqual({ ok: false, reason: 'rail-water' });
  });
});

describe('참가자', () => {
  it('플레이어마다 도시가 따로 있다', () => {
    const g = make({ players: 2, mode: 'multi' });
    link(g, [10, 12], [11, 12]);
    expect(roads(g, 0)).toBe(38);
    expect(roads(g, 1)).toBe(40);
    expect(linked(g, 1, [10, 12], [11, 12])).toBe(false);
  });
});
