import { describe, expect, it } from 'vitest';
import { siteEntrances, type Cell, type Site } from '@mileage/rules';
import { boardMap, chooseEntrance, extendStroke, finishStroke, line, route, startStroke, strokeCommands, type BoardMap, type Stroke } from './stroke';

function site(x: number, y: number, w: number, h: number): Site {
  return { kind: 'small', x, y, w, h, types: [0], parkingTop: false, entrances: siteEntrances(x, y, w, h, false) } as Site;
}

// 12×8 판. 가운데에 3×2 건물 하나(입구 (4,3)→(3,3), (6,3)→(7,3)), 오른쪽 아래에 건물 하나, 집 하나.
const A = site(4, 2, 3, 2);
const B = site(9, 5, 2, 2);
function map(extra: Partial<{ houses: { x: number; y: number }[]; sites: Site[]; roundabouts: Cell[] }> = {}): BoardMap {
  return boardMap({ size: { w: 12, h: 8 }, houses: extra.houses ?? [{ x: 1, y: 6 }], sites: extra.sites ?? [A, B], roundabouts: extra.roundabouts ?? [] });
}

function drag(m: BoardMap, cells: Cell[]): Stroke {
  let s = startStroke(m, cells[0]);
  for (const c of cells.slice(1)) s = extendStroke(m, s, c);
  return finishStroke(m, s);
}

const adjacent = (a: Cell, b: Cell) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) === 1;
const inSite = (s: Site, [x, y]: Cell) => x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h;

describe('끌기를 명령으로', () => {
  it('지나간 칸을 차례로 잇는 link 명령이 된다', () => {
    const s = drag(map(), [
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
    ]);
    expect(strokeCommands(s)).toEqual([
      { type: 'link', from: [0, 0], to: [1, 0] },
      { type: 'link', from: [1, 0], to: [2, 0] },
      { type: 'link', from: [2, 0], to: [2, 1] },
    ]);
  });

  it('포인터가 칸을 건너뛰어도 사이 칸을 채운다', () => {
    const s = drag(map(), [
      [0, 0],
      [3, 0],
    ]);
    expect(s.links).toEqual([
      [[0, 0], [1, 0]],
      [[1, 0], [2, 0]],
      [[2, 0], [3, 0]],
    ]);
  });

  it('되돌아가도 같은 연결은 한 번만 낸다', () => {
    const s = drag(map(), [
      [0, 0],
      [1, 0],
      [0, 0],
      [1, 0],
    ]);
    expect(s.links).toEqual([[[0, 0], [1, 0]]]);
  });

  it('곧은 줄은 이웃 칸으로만 이어진다', () => {
    const l = line([0, 0], [5, 2]);
    expect(l[0]).toEqual([0, 0]);
    expect(l[l.length - 1]).toEqual([5, 2]);
    for (let i = 1; i < l.length; i++) expect(adjacent(l[i - 1], l[i])).toBe(true);
    expect(l.length).toBe(6);
  });

  it('집에 닿아도 계속 끌면 진입로가 돌지 않는다', () => {
    const s = drag(map(), [
      [1, 4],
      [1, 5],
      [1, 6],
      [2, 6],
    ]);
    const toHouse = s.links.filter(([a, b]) => (a[0] === 1 && a[1] === 6) || (b[0] === 1 && b[1] === 6));
    expect(toHouse).toEqual([[[1, 5], [1, 6]]]);
    expect(s.links).toContainEqual([[1, 5], [2, 6]]);
  });
});

describe('건물을 돌아가는 경로', () => {
  it('곧은 줄이 건물에 막히면 건물 칸을 피해 돌아간다', () => {
    const p = route(map(), [2, 2], [8, 2]);
    expect(p).not.toBeNull();
    const path = p as Cell[];
    expect(path[0]).toEqual([2, 2]);
    expect(path[path.length - 1]).toEqual([8, 2]);
    for (let i = 1; i < path.length; i++) expect(adjacent(path[i - 1], path[i])).toBe(true);
    expect(path.some((c) => inSite(A, c))).toBe(false);
    // 위로 한 칸 돌아가는 길이 가장 짧다: 2,2 → 3,1 → 4,1 → 5,1 → 6,1 → 7,1 → 8,2
    expect(path.length).toBe(7);
  });

  it('집과 회전교차로 가운데 칸도 피한다', () => {
    const m = map({ houses: [{ x: 1, y: 1 }], sites: [], roundabouts: [[3, 1]] });
    const path = route(m, [0, 1], [5, 1]) as Cell[];
    expect(path.some(([x, y]) => (x === 1 && y === 1) || (x === 3 && y === 1))).toBe(false);
  });

  it('갈 길이 없으면 null이고 끌기는 연결을 더하지 않는다', () => {
    // 왼쪽 위 칸을 건물로 둘러싼다.
    const wall = [site(1, 0, 1, 2), site(0, 1, 1, 1)];
    const m = map({ sites: wall, houses: [] });
    expect(route(m, [0, 0], [5, 5])).toBeNull();
    const s = drag(m, [
      [0, 0],
      [5, 5],
    ]);
    expect(s.links).toEqual([]);
  });

  it('끌기도 건물을 돌아서 잇는다', () => {
    const s = drag(map(), [
      [2, 2],
      [8, 2],
    ]);
    expect(s.links.length).toBe(6);
    expect(s.links.flat().some((c) => inSite(A, c))).toBe(false);
  });
});

describe('건물에서 시작할 때의 입구', () => {
  it('끄는 쪽에 가까운 입구에서 나온다', () => {
    const right = drag(map(), [
      [5, 2],
      [6, 2],
      [8, 3],
    ]);
    expect(right.links[0]).toEqual([
      [6, 3],
      [7, 3],
    ]);
    expect(right.links[1]).toEqual([
      [7, 3],
      [8, 3],
    ]);

    const left = drag(map(), [
      [5, 2],
      [1, 3],
    ]);
    expect(left.links[0]).toEqual([
      [4, 3],
      [3, 3],
    ]);
  });

  it('건물 안에서만 움직이면 아무것도 잇지 않는다', () => {
    const s = drag(map(), [
      [4, 2],
      [5, 2],
      [6, 3],
    ]);
    expect(s.links).toEqual([]);
  });

  it('두 입구가 같은 거리면 누른 곳에 가까운 입구를 고른다', () => {
    expect(chooseEntrance(A, [5, 0], [4, 2])).toBe(0);
    expect(chooseEntrance(A, [5, 0], [6, 2])).toBe(1);
  });

  it('입구의 바깥 칸으로 바로 나가면 그 입구만 잇는다', () => {
    const s = drag(map(), [
      [6, 3],
      [7, 3],
    ]);
    expect(s.links).toEqual([
      [
        [6, 3],
        [7, 3],
      ],
    ]);
  });

  it('다른 건물의 입구 칸에 닿으면 바깥 칸을 거쳐 입구로 잇는다', () => {
    // B의 입구는 (9,6)→(8,6), (10,6)→(11,6)
    const s = drag(map(), [
      [7, 6],
      [9, 6],
    ]);
    expect(s.links).toEqual([
      [
        [7, 6],
        [8, 6],
      ],
      [
        [8, 6],
        [9, 6],
      ],
    ]);
  });

  it('다른 건물 위에서 손을 떼면 가까운 입구로 잇는다', () => {
    const s = drag(map(), [
      [7, 5],
      [9, 5],
    ]);
    const last = s.links[s.links.length - 1];
    expect(last).toEqual([
      [8, 6],
      [9, 6],
    ]);
    expect(s.links.flat().some((c) => inSite(B, c) && !(c[0] === 9 && c[1] === 6))).toBe(false);
  });

  it('건물에서 건물로 끌면 양쪽 입구를 잇는다', () => {
    const s = drag(map(), [
      [6, 2],
      [10, 5],
    ]);
    expect(s.links[0]).toEqual([
      [6, 3],
      [7, 3],
    ]);
    const last = s.links[s.links.length - 1];
    expect(last).toEqual([
      [8, 6],
      [9, 6],
    ]);
  });
});
