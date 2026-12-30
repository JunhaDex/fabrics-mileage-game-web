import { STORAGE_KEY, type Edits } from './debugConfig';

// 디버그 패널에서 고친 값을 브라우저에 둔다. 저장소를 쓸 수 없으면 이번 화면에서만 쓴다.

export function loadEditsRaw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveEdits(e: Edits) {
  try {
    if (Object.keys(e).length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(e));
  } catch {
    // 무시한다.
  }
}
