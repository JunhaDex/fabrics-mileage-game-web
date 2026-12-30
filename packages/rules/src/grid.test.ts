import { describe, expect, it } from 'vitest';
import data from '../../../data/config.json' with { type: 'json' };
import sample from '../../../data/maps/sample.json' with { type: 'json' };
import type { Config } from './config.ts';
import { advance, command, createGame, createRandomGame, snapshot, view } from './game.ts';
import { activeRect, generateMap, gridRows, parseGrid } from './grid.ts';

const config: Config = data;
const rules = config.rules;
const [W, H] = rules.levels[rules.levels.length - 1];

describe('지도', () => {
  it('지도 줄을 읽고 다시 같은 줄로 쓴다', () => {
    expect(gridRows(parseGrid(sample.grid))).toEqual(sample.grid);
    expect(() => parseGrid(['..', '.'])).toThrow();
    expect(() => parseGrid(['.x'])).toThrow();
  });

  it('활성 영역은 가운데에서 시작해 levelWeeks의 주마다 넓어진다', () => {
    const g = parseGrid(sample.grid);
    expect(activeRect(g, rules, 0)).toEqual({ x: 6, y: 4, w: 15, h: 10 });
    expect(activeRect(g, rules, 1)).toEqual({ x: 6, y: 4, w: 15, h: 10 });
    expect(activeRect(g, rules, 2)).toEqual({ x: 4, y: 3, w: 18, h: 12 });
    expect(activeRect(g, rules, 99)).toEqual({ x: 0, y: 0, w: W, h: H });
  });

  it('세로로 긴 지도는 활성 영역의 가로와 세로를 바꾼다', () => {
    const g = generateMap(rules, 3, true);
    expect([g.w, g.h]).toEqual([H, W]);
    expect(activeRect(g, rules, 0)).toEqual({ x: 4, y: 6, w: 10, h: 15 });
  });

  it('판의 시간이 주를 넘기면 활성 영역이 넓어진다', () => {
    const g = createGame(config, { grid: sample.grid });
    // 싱글은 주마다 고를 때까지 멈추므로 첫 번째 묶음을 바로 고르며 진행한다.
    for (let k = 0; k <= Math.round((rules.single.week * rules.levelWeeks[1]) / rules.step); k++) {
      advance(g, rules.step);
      if (view(g, 0).choice) command(g, 0, { type: 'choose', index: 0 });
    }
    expect(snapshot(g).active.w).toBe(rules.levels[1][0]);
  });
});

describe('무작위 지도', () => {
  it('같은 시작 번호로 만든 무작위 지도는 같다', () => {
    for (const seed of [1, 11, 12345]) {
      expect(gridRows(generateMap(rules, seed))).toEqual(gridRows(generateMap(rules, seed)));
      expect(snapshot(createRandomGame(config, { seed }))).toEqual(snapshot(createRandomGame(config, { seed })));
    }
  });

  it('시작 번호가 다르면 지도가 달라진다', () => {
    const maps = new Set([1, 2, 3, 4, 5].map(seed => gridRows(generateMap(rules, seed)).join('\n')));
    expect(maps.size).toBeGreaterThan(1);
  });

  it('세로 지도는 가로 지도를 뒤집은 것이다', () => {
    const a = generateMap(rules, 7);
    const b = generateMap(rules, 7, true);
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) expect(b.cells[x * b.w + y]).toBe(a.cells[y * a.w + x]);
  });

  it('강은 위에서 아래까지 이어지고 폭은 두세 칸이다', () => {
    for (let seed = 0; seed < 30; seed++) {
      const rows = gridRows(generateMap(rules, seed)).map(r => r.replace(/#/g, '~'));
      let prev: number | null = null;
      for (const row of rows) {
        const first = row.indexOf('~');
        const width = row.lastIndexOf('~') - first + 1;
        expect(first).toBeGreaterThanOrEqual(0);
        expect(width).toBeGreaterThanOrEqual(2);
        expect(width).toBeLessThanOrEqual(3);
        expect(row.slice(first, first + width)).toBe('~'.repeat(width));
        // 이웃한 줄끼리 물이 겹쳐서 비스듬한 도로가 모서리로 건너지 못한다.
        if (prev !== null) expect(Math.abs(first - prev)).toBeLessThanOrEqual(1);
        prev = first;
      }
    }
  });

  it('철로는 지도를 끝까지 가로지르는 한 줄이고, 산은 처음 열린 영역 밖에 생긴다', () => {
    let rails = 0;
    for (let seed = 0; seed < 40; seed++) {
      const g = generateMap(rules, seed);
      const rows = gridRows(g);
      const full = rows.filter(r => /^[=#]+$/.test(r)).length;
      const cols = Array.from({ length: g.w }, (_, x) => rows.map(r => r[x]).join('')).filter(c => /^[=#]+$/.test(c)).length;
      const railCells = rows.join('').replace(/[^=#]/g, '').length;
      expect(full + cols).toBeLessThanOrEqual(1);
      if (full + cols === 1) rails++;
      else expect(railCells).toBe(0);
      expect(rows.join('')).toContain('^');
      const first = activeRect(g, rules, 0);
      // 산의 중심은 처음 영역 밖이므로 처음 영역이 산으로 가득 차지는 않는다.
      let hillInside = 0;
      for (let y = first.y; y < first.y + first.h; y++) for (let x = first.x; x < first.x + first.w; x++) if (rows[y][x] === '^') hillInside++;
      expect(hillInside).toBeLessThan(first.w * first.h / 4);
    }
    expect(rails).toBeGreaterThan(0);
    expect(rails).toBeLessThan(40);
  });

  it('고정 지도가 정해져 있으면 그 grid를 받아야 한다', () => {
    const fixed: Config = { ...config, map: 'sample' };
    expect(() => createRandomGame(fixed, { seed: 1 })).toThrow();
    expect(snapshot(createRandomGame(fixed, { seed: 1, grid: sample.grid })).rows).toEqual(sample.grid);
  });

  it('무작위 판은 시작 자원으로 시작한다', () => {
    const s = snapshot(createRandomGame(config, { seed: 5, players: 2, mode: 'multi' }));
    expect(s.players).toHaveLength(2);
    expect(s.players[0].inventory).toEqual({ roads: rules.startRoads, bridges: rules.startBridges, overpasses: 0, roundabouts: 0 });
  });
});
