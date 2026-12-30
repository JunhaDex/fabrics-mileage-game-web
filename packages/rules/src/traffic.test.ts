import { describe, expect, it } from 'vitest';
import data from '../../../data/config.json' with { type: 'json' };
import type { Config } from './config.ts';
import { advance, command, createGame, setWaiting, snapshot, view, type CreateOptions, type Game } from './game.ts';
import { index } from './board.ts';
import type { Cell } from './grid.ts';

const config: Config = data;
const r = config.rules;
const W = 27;
const H = 18;
const blank = () => Array<string>(H).fill('.'.repeat(W));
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
const join = (g: Game) => {
  for (let x = 8; x < 15; x++) expect(link(g, [x, 9], [x + 1, 9]).ok).toBe(true);
};
// 싱글은 주마다 고를 때까지 멈추므로 첫 번째 묶음을 바로 고르며 진행한다.
const pass = (g: Game, seconds: number) => {
  for (let k = 0; k < Math.round(seconds / r.step); k++) {
    advance(g, r.step);
    if (view(g, 0).choice) command(g, 0, { type: 'choose', index: 0 });
  }
};
const score = (g: Game) => view(g, 0).score;
const carsOut = (g: Game) => view(g, 0).carsOut;
const cars = (g: Game) => snapshot(g).players[0].cars;

describe('자동차', () => {
  it('이어지면 자동차가 다녀오고 기다리는 사람이 준다', () => {
    const g = make();
    setWaiting(g, 0, 0, 3);
    join(g);
    advance(g, 40);
    expect(score(g)).toBe(3);
    expect(view(g, 0).buildings[0].waiting).toBe(0);
    advance(g, 30);
    expect(carsOut(g)).toBe(0);
  });

  it('이어지지 않으면 나가지 않는다', () => {
    const g = make();
    setWaiting(g, 0, 0, 3);
    advance(g, 10);
    expect(carsOut(g)).toBe(0);
    expect(score(g)).toBe(0);
  });

  it('유형이 다른 집은 사람을 태우지 않는다', () => {
    const g = make({ houses: [{ x: 8, y: 9, type: 1 }] });
    setWaiting(g, 0, 0, 3);
    join(g);
    advance(g, 25);
    expect(score(g)).toBe(0);
    expect(carsOut(g)).toBe(0);
  });

  it('집마다 자동차는 2대, 주차도 2대까지다', () => {
    const g = make({
      houses: [
        { x: 8, y: 9, type: 0 },
        { x: 11, y: 11, type: 0 },
        { x: 12, y: 7, type: 0 },
      ],
    });
    setWaiting(g, 0, 0, 12);
    join(g);
    link(g, [11, 11], [11, 10]);
    link(g, [11, 10], [11, 9]);
    link(g, [12, 7], [12, 8]);
    link(g, [12, 8], [12, 9]);
    let peak = 0;
    for (let k = 0; k < 300; k++) {
      advance(g, 0.1);
      const v = view(g, 0);
      expect(v.carsOut).toBeLessThanOrEqual(3 * r.carsPerHouse);
      expect(v.buildings[0].parked).toBeLessThanOrEqual(config.buildings.small.slots);
      peak = Math.max(peak, v.carsOut);
    }
    expect(peak).toBeGreaterThan(r.carsPerHouse);
    expect(score(g)).toBeGreaterThan(0);
  });

  it('집 하나는 기다리는 사람이 많아도 2대만 보낸다', () => {
    const g = make();
    setWaiting(g, 0, 0, 6);
    join(g);
    let peak = 0;
    for (let k = 0; k < 200; k++) {
      advance(g, 0.1);
      peak = Math.max(peak, carsOut(g));
    }
    expect(peak).toBe(r.carsPerHouse);
  });

  it('회전교차로를 지나 도착하고 돌아온다', () => {
    const g = make();
    join(g);
    expect(command(g, 0, { type: 'roundabout', at: [11, 9] }).ok).toBe(true);
    setWaiting(g, 0, 0, 2);
    advance(g, 60);
    expect(score(g)).toBe(2);
    expect(carsOut(g)).toBe(0);
  });

  it('고가도로는 하나를 쓰고 두 곳을 잇는다', () => {
    const g = make();
    expect(command(g, 0, { type: 'overpass', from: [9, 9], to: [10, 9] }).ok).toBe(false);
    expect(command(g, 0, { type: 'overpass', from: [9, 9], to: [14, 9] }).ok).toBe(true);
    expect(view(g, 0).inventory.overpasses).toBe(0);
    expect(link(g, [8, 9], [9, 9]).ok).toBe(true);
    expect(link(g, [14, 9], [15, 9]).ok).toBe(true);
    setWaiting(g, 0, 0, 1);
    advance(g, 15);
    expect(score(g)).toBe(1);
  });

  it('교차로의 잠금은 yieldRelease초를 기다린 뒤 풀고 지나간다', () => {
    const g = make();
    join(g);
    // (11,9)에 갈래 길을 더해 교차로로 만들고, 없는 차가 잠근 것으로 둔다.
    link(g, [11, 9], [11, 10]);
    g.players[0].traffic.locks.set(index(g.grid, 11, 9), -1);
    setWaiting(g, 0, 0, 1);
    advance(g, 3);
    // 교차로 반 칸 앞에서 기다린다.
    const [c] = cars(g);
    expect(c.x).toBeLessThanOrEqual(10.5 + 1e-6);
    expect(c.x).toBeGreaterThan(10);
    advance(g, r.yieldRelease);
    expect(cars(g)[0].x).toBeGreaterThan(11);
    advance(g, 20);
    expect(score(g)).toBe(1);
  });

  it('돌아올 길이 끊기면 strandedTime 뒤에 집으로 되돌린다', () => {
    const g = make();
    setWaiting(g, 0, 0, 1);
    join(g);
    advance(g, 1);
    expect(carsOut(g)).toBe(1);
    // 집의 진입로를 다른 칸으로 옮기면 돌아올 길이 끊긴다.
    expect(link(g, [8, 9], [8, 10]).ok).toBe(true);
    advance(g, 6);
    expect(score(g)).toBe(1);
    expect(carsOut(g)).toBe(1);
    advance(g, 4);
    expect(carsOut(g)).toBe(0);
    expect(score(g)).toBe(1);
  });
});

describe('열차와 건널목', () => {
  // x=11 열 전체가 철로다. y=9 도로가 (11,9)에서 철로를 건넌다.
  const railGrid = () => blank().map(row => row.slice(0, 11) + '=' + row.slice(12));

  it('trainEvery초마다 열차가 지나고, 열차가 건널목을 지날 때 그 칸에 차가 없다', () => {
    const g = make({ grid: railGrid() });
    setWaiting(g, 0, 0, 40);
    join(g);
    let trains = 0;
    let closedSeen = false;
    let running = false;
    for (let k = 0; k < (2 * r.trainEvery + 20) / r.step; k++) {
      // 한도를 넘기면 경고가 차서 끝나므로 기다리는 사람을 한도로 채워 둔다.
      setWaiting(g, 0, 0, config.buildings.small.limit);
      pass(g, r.step);
      const s = snapshot(g).players[0];
      if (s.trains.length && !running) trains++;
      running = s.trains.length > 0;
      if (s.closed.some(([x, y]) => x === 11 && y === 9)) closedSeen = true;
      for (const t of s.trains) {
        const head = t.head[1];
        if (head > 8.5 && head - t.length < 9.5) {
          expect(s.cars.some(c => Math.abs(c.x - 11) < 0.5 && Math.abs(c.y - 9) < 0.5)).toBe(false);
        }
      }
    }
    expect(trains).toBe(2);
    expect(closedSeen).toBe(true);
    expect(score(g)).toBeGreaterThan(0);
  });

  it('첫 열차는 trainEvery초에 들어온다', () => {
    const g = make({ grid: railGrid() });
    pass(g, r.trainEvery - 1);
    expect(snapshot(g).players[0].trains).toEqual([]);
    pass(g, 1.5);
    const [t] = snapshot(g).players[0].trains;
    expect(t.dir).toEqual([0, 1]);
    expect(t.length).toBe(r.trainLength);
  });
});
