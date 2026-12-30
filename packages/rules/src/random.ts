// 시작 번호로 만드는 결정적 난수 생성기 (SPEC 10절). 상태가 숫자 하나라 판의 상태에 그대로 담긴다.

export type Rng = { state: number };

// 정수 하나를 고르게 섞는다. 시작 번호와 용도 번호를 합쳐 서로 다른 난수 흐름을 만들 때 쓴다.
export function mix(a: number, b = 0): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

export function makeRng(seed: number, stream = 0): Rng {
  return { state: mix(seed, stream) };
}

// [0, 1) 범위의 수 (mulberry32).
export function next(r: Rng): number {
  r.state = (r.state + 0x6d2b79f5) | 0;
  let t = r.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// [a, b) 범위의 실수.
export function between(r: Rng, a: number, b: number): number {
  return a + next(r) * (b - a);
}

// [0, n) 범위의 정수.
export function int(r: Rng, n: number): number {
  return Math.floor(next(r) * n);
}
