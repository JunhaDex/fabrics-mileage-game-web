import { describe, expect, it } from 'vitest';
import data from '../../../data/config.json' with { type: 'json' };
import sample from '../../../data/maps/sample.json' with { type: 'json' };
import type { Config } from './config.ts';
import { activeArea, advance, command, createGame, createRandomGame, setWaiting, snapshot, view, weekIndex, type Game } from './game.ts';
import { housesNeeded, openTypes, riverBanks } from './growth.ts';
import { inRect, parseGrid, type Rect } from './grid.ts';
import { siteCells, type Site } from './layout.ts';

const config: Config = data;
const rules = config.rules;

function siteDistance(s: Site, x: number, y: number): number {
  return Math.max(Math.max(s.x - x, 0, x - (s.x + s.w - 1)), Math.max(s.y - y, 0, y - (s.y + s.h - 1)));
}

function siteIn(s: Site, r: Rect): boolean {
  return siteCells(s).every(([x, y]) => inRect(r, x, y));
}

type Born = { site: Site; week: number };

// 사람을 계속 비워 끝나지 않게 하고, 묶음은 첫 번째를 고르며 seconds초를 진행한다. 새로 생긴 터와 그때의 주를 모은다.
function run(g: Game, seconds: number): Born[] {
  const born: Born[] = [];
  let seen = g.players[0].board.sites.length;
  for (let k = 0; k < Math.round(seconds / rules.step); k++) {
    g.players[0].board.buildings.forEach((_, i) => setWaiting(g, 0, i, 0));
    const week = weekIndex(g);
    advance(g, rules.step);
    if (view(g, 0).choice) command(g, 0, { type: 'choose', index: 0 });
    const sites = g.players[0].board.sites;
    for (; seen < sites.length; seen++) born.push({ site: sites[seen], week });
  }
  return born;
}

describe('시작 배치', () => {
  it('첫 유형의 작은 건물 하나와 필요한 수의 집을 처음 열린 영역 안에 놓는다', () => {
    for (let seed = 0; seed < 20; seed++) {
      const g = createRandomGame(config, { seed });
      const b = g.players[0].board;
      const active = activeArea(g);
      expect(b.sites).toHaveLength(1);
      const [s] = b.sites;
      expect(s.kind).toBe('small');
      expect(s.types).toEqual([0]);
      expect(siteIn(s, active)).toBe(true);
      const need = housesNeeded(b, { config, active, week: 0, mode: 'single' }, 0);
      expect(need).toBeGreaterThanOrEqual(2);
      expect(b.houses).toHaveLength(need);
      for (const h of b.houses) {
        expect(h.type).toBe(0);
        expect(inRect(active, h.x, h.y)).toBe(true);
        const d = siteDistance(s, h.x, h.y);
        expect(d).toBeGreaterThanOrEqual(rules.houseRange[0]);
        expect(d).toBeLessThanOrEqual(rules.houseRange[1]);
      }
    }
  });

  it('필요한 집의 수는 수요 × tripTime ÷ carsPerHouse × spare를 올림한 값이다', () => {
    const g = createRandomGame(config, { seed: 2 });
    const demand = config.buildings.small.rate / rules.requestEvery;
    const expected = Math.max(2, Math.ceil((demand * rules.tripTime) / rules.carsPerHouse * rules.spare));
    expect(g.players[0].board.houses).toHaveLength(expected);
  });

  it('멀티의 모든 플레이어는 같은 배치로 시작한다', () => {
    const s = snapshot(createRandomGame(config, { seed: 9, players: 3, mode: 'multi' }));
    expect(s.players[1].houses).toEqual(s.players[0].houses);
    expect(s.players[2].sites).toEqual(s.players[0].sites);
  });

  it('시작 배치는 자원을 쓰지 않는다', () => {
    const s = snapshot(createRandomGame(config, { seed: 4 }));
    expect(s.players[0].inventory).toEqual({ roads: rules.startRoads, bridges: rules.startBridges, overpasses: 0, roundabouts: 0 });
  });
});

describe('도시의 성장', () => {
  it('유형은 typeWeeks의 주에 열린다', () => {
    expect(openTypes(config, 0)).toBe(rules.typeWeeks.filter(w => w <= 0).length);
    expect(openTypes(config, 99)).toBe(rules.typeWeeks.length);
    for (let w = 1; w < 10; w++) expect(openTypes(config, w)).toBeGreaterThanOrEqual(openTypes(config, w - 1));
  });

  it('고정 배치(create)는 저절로 자라지 않는다', () => {
    const g = createGame(config, { grid: sample.grid, houses: [{ x: 8, y: 6, type: 0 }], sites: [{ kind: 'small', x: 12, y: 6, type: 0 }], auto: false });
    for (let k = 0; k < Math.round(120 / rules.step); k++) {
      advance(g, rules.step);
      if (view(g, 0).choice) command(g, 0, { type: 'choose', index: 0 });
    }
    expect(g.players[0].board.houses).toHaveLength(1);
    expect(g.players[0].board.sites).toHaveLength(1);
  });

  it('처음 두 주에는 작은 건물만 첫 건물과 같은 강가에 생기고, 건물은 열린 유형과 열린 영역 안에만 생긴다', () => {
    let early = 0;
    for (let seed = 0; seed < 8; seed++) {
      const g = createRandomGame(config, { seed });
      const banks = riverBanks(g.grid);
      const first = g.players[0].board.sites[0];
      const bank = banks[first.y * g.grid.w + first.x];
      for (const { site, week } of run(g, rules.single.week * 4)) {
        for (const t of site.types) expect(t).toBeLessThan(openTypes(config, week));
        if (week < 2) {
          early++;
          expect(site.kind).toBe('small');
          for (const [x, y] of siteCells(site)) expect(banks[y * g.grid.w + x]).toBe(bank);
        }
      }
      // 집은 모두 열린 유형이다.
      for (const h of g.players[0].board.houses) expect(h.type).toBeLessThan(openTypes(config, weekIndex(g)));
    }
    expect(early).toBeGreaterThan(0);
  });

  it('건물이 가장 적은 유형을 고르고 모자란 유형의 집을 늘린다', () => {
    const g = createRandomGame(config, { seed: 3 });
    run(g, rules.single.week * 3);
    const b = g.players[0].board;
    const types = openTypes(config, weekIndex(g));
    const count = Array<number>(types).fill(0);
    for (const bd of b.buildings) count[bd.type]++;
    expect(Math.max(...count) - Math.min(...count)).toBeLessThanOrEqual(1);
    for (let t = 0; t < types; t++) if (count[t] > 0) expect(b.houses.some(h => h.type === t)).toBe(true);
  });

  it('철로가 있으면 다섯째 주부터 역을 하나 만든다', () => {
    let checked = 0;
    for (let seed = 0; seed < 40 && checked < 2; seed++) {
      const g = createRandomGame(config, { seed });
      const rows = snapshot(g).rows;
      const rail = rows.findIndex(r => /^[=#]+$/.test(r));
      if (rail < 0) continue;
      checked++;
      const born = run(g, rules.single.week * 7);
      const stations = born.filter(x => x.site.kind === 'station');
      expect(stations.length).toBeLessThanOrEqual(1);
      for (const { site, week } of stations) {
        expect(week).toBeGreaterThanOrEqual(4);
        // 본체가 철로에 붙고 주차장은 반대쪽 끝 줄이다.
        expect(site.parkingTop ? site.y + site.h : site.y - 1).toBe(rail);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('같은 시작 번호로 같은 시간을 진행하면 같은 도시가 된다', () => {
    const a = createRandomGame(config, { seed: 21 });
    const b = createRandomGame(config, { seed: 21 });
    run(a, rules.single.week * 3);
    run(b, rules.single.week * 3);
    expect(snapshot(a)).toEqual(snapshot(b));
    expect(a.players[0].board.sites.length).toBeGreaterThan(1);
  });

  it('강가는 물로 나뉜 땅 덩어리다', () => {
    const banks = riverBanks(parseGrid(['..~..', '..~..']));
    expect(banks).toEqual([0, 0, -1, 1, 1, 0, 0, -1, 1, 1]);
  });
});
