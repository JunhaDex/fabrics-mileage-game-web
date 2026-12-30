import { describe, expect, it } from 'vitest';
import data from '../../../data/config.json' with { type: 'json' };
import type { Config } from './config.ts';
import { advance, command, createGame, finished, paused, setWaiting, snapshot, view, type CreateOptions, type Game } from './game.ts';
import type { Cell } from './grid.ts';

const config: Config = data;
const r = config.rules;
const W = 27;
const H = 18;
const blank = () => Array<string>(H).fill('.'.repeat(W));
const limit = config.buildings.small.limit;

// 집(8,9)과 작은 건물(15,7). 건물의 입구 바깥 칸 (14,9)는 집과 같은 줄이다.
function make(o: Partial<CreateOptions> = {}): Game {
  return createGame(config, {
    grid: blank(),
    houses: [{ x: 8, y: 9, type: 0 }],
    sites: [{ kind: 'small', x: 15, y: 7, type: 0 }],
    inventory: { roads: 40, bridges: 0, overpasses: 0, roundabouts: 0 },
    auto: false,
    ...o,
  });
}

const link = (g: Game, p: number, from: Cell, to: Cell) => command(g, p, { type: 'link', from, to });
const join = (g: Game) => {
  for (let x = 8; x < 15; x++) expect(link(g, 0, [x, 9], [x + 1, 9]).ok).toBe(true);
};
// 1초씩 진행하며 고를 묶음이 있으면 바로 첫 번째를 고른다.
const pass = (g: Game, seconds: number) => {
  for (let t = 0; t < seconds; t++) {
    advance(g, 1);
    for (let p = 0; p < g.players.length; p++) {
      const v = view(g, p);
      if (v.choice && !v.over) command(g, p, { type: 'choose', index: 0 });
    }
  }
};

describe('경고와 종료', () => {
  it('한도를 넘은 채 유예가 지나야 끝난다', () => {
    const g = make();
    setWaiting(g, 0, 0, limit);
    pass(g, r.graceTime + 2);
    expect(view(g, 0).over).toBe(false);
    expect(view(g, 0).buildings[0].warning).toBe(0);
    setWaiting(g, 0, 0, limit + 1);
    pass(g, r.graceTime - 1);
    expect(view(g, 0).over).toBe(false);
    expect(view(g, 0).buildings[0].warning).toBeCloseTo(r.graceTime - 1, 6);
    pass(g, 2);
    expect(view(g, 0).over).toBe(true);
    expect(finished(g)).toBe(true);
  });

  it('한도 안으로 돌아오면 유예가 풀린다', () => {
    const g = make();
    setWaiting(g, 0, 0, limit + 1);
    pass(g, r.graceTime - 2);
    setWaiting(g, 0, 0, 0);
    pass(g, 1);
    // 1초에 recover씩 준다.
    expect(view(g, 0).buildings[0].warning).toBeCloseTo(r.graceTime - 2 - r.recover, 6);
    pass(g, r.graceTime);
    expect(view(g, 0).buildings[0].warning).toBe(0);
    setWaiting(g, 0, 0, limit + 1);
    pass(g, r.graceTime - 2);
    expect(view(g, 0).over).toBe(false);
  });

  it('자동차가 도착하면 경고가 arrivalRelief만큼 준다', () => {
    const g = make();
    setWaiting(g, 0, 0, 20);
    join(g);
    let before = view(g, 0).buildings[0];
    let arrivals = 0;
    for (let k = 0; k < 20 / r.step; k++) {
      advance(g, r.step);
      const now = view(g, 0).buildings[0];
      if (now.parked > before.parked) {
        arrivals++;
        expect(now.warning).toBeCloseTo(before.warning + r.step - r.arrivalRelief, 6);
      }
      before = now;
    }
    expect(arrivals).toBeGreaterThan(0);
  });

  it('끝난 판은 더 진행하지 않는다', () => {
    const g = make();
    setWaiting(g, 0, 0, limit + 1);
    pass(g, r.graceTime + 1);
    const t = view(g, 0).time;
    advance(g, 5);
    expect(view(g, 0).time).toBe(t);
  });
});

describe('수요', () => {
  it('건물마다 평균 requestEvery ÷ rate 간격에 ±30%로 흔들리며 사람이 는다', () => {
    const seconds = r.single.week - 1;
    const counts = [1, 2, 3, 4, 5].map(seed => {
      const g = make({ auto: true, seed });
      advance(g, seconds);
      return view(g, 0).buildings[0].waiting;
    });
    const mean = r.requestEvery / config.buildings.small.rate;
    for (const n of counts) {
      expect(n).toBeGreaterThanOrEqual(Math.floor(seconds / (mean * (1 + 0.3))));
      expect(n).toBeLessThanOrEqual(Math.ceil(seconds / (mean * (1 - 0.3))));
    }
  });

  it('같은 시작 번호는 같은 수요를 낸다', () => {
    const go = () => {
      const g = make({ auto: true, seed: 7 });
      pass(g, 2 * r.single.week + 5);
      return JSON.stringify(snapshot(g));
    };
    expect(go()).toBe(go());
  });

  it('자동 생성을 끄면 사람이 저절로 늘지 않는다', () => {
    const g = make();
    advance(g, r.single.week - 1);
    expect(view(g, 0).buildings[0].waiting).toBe(0);
  });

  it('복합 단지의 두 건물은 따로 센다', () => {
    const g = make({ sites: [{ kind: 'double', x: 15, y: 7, type: [0, 1] }] });
    setWaiting(g, 0, 0, config.buildings.double.limit + 1);
    advance(g, 5);
    const [a, b] = view(g, 0).buildings;
    expect(a.warning).toBeCloseTo(5, 6);
    expect(b.warning).toBe(0);
  });

  it('역은 열차가 지날 때 2~3명이 한꺼번에 는다', () => {
    // y=5 줄 전체가 철로다. 역(12,6)은 본체가 위 줄이고 철로가 그 위에 붙는다.
    const grid = blank().map((row, y) => (y === 5 ? '='.repeat(W) : row));
    const g = make({ grid, houses: [], sites: [{ kind: 'station', x: 12, y: 6, type: 0 }], auto: true });
    pass(g, r.trainEvery - 1);
    expect(view(g, 0).buildings[0].waiting).toBe(0);
    pass(g, 10);
    const n = view(g, 0).buildings[0].waiting;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(3);
  });
});

describe('주와 자원 선택', () => {
  it('첫 주에는 고르지 않는다', () => {
    const g = make();
    advance(g, r.single.week - 1);
    expect(view(g, 0).choice).toBeNull();
    expect(command(g, 0, { type: 'choose', index: 0 }).ok).toBe(false);
  });

  it('싱글은 고르는 동안 멈추고, 고르면 자원을 받는다', () => {
    const g = make();
    advance(g, r.single.week + 1);
    const v = view(g, 0);
    expect(v.time).toBe(r.single.week);
    expect(v.week).toBe(2);
    expect(v.choice).toHaveLength(2);
    expect(v.choice![0]).not.toBe(v.choice![1]);
    expect(paused(g)).toBe(true);
    expect(snapshot(g).paused).toBe(true);
    advance(g, 5);
    expect(view(g, 0).time).toBe(v.time);
    expect(command(g, 0, { type: 'choose', index: 2 }).ok).toBe(false);
    expect(command(g, 0, { type: 'choose', index: 0 }).ok).toBe(true);
    const w = view(g, 0);
    const bundle = config.bundles[v.choice![0]];
    expect(w.choice).toBeNull();
    expect(w.inventory.roads).toBe(v.inventory.roads + (bundle.roads ?? 0));
    expect(w.inventory.bridges).toBe(v.inventory.bridges + (bundle.bridges ?? 0));
    expect(command(g, 0, { type: 'choose', index: 0 }).ok).toBe(false);
    advance(g, 1);
    expect(view(g, 0).time).toBeGreaterThan(v.time);
  });

  it('멀티는 고르는 동안에도 멈추지 않는다', () => {
    const g = make({ players: 2, mode: 'multi' });
    advance(g, r.multi.week + 1);
    const v = view(g, 0);
    expect(v.choice).toHaveLength(2);
    expect(view(g, 1).choice).toEqual(v.choice);
    expect(paused(g)).toBe(false);
    advance(g, 5);
    expect(view(g, 0).time).toBeGreaterThan(v.time + 4);
  });

  it('멀티에서 다음 주까지 고르지 않으면 roads를, 없으면 첫 번째를 준다', () => {
    const g = make({ players: 2, mode: 'multi' });
    advance(g, r.multi.week + 1);
    const offered = view(g, 0).choice!;
    expect(command(g, 1, { type: 'choose', index: 1 }).ok).toBe(true);
    const roads1 = view(g, 1).inventory.roads;
    advance(g, r.multi.week);
    const given = config.bundles[offered.includes('roads') ? 'roads' : offered[0]];
    expect(view(g, 0).inventory.roads).toBe(40 + (given.roads ?? 0));
    expect(view(g, 0).choice).toHaveLength(2);
    // 이미 고른 플레이어는 더 받지 않는다.
    expect(view(g, 1).inventory.roads).toBe(roads1);
  });
});

describe('멀티의 탈락', () => {
  it('멀티는 한 명이 남으면 끝나고, 서로의 상태는 섞이지 않는다', () => {
    const g = make({ players: 2, mode: 'multi' });
    expect(link(g, 0, [10, 12], [11, 12]).ok).toBe(true);
    expect(view(g, 0).inventory.roads).toBe(38);
    expect(view(g, 1).inventory.roads).toBe(40);
    setWaiting(g, 0, 0, 20);
    advance(g, r.graceTime + 1);
    expect(view(g, 0).over).toBe(true);
    expect(view(g, 1).over).toBe(false);
    expect(view(g, 1).buildings[0].warning).toBe(0);
    expect(finished(g)).toBe(true);
    expect(command(g, 0, { type: 'erase', at: [10, 12] }).ok).toBe(false);
  });

  it('셋 중 한 명이 탈락해도 판은 이어진다', () => {
    const g = make({ players: 3, mode: 'multi' });
    setWaiting(g, 0, 0, 20);
    advance(g, r.graceTime + 1);
    expect(view(g, 0).over).toBe(true);
    expect(finished(g)).toBe(false);
    const t = view(g, 1).time;
    advance(g, 2);
    expect(view(g, 1).time).toBeGreaterThan(t);
  });
});
