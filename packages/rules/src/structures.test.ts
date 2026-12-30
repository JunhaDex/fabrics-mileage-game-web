import { describe, expect, it } from 'vitest';
import data from '../../../data/config.json' with { type: 'json' };
import type { Config } from './config.ts';
import { advance, command, createGame, linked, snapshot, view, type CreateOptions, type Game } from './game.ts';
import type { Cell } from './grid.ts';

const config: Config = data;
const W = 27;
const H = 18;
const blank = () => Array<string>(H).fill('.'.repeat(W));
const withCell = (x: number, y: number, k: string) => blank().map((r, yy) => (yy === y ? r.slice(0, x) + k + r.slice(x + 1) : r));
const inv = (roads: number, overpasses = 0, roundabouts = 0) => ({ roads, bridges: 0, overpasses, roundabouts });

// 집(8,9)과 작은 건물(15,7). 건물의 입구는 (15,9)와 (16,9), 바깥 칸은 (14,9)와 (17,9)이다.
function make(o: Partial<CreateOptions> = {}): Game {
  return createGame(config, {
    grid: blank(),
    houses: [{ x: 8, y: 9, type: 0 }],
    sites: [{ kind: 'small', x: 15, y: 7, type: 0 }],
    inventory: inv(40, 1, 1),
    auto: false,
    ...o,
  });
}

const link = (g: Game, from: Cell, to: Cell) => command(g, 0, { type: 'link', from, to });
const ring = (g: Game, at: Cell) => command(g, 0, { type: 'roundabout', at });
const over = (g: Game, from: Cell, to: Cell) => command(g, 0, { type: 'overpass', from, to });
const erase = (g: Game, at: Cell) => command(g, 0, { type: 'erase', at });
const inventory = (g: Game) => view(g, 0).inventory;
// 집에서 입구 바깥 칸까지 y=9 줄로 잇는다.
const join = (g: Game) => {
  for (let x = 8; x < 15; x++) expect(link(g, [x, 9], [x + 1, 9]).ok).toBe(true);
};

describe('회전교차로', () => {
  it('3×3칸을 쓰고, 지우면 돌아온다', () => {
    const g = make();
    expect(ring(g, [15, 8])).toEqual({ ok: false, reason: 'occupied' });
    expect(ring(g, [11, 9]).ok).toBe(true);
    expect(inventory(g).roundabouts).toBe(0);
    expect(ring(g, [11, 9])).toEqual({ ok: false, reason: 'occupied' });
    expect(erase(g, [11, 9]).ok).toBe(true);
    expect(inventory(g).roundabouts).toBe(0);
    advance(g, 0.2);
    expect(inventory(g).roundabouts).toBe(1);
    expect(snapshot(g).players[0].roundabouts).toEqual([]);
    expect(ring(g, [11, 9]).ok).toBe(true);
  });

  it('덮인 도로는 돌려받고, 바깥에서 들어오던 도로는 고리에 남는다', () => {
    const g = make();
    join(g);
    expect(inventory(g).roads).toBe(34);
    expect(ring(g, [11, 9]).ok).toBe(true);
    // (10,9), (11,9), (12,9)가 덮였다.
    expect(inventory(g).roads).toBe(37);
    expect(linked(g, 0, [9, 9], [10, 9])).toBe(true);
    expect(linked(g, 0, [12, 9], [13, 9])).toBe(true);
    expect(linked(g, 0, [10, 9], [11, 9])).toBe(false);
    expect(linked(g, 0, [11, 9], [12, 9])).toBe(false);
    // 고리는 바깥 8칸을 한 바퀴 잇는다.
    expect(linked(g, 0, [10, 9], [10, 8])).toBe(true);
    expect(linked(g, 0, [10, 8], [11, 8])).toBe(true);
    expect(linked(g, 0, [12, 10], [11, 10])).toBe(true);
    const s = snapshot(g).players[0];
    expect(s.roundabouts).toEqual([[11, 9]]);
    expect(s.roads.some(([x, y]) => x >= 10 && x <= 12 && y >= 8 && y <= 10)).toBe(false);
  });

  it('지우면 고리와 그 칸에 닿은 연결이 사라지고 덮였던 도로는 돌아오지 않는다', () => {
    const g = make();
    join(g);
    ring(g, [11, 9]);
    erase(g, [10, 10]);
    advance(g, 0.05);
    expect(inventory(g)).toEqual(inv(37, 1, 1));
    expect(linked(g, 0, [9, 9], [10, 9])).toBe(false);
    expect(linked(g, 0, [10, 9], [10, 8])).toBe(false);
  });

  it('바깥 고리 칸으로만 새 도로를 잇고, 고리 안이나 가운데로는 잇지 않는다', () => {
    const g = make();
    ring(g, [11, 9]);
    expect(link(g, [11, 7], [11, 8]).ok).toBe(true);
    expect(inventory(g).roads).toBe(39);
    expect(link(g, [9, 11], [10, 10]).ok).toBe(true);
    expect(inventory(g).roads).toBe(38);
    expect(link(g, [10, 8], [11, 9])).toEqual({ ok: false, reason: 'occupied' });
    expect(link(g, [10, 10], [11, 9])).toEqual({ ok: false, reason: 'occupied' });
    expect(link(g, [10, 9], [11, 10])).toEqual({ ok: false, reason: 'occupied' });
  });

  it('빈 땅이나 도로 위에만, 열린 영역 안에만 놓는다', () => {
    expect(ring(make({ grid: withCell(12, 10, '^') }), [11, 9])).toEqual({ ok: false, reason: 'hill' });
    expect(ring(make({ grid: withCell(12, 10, '~') }), [11, 9])).toEqual({ ok: false, reason: 'terrain' });
    expect(ring(make({ grid: withCell(12, 10, '=') }), [11, 9])).toEqual({ ok: false, reason: 'terrain' });
    const g = make();
    expect(ring(g, [8, 10])).toEqual({ ok: false, reason: 'occupied' });
    expect(ring(g, [6, 5])).toEqual({ ok: false, reason: 'inactive' });
    expect(ring(g, [0, 0])).toEqual({ ok: false, reason: 'bounds' });
    expect(inventory(g).roundabouts).toBe(1);
  });

  it('남은 것이 없으면 거절하고 아무것도 바꾸지 않는다', () => {
    const g = make({ inventory: inv(40, 0, 0) });
    join(g);
    expect(ring(g, [11, 9])).toEqual({ ok: false, reason: 'no-roundabouts' });
    expect(inventory(g).roads).toBe(34);
    expect(linked(g, 0, [10, 9], [11, 9])).toBe(true);
  });
});

describe('고가도로', () => {
  it('하나를 쓰고 두 곳을 이으며, 두 끝 칸은 도로 자원을 쓰지 않는다', () => {
    const g = make();
    expect(over(g, [9, 9], [10, 9])).toEqual({ ok: false, reason: 'overpass-short' });
    expect(over(g, [9, 9], [14, 9]).ok).toBe(true);
    expect(inventory(g)).toEqual(inv(40, 0, 1));
    expect(link(g, [8, 9], [9, 9]).ok).toBe(true);
    expect(link(g, [14, 9], [15, 9]).ok).toBe(true);
    expect(inventory(g).roads).toBe(40);
    expect(snapshot(g).players[0].overpasses).toEqual([[[9, 9], [14, 9]]]);
    expect(over(g, [9, 5], [14, 5])).toEqual({ ok: false, reason: 'no-overpasses' });
  });

  it('세 칸 이상 떨어져야 한다', () => {
    expect(over(make(), [9, 9], [11, 9])).toEqual({ ok: false, reason: 'overpass-short' });
    expect(over(make(), [9, 9], [11, 11])).toEqual({ ok: false, reason: 'overpass-short' });
    expect(over(make(), [9, 9], [9, 9])).toEqual({ ok: false, reason: 'overpass-short' });
    expect(over(make(), [9, 9], [12, 9]).ok).toBe(true);
    expect(over(make(), [9, 6], [9, 9]).ok).toBe(true);
  });

  it('가로, 세로, 45도 대각선으로만 곧게 잇는다', () => {
    expect(over(make(), [9, 9], [13, 11])).toEqual({ ok: false, reason: 'overpass-direction' });
    expect(over(make(), [9, 9], [10, 13])).toEqual({ ok: false, reason: 'overpass-direction' });
    expect(over(make(), [9, 12], [12, 9]).ok).toBe(true);
    expect(over(make(), [12, 12], [9, 9]).ok).toBe(true);
  });

  it('산 위로는 지나갈 수 없고, 끝은 땅이어야 한다', () => {
    expect(over(make({ grid: withCell(11, 9, '^') }), [9, 9], [13, 9])).toEqual({ ok: false, reason: 'hill' });
    expect(over(make({ grid: withCell(11, 11, '^') }), [9, 9], [13, 13])).toEqual({ ok: false, reason: 'hill' });
    expect(over(make({ grid: withCell(13, 9, '^') }), [9, 9], [13, 9])).toEqual({ ok: false, reason: 'hill' });
    expect(over(make({ grid: withCell(13, 9, '~') }), [9, 9], [13, 9])).toEqual({ ok: false, reason: 'terrain' });
    expect(over(make({ grid: withCell(13, 9, '=') }), [9, 9], [13, 9])).toEqual({ ok: false, reason: 'terrain' });
    // 물과 철로 위로는 지나간다.
    expect(over(make({ grid: withCell(11, 9, '~') }), [9, 9], [13, 9]).ok).toBe(true);
    expect(over(make({ grid: withCell(11, 9, '#') }), [9, 9], [13, 9]).ok).toBe(true);
  });

  it('끝 칸은 비었거나 도로여야 하고, 열린 영역 안이어야 한다', () => {
    const g = make();
    expect(over(g, [8, 9], [12, 9])).toEqual({ ok: false, reason: 'occupied' });
    expect(over(g, [15, 9], [11, 9])).toEqual({ ok: false, reason: 'occupied' });
    expect(over(g, [5, 9], [10, 9])).toEqual({ ok: false, reason: 'inactive' });
    expect(over(g, [-1, 9], [10, 9])).toEqual({ ok: false, reason: 'bounds' });
    ring(g, [11, 12]);
    expect(over(g, [10, 11], [10, 7])).toEqual({ ok: false, reason: 'occupied' });
    expect(inventory(g).overpasses).toBe(1);
  });

  it('지상의 도로와 만나지 않는다', () => {
    const g = make();
    // 고가도로 밑을 지나는 세로 도로.
    link(g, [11, 8], [11, 9]);
    link(g, [11, 9], [11, 10]);
    expect(over(g, [9, 9], [13, 9]).ok).toBe(true);
    expect(linked(g, 0, [9, 9], [11, 9])).toBe(false);
    expect(linked(g, 0, [11, 9], [13, 9])).toBe(false);
    expect(linked(g, 0, [9, 9], [13, 9])).toBe(true);
    expect(snapshot(g).players[0].links).toHaveLength(2);
  });

  it('끝 칸에 있던 도로는 돌려받고 그 도로의 연결은 남는다', () => {
    const g = make();
    link(g, [8, 9], [9, 9]);
    expect(inventory(g).roads).toBe(39);
    expect(over(g, [9, 9], [14, 9]).ok).toBe(true);
    expect(inventory(g).roads).toBe(40);
    expect(linked(g, 0, [8, 9], [9, 9])).toBe(true);
  });

  it('한쪽 끝을 지우면 전체가 사라지고 돌아온다', () => {
    const g = make();
    over(g, [9, 9], [14, 9]);
    link(g, [8, 9], [9, 9]);
    link(g, [14, 9], [15, 9]);
    expect(erase(g, [14, 9]).ok).toBe(true);
    expect(link(g, [9, 9], [9, 10])).toEqual({ ok: false, reason: 'erasing' });
    advance(g, 0.05);
    expect(inventory(g)).toEqual(inv(40, 1, 1));
    expect(linked(g, 0, [9, 9], [14, 9])).toBe(false);
    expect(linked(g, 0, [8, 9], [9, 9])).toBe(false);
    expect(snapshot(g).players[0].overpasses).toEqual([]);
    // 사라진 끝 칸은 보통 도로 칸으로 다시 쓸 수 있다.
    expect(link(g, [8, 9], [9, 9]).ok).toBe(true);
    expect(inventory(g).roads).toBe(39);
  });
});
