// 포인터 입력을 도구 동작과 화면 조작으로 나눈다 (SPEC 8절). Phaser와 DOM 없이 돈다.
// 한 손가락이나 왼쪽 버튼은 고른 도구, 오른쪽 버튼은 지우기, 두 손가락이나 휠과 가운데 버튼은 화면 조작이다.

export type PointerIn = { id: number; x: number; y: number; button: number; touch: boolean };

export type Action =
  | { type: 'start'; x: number; y: number; erase: boolean }
  | { type: 'move'; x: number; y: number }
  | { type: 'end'; x: number; y: number }
  | { type: 'cancel' }
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'zoom'; factor: number; x: number; y: number };

type Pt = { x: number; y: number };

export type Gesture =
  | { mode: 'idle' }
  | { mode: 'tool'; id: number; at: Pt }
  | { mode: 'pan'; id: number; at: Pt }
  | { mode: 'pinch'; a: number; b: number; pts: Record<number, Pt> }
  // 두 손가락 조작이 끝난 뒤 남은 손가락이 모두 떨어질 때까지는 아무것도 하지 않는다.
  | { mode: 'rest'; ids: number[] };

export const idle: Gesture = { mode: 'idle' };

// 휠 한 번(픽셀 100)에 확대가 바뀌는 비율.
const WHEEL_STEP = 1.2;

const BUTTON_LEFT = 0;
const BUTTON_MIDDLE = 1;
const BUTTON_RIGHT = 2;

type Out = [Gesture, Action[]];

export function pointerDown(g: Gesture, p: PointerIn): Out {
  if (g.mode === 'idle') {
    const at = { x: p.x, y: p.y };
    if (p.touch || p.button === BUTTON_LEFT) return [{ mode: 'tool', id: p.id, at }, [{ type: 'start', ...at, erase: false }]];
    if (p.button === BUTTON_RIGHT) return [{ mode: 'tool', id: p.id, at }, [{ type: 'start', ...at, erase: true }]];
    if (p.button === BUTTON_MIDDLE) return [{ mode: 'pan', id: p.id, at: { x: p.x, y: p.y } }, []];
    return [g, []];
  }
  if (!p.touch) return [g, []];
  // 두 번째 손가락이 닿으면 그리던 것을 취소하고 화면 조작으로 바꾼다.
  if (g.mode === 'tool') return [{ mode: 'pinch', a: g.id, b: p.id, pts: { [g.id]: g.at, [p.id]: { x: p.x, y: p.y } } }, [{ type: 'cancel' }]];
  if (g.mode === 'rest') return [{ mode: 'rest', ids: [...g.ids, p.id] }, []];
  return [g, []];
}

const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function pointerMove(g: Gesture, p: PointerIn): Out {
  switch (g.mode) {
    case 'tool':
      return p.id === g.id ? [{ ...g, at: { x: p.x, y: p.y } }, [{ type: 'move', x: p.x, y: p.y }]] : [g, []];
    case 'pan': {
      if (p.id !== g.id) return [g, []];
      return [{ ...g, at: { x: p.x, y: p.y } }, [{ type: 'pan', dx: p.x - g.at.x, dy: p.y - g.at.y }]];
    }
    case 'pinch': {
      if (p.id !== g.a && p.id !== g.b) return [g, []];
      const before = g.pts;
      const pts = { ...before, [p.id]: { x: p.x, y: p.y } };
      const next: Gesture = { ...g, pts };
      const pa = before[g.a];
      const pb = before[g.b];
      const na = pts[g.a];
      const nb = pts[g.b];
      const m0 = mid(pa, pb);
      const m1 = mid(na, nb);
      const d0 = dist(pa, pb);
      const d1 = dist(na, nb);
      const actions: Action[] = [{ type: 'pan', dx: m1.x - m0.x, dy: m1.y - m0.y }];
      if (d0 > 0 && d1 > 0 && d0 !== d1) actions.push({ type: 'zoom', factor: d1 / d0, x: m1.x, y: m1.y });
      return [next, actions];
    }
    default:
      return [g, []];
  }
}

export function pointerUp(g: Gesture, p: PointerIn): Out {
  switch (g.mode) {
    case 'tool':
      return p.id === g.id ? [idle, [{ type: 'end', x: p.x, y: p.y }]] : [g, []];
    case 'pan':
      return p.id === g.id ? [idle, []] : [g, []];
    case 'pinch': {
      if (p.id !== g.a && p.id !== g.b) return [g, []];
      const other = p.id === g.a ? g.b : g.a;
      return [{ mode: 'rest', ids: [other] }, []];
    }
    case 'rest': {
      const ids = g.ids.filter((i) => i !== p.id);
      return [ids.length === 0 ? idle : { mode: 'rest', ids }, []];
    }
    default:
      return [g, []];
  }
}

// 창을 벗어나거나 브라우저가 포인터를 빼앗았을 때. 그리던 것은 버린다.
export function pointerCancel(g: Gesture): Out {
  return [idle, g.mode === 'tool' ? [{ type: 'cancel' }] : []];
}

// 휠을 아래로 굴리면 작아지고 위로 굴리면 커진다.
export function wheel(dy: number, x: number, y: number): Action {
  return { type: 'zoom', factor: Math.pow(WHEEL_STEP, -dy / 100), x, y };
}
