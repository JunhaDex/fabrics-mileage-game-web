import { describe, expect, it } from 'vitest';
import { BEST_KEY, bundleItems, pickSeed, readBest, saveBest, type Store } from './flow';

function memory(init: Record<string, string> = {}): Store & { data: Record<string, string> } {
  const data = { ...init };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

const broken: Store = {
  getItem: () => {
    throw new Error('막힘');
  },
  setItem: () => {
    throw new Error('막힘');
  },
};

describe('시작 번호', () => {
  it('주소에 seed가 있으면 그 번호로 시작한다', () => {
    expect(pickSeed('?seed=42', () => 0.5)).toBe(42);
    expect(pickSeed('?x=1&seed=0', () => 0.5)).toBe(0);
  });

  it('없으면 새로 뽑는다', () => {
    expect(pickSeed('', () => 0)).toBe(0);
    expect(pickSeed('', () => 0.5)).toBe(0x80000000);
    expect(pickSeed('?other=3', () => 0.25)).toBe(0x40000000);
  });

  it('판마다 새로 뽑은 값은 달라진다', () => {
    const values = [0.1, 0.7];
    let i = 0;
    const random = () => values[i++];
    expect(pickSeed('', random)).not.toBe(pickSeed('', random));
  });

  it('숫자가 아니거나 범위를 넘으면 새로 뽑는다', () => {
    for (const s of ['?seed=', '?seed=abc', '?seed=-3', '?seed=1.5', '?seed=4294967296', '?seed=1e3']) {
      expect(pickSeed(s, () => 0.5)).toBe(0x80000000);
    }
    expect(pickSeed('?seed=4294967295', () => 0.5)).toBe(4294967295);
  });
});

describe('최고 점수', () => {
  it('저장한 적이 없으면 0이다', () => {
    expect(readBest(memory())).toBe(0);
    expect(readBest(null)).toBe(0);
  });

  it('더 높은 점수만 저장한다', () => {
    const s = memory();
    expect(saveBest(s, 12)).toBe(12);
    expect(s.data[BEST_KEY]).toBe('12');
    expect(saveBest(s, 5)).toBe(12);
    expect(readBest(s)).toBe(12);
    expect(saveBest(s, 30)).toBe(30);
    expect(readBest(s)).toBe(30);
  });

  it('0점은 저장하지 않는다', () => {
    const s = memory();
    expect(saveBest(s, 0)).toBe(0);
    expect(BEST_KEY in s.data).toBe(false);
  });

  it('망가진 값은 0으로 읽는다', () => {
    expect(readBest(memory({ [BEST_KEY]: 'abc' }))).toBe(0);
    expect(readBest(memory({ [BEST_KEY]: '-4' }))).toBe(0);
  });

  it('저장소를 쓸 수 없어도 멈추지 않는다', () => {
    expect(readBest(broken)).toBe(0);
    expect(saveBest(broken, 7)).toBe(7);
    expect(saveBest(null, 7)).toBe(7);
  });
});

describe('자원 묶음', () => {
  it('0보다 큰 항목만 순서대로 보여 준다', () => {
    expect(bundleItems({ roads: 20, bridges: 1 })).toEqual([
      { key: 'roads', count: 20 },
      { key: 'bridges', count: 1 },
    ]);
    expect(bundleItems({ roads: 0, overpasses: 1 })).toEqual([{ key: 'overpasses', count: 1 }]);
  });
});
