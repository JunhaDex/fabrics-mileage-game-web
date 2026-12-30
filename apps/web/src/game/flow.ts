// 화면 흐름의 순수 부분: 시작 번호 결정과 최고 점수 저장 (SPEC 11절).
import type { Bundle } from '@mileage/rules';

// 시작 번호는 32비트 부호 없는 정수 범위에서 고른다. 규칙의 난수가 이 범위로 섞는다.
const SEED_LIMIT = 0x100000000;

// 주소의 ?seed=숫자가 있으면 그 번호를, 없거나 숫자가 아니면 새로 뽑은 번호를 쓴다.
// random은 [0, 1)의 수를 돌려준다.
export function pickSeed(search: string, random: () => number): number {
  const raw = new URLSearchParams(search).get('seed');
  if (raw !== null && /^\d+$/.test(raw.trim())) {
    const n = Number(raw.trim());
    if (Number.isSafeInteger(n) && n < SEED_LIMIT) return n;
  }
  return Math.floor(random() * SEED_LIMIT);
}

// 브라우저 저장소 중 쓰는 부분. 시험에서는 가짜를 넘긴다.
export type Store = Pick<Storage, 'getItem' | 'setItem'>;

// 최고 점수는 싱글 하나만 저장한다.
export const BEST_KEY = 'mileage.best.single';

// 저장소를 쓸 수 없거나 값이 망가졌으면 0이다.
export function readBest(store: Store | null): number {
  if (!store) return 0;
  try {
    const n = Number(store.getItem(BEST_KEY));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

// 점수가 저장된 최고 점수보다 높으면 저장한다. 저장 뒤의 최고 점수를 돌려준다.
export function saveBest(store: Store | null, score: number): number {
  const best = readBest(store);
  if (!(score > best)) return best;
  try {
    store?.setItem(BEST_KEY, String(Math.floor(score)));
  } catch {
    // 저장소가 막혀 있어도 이번 화면에는 새 점수를 보여 준다.
  }
  return Math.floor(score);
}

// 자원 선택에 보여 줄 묶음 내용. config의 순서를 따른다.
export type BundleItem = { key: keyof Bundle; count: number };

export function bundleItems(bundle: Bundle): BundleItem[] {
  return (Object.keys(bundle) as (keyof Bundle)[])
    .map((key) => ({ key, count: Number(bundle[key] ?? 0) }))
    .filter((i) => i.count > 0);
}
