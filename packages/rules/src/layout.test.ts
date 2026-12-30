import { describe, expect, it } from 'vitest';
import data from '../../../data/config.json' with { type: 'json' };
import { addHouse, addSite, canPlaceHouse, canPlaceSite, newBoard } from './board.ts';
import type { Config } from './config.ts';
import { activeRect, parseGrid } from './grid.ts';
import { siteEntrances, type Site } from './layout.ts';

const config: Config = data;
const grid = parseGrid(Array<string>(18).fill('.'.repeat(27)));
const active = activeRect(grid, config.rules, 0);
const small = (x: number, y: number): Site => {
  const { w, h } = config.buildings.small;
  return { kind: 'small', x, y, w, h, types: [0], parkingTop: false, entrances: siteEntrances(x, y, w, h, false) };
};
const fresh = () => newBoard(grid, { roads: 0, bridges: 0, overpasses: 0, roundabouts: 0 });

describe('입구', () => {
  it('주차장 줄의 양 끝이 입구이고 바깥 칸은 바로 옆이다', () => {
    expect(siteEntrances(15, 7, 2, 3, false)).toEqual([
      { in: [15, 9], out: [14, 9] },
      { in: [16, 9], out: [17, 9] },
    ]);
  });

  it('철로가 아래에 있는 역은 주차장이 위쪽 끝 줄이다', () => {
    const { w, h } = config.buildings.station;
    expect(siteEntrances(10, 5, w, h, true)).toEqual([
      { in: [10, 5], out: [9, 5] },
      { in: [10 + w - 1, 5], out: [10 + w, 5] },
    ]);
  });

  it('복합 단지는 유형마다 건물이 하나씩이고 터를 함께 쓴다', () => {
    const b = fresh();
    const { w, h } = config.buildings.double;
    addSite(b, { kind: 'double', x: 8, y: 6, w, h, types: [0, 1], parkingTop: false, entrances: siteEntrances(8, 6, w, h, false) });
    expect(b.buildings).toEqual([
      { site: 0, type: 0, waiting: 0, warning: 0 },
      { site: 0, type: 1, waiting: 0, warning: 0 },
    ]);
  });
});

describe('자리', () => {
  it('건물끼리는 최소 한 칸을 띄운다', () => {
    const b = fresh();
    addSite(b, small(10, 6));
    expect(canPlaceSite(b, active, small(12, 6))).toBe(false);
    expect(canPlaceSite(b, active, small(13, 6))).toBe(true);
  });

  it('집은 터와 붙어서 생기지 않는다', () => {
    const b = fresh();
    addSite(b, small(10, 6));
    expect(canPlaceHouse(b, active, 12, 7, config.rules.maxCrowd)).toBe(false);
    expect(canPlaceHouse(b, active, 13, 7, config.rules.maxCrowd)).toBe(true);
    addHouse(b, { x: 13, y: 9, type: 0 });
    expect(canPlaceSite(b, active, small(14, 6))).toBe(false);
  });

  it('주변 8칸에 집이 maxCrowd채보다 많으면 생기지 않는다', () => {
    const b = fresh();
    const n = config.rules.maxCrowd;
    for (let k = 0; k < n; k++) addHouse(b, { x: 9 + k, y: 9, type: 0 });
    expect(canPlaceHouse(b, active, 9, 10, n)).toBe(true);
    addHouse(b, { x: 9 + n, y: 10, type: 0 });
    expect(canPlaceHouse(b, active, 9 + n - 1, 11, n)).toBe(true);
    addHouse(b, { x: 8, y: 10, type: 0 });
    expect(canPlaceHouse(b, active, 9, 10, n)).toBe(false);
  });

  it('열리지 않은 곳이나 땅이 아닌 곳에는 생기지 않는다', () => {
    const b = newBoard(parseGrid(Array<string>(18).fill('.'.repeat(10) + '^~=' + '.'.repeat(14))), { roads: 0, bridges: 0, overpasses: 0, roundabouts: 0 });
    expect(canPlaceHouse(b, active, 2, 2, 2)).toBe(false);
    for (const x of [10, 11, 12]) expect(canPlaceHouse(b, active, x, 8, 2)).toBe(false);
    expect(canPlaceHouse(b, active, 13, 8, 2)).toBe(true);
  });
});
