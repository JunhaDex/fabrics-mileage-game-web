import { describe, expect, it } from 'vitest';
import manifestJson from '../../../../data/assets/manifest.json';
import themeJson from '../../../../data/theme.json';
import { assetLoads, fitBoard, parseColor, planSlot, siteSlots, tintSvg, type Manifest, type Theme } from './assets';

const manifest = manifestJson as unknown as Manifest;
const theme = themeJson as unknown as Theme;

function withSlot(name: string, patch: Partial<Manifest['slots'][string]>): Manifest {
  return { ...manifest, slots: { ...manifest.slots, [name]: { ...manifest.slots[name], ...patch } } };
}

describe('planSlot', () => {
  it('file이 null이면 색 도형으로 그리고 box를 놓인 칸에서 잰다', () => {
    const p = planSlot(manifest, theme, 'house', { x: 3, y: 4 }, 1);
    expect(p.draw).toEqual({ kind: 'shape' });
    const [l, t, w, h] = manifest.slots.house.box!;
    expect(p.rect).toEqual({ x: 3 + l, y: 4 + t, w, h });
    const [mx, my, mr] = manifest.slots.house.mark!;
    expect(p.mark!.x).toBeCloseTo(3 + l + mx * w);
    expect(p.mark!.y).toBeCloseTo(4 + t + my * h);
    expect(p.mark!.r).toBeCloseTo(mr * w);
    expect(p.sign).toBeNull();
  });

  it('sign은 상자 안의 비율로 놓는다', () => {
    const p = planSlot(manifest, theme, 'building-office', { x: 0, y: 0 }, 0);
    const [l, t, w, h] = manifest.slots['building-office'].box!;
    const [sx, sy] = manifest.slots['building-office'].sign!;
    expect(p.sign!.x).toBeCloseTo(l + sx * w);
    expect(p.sign!.y).toBeCloseTo(t + sy * h);
  });

  it('box가 null인 칸은 위치 없이 돌려준다', () => {
    expect(planSlot(manifest, theme, 'ground', { x: 0, y: 0 }).rect).toBeNull();
  });

  it('file이 있으면 그 파일을 쓰고 tint 칸은 유형마다 키가 다르다', () => {
    const m = withSlot('house', { file: 'house.svg' });
    const a = planSlot(m, theme, 'house', { x: 0, y: 0 }, 0);
    const b = planSlot(m, theme, 'house', { x: 0, y: 0 }, 2);
    expect(a.draw).toEqual({ kind: 'file', key: 'house#0', url: '/data/assets/house.svg' });
    expect(b.draw).toEqual({ kind: 'file', key: 'house#2', url: '/data/assets/house.svg' });
  });

  it('tint가 없는 칸은 유형과 관계없이 키가 하나다', () => {
    const m = withSlot('tree-0', { file: 'tree.svg' });
    expect(planSlot(m, theme, 'tree-0', { x: 0, y: 0 }).draw).toEqual({
      kind: 'file',
      key: 'tree-0',
      url: '/data/assets/tree.svg',
    });
  });

  it('byType에 파일이 있으면 그 유형에는 그 파일을 쓴다', () => {
    const m = withSlot('house', { file: 'house.svg', byType: { [theme.types[1].name]: 'house-b.svg', '3': 'house-d.svg' } });
    expect(planSlot(m, theme, 'house', { x: 0, y: 0 }, 1).draw).toEqual({
      kind: 'file',
      key: 'house@1',
      url: '/data/assets/house-b.svg',
    });
    expect(planSlot(m, theme, 'house', { x: 0, y: 0 }, 3).draw).toMatchObject({ key: 'house@3' });
    expect(planSlot(m, theme, 'house', { x: 0, y: 0 }, 0).draw).toMatchObject({ key: 'house#0' });
  });

  it('file이 null이어도 byType에 파일이 있는 유형은 파일로 그린다', () => {
    const m = withSlot('house', { byType: { '2': 'house-c.svg' } });
    expect(planSlot(m, theme, 'house', { x: 0, y: 0 }, 2).draw.kind).toBe('file');
    expect(planSlot(m, theme, 'house', { x: 0, y: 0 }, 0).draw.kind).toBe('shape');
  });

  it('없는 칸은 거절한다', () => {
    expect(() => planSlot(manifest, theme, 'nothing', { x: 0, y: 0 })).toThrow();
  });
});

describe('assetLoads', () => {
  it('지금의 그림 목록은 불러올 파일이 없다', () => {
    expect(assetLoads(manifest, theme)).toEqual([]);
  });

  it('tint 칸은 유형마다 색을 바꿔 불러오고 byType 파일은 그대로 불러온다', () => {
    const m = withSlot('house', { file: 'house.svg', byType: { '1': 'house-b.svg' } });
    const loads = assetLoads(m, theme);
    expect(loads.map((l) => l.key)).toEqual(theme.types.map((_, i) => (i === 1 ? 'house@1' : `house#${i}`)));
    expect(loads.find((l) => l.key === 'house@1')!.tint).toBeNull();
    expect(loads.find((l) => l.key === 'house#2')!.tint).toBe(theme.types[2]);
  });
});

describe('tintSvg', () => {
  it('기준색 네 개를 유형의 색으로 한 번에 바꾼다', () => {
    const [base, to] = [theme.types[0], theme.types[1]];
    const svg = `<path fill="${base.main.toUpperCase()}"/><path fill="${base.light}"/><path fill="${base.dark}"/><path fill="${base.deep}"/><path fill="#000000"/>`;
    expect(tintSvg(svg, base, to)).toBe(
      `<path fill="${to.main}"/><path fill="${to.light}"/><path fill="${to.dark}"/><path fill="${to.deep}"/><path fill="#000000"/>`,
    );
  });
});

describe('siteSlots', () => {
  it('작은 건물은 번호에 따라 회사와 상점을 번갈아 쓴다', () => {
    const s = { kind: 'small', x: 2, y: 3, w: 2, h: 3, parkingTop: false };
    expect(siteSlots(s, 0).bodies[0].slot).toBe('building-office');
    expect(siteSlots(s, 1).bodies[0].slot).toBe('building-store');
    expect(siteSlots(s, 0).lot).toEqual({ slot: 'lot-small', at: { x: 2, y: 3 } });
  });

  it('double은 두 절반에 건물을 하나씩 둔다', () => {
    const r = siteSlots({ kind: 'double', x: 1, y: 1, w: 4, h: 3, parkingTop: false }, 0);
    expect(r.lot.slot).toBe('lot-double');
    expect(r.bodies.map((b) => b.at)).toEqual([
      { x: 1, y: 1 },
      { x: 3, y: 1 },
    ]);
  });

  it('주차장이 위인 역은 뒤집은 바닥을 쓰고 본체를 아래 줄에 둔다', () => {
    const r = siteSlots({ kind: 'station', x: 5, y: 2, w: 3, h: 2, parkingTop: true }, 0);
    expect(r.lot.slot).toBe('lot-station-flip');
    expect(r.bodies[0]).toEqual({ slot: 'building-station', shadow: 'building-station-shadow', at: { x: 5, y: 3 } });
  });

  it('큰 건물은 쇼핑센터 그림을 쓴다', () => {
    expect(siteSlots({ kind: 'large', x: 0, y: 0, w: 2, h: 3, parkingTop: false }, 0).bodies[0].slot).toBe('building-mall');
  });
});

describe('fitBoard', () => {
  it('지도 전체가 들어가게 칸 크기를 정하고 가운데에 둔다', () => {
    expect(fitBoard({ w: 1000, h: 500 }, { w: 20, h: 10 })).toEqual({ cell: 50, x: 0, y: 0 });
    expect(fitBoard({ w: 1000, h: 1000 }, { w: 20, h: 10 })).toEqual({ cell: 50, x: 0, y: 250 });
  });
});

describe('parseColor', () => {
  it('16진 색과 rgba를 읽는다', () => {
    expect(parseColor('#565b62')).toEqual({ color: 0x565b62, alpha: 1 });
    expect(parseColor('rgba(66,78,66,.26)')).toEqual({ color: (66 << 16) | (78 << 8) | 66, alpha: 0.26 });
  });
});
