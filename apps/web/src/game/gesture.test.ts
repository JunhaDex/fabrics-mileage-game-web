import { describe, expect, it } from 'vitest';
import { idle, pointerCancel, pointerDown, pointerMove, pointerUp, wheel, type Action, type Gesture, type PointerIn } from './gesture';

const touch = (id: number, x: number, y: number): PointerIn => ({ id, x, y, button: 0, touch: true });
const mouse = (button: number, x: number, y: number): PointerIn => ({ id: 1, x, y, button, touch: false });

describe('포인터 입력 나누기', () => {
  it('왼쪽 버튼은 고른 도구, 오른쪽 버튼은 지우기다', () => {
    expect(pointerDown(idle, mouse(0, 5, 5))[1]).toEqual([{ type: 'start', x: 5, y: 5, erase: false }]);
    expect(pointerDown(idle, mouse(2, 5, 5))[1]).toEqual([{ type: 'start', x: 5, y: 5, erase: true }]);
  });

  it('한 손가락으로 끌면 도구가 움직이고 떼면 끝난다', () => {
    let [g, a] = pointerDown(idle, touch(1, 0, 0));
    expect(a[0].type).toBe('start');
    [g, a] = pointerMove(g, touch(1, 10, 0));
    expect(a).toEqual([{ type: 'move', x: 10, y: 0 }]);
    [g, a] = pointerUp(g, touch(1, 10, 0));
    expect(a).toEqual([{ type: 'end', x: 10, y: 0 }]);
    expect(g).toEqual(idle);
  });

  it('두 번째 손가락이 닿으면 그리던 것을 취소하고 화면 조작이 된다', () => {
    let g: Gesture;
    let a: Action[];
    [g] = pointerDown(idle, touch(1, 0, 0));
    [g] = pointerMove(g, touch(1, 10, 10));
    [g, a] = pointerDown(g, touch(2, 30, 10));
    expect(a).toEqual([{ type: 'cancel' }]);
    // 두 손가락이 함께 오른쪽으로 10 움직이면 화면도 10 움직인다.
    [g, a] = pointerMove(g, touch(1, 20, 10));
    expect(a[0]).toEqual({ type: 'pan', dx: 5, dy: 0 });
    // 벌리면 확대한다.
    [g, a] = pointerMove(g, touch(2, 60, 10));
    expect(a.find((x) => x.type === 'zoom')).toMatchObject({ type: 'zoom', factor: 4 });
    // 한 손가락을 떼도 남은 손가락으로 다시 그리지 않는다.
    [g, a] = pointerUp(g, touch(2, 60, 10));
    expect(a).toEqual([]);
    [g, a] = pointerMove(g, touch(1, 40, 40));
    expect(a).toEqual([]);
    [g, a] = pointerUp(g, touch(1, 40, 40));
    expect(g).toEqual(idle);
    expect(pointerDown(g, touch(3, 0, 0))[1][0].type).toBe('start');
  });

  it('가운데 버튼으로 끌면 화면을 옮긴다', () => {
    let [g, a] = pointerDown(idle, mouse(1, 0, 0));
    expect(a).toEqual([]);
    [g, a] = pointerMove(g, mouse(1, 4, -3));
    expect(a).toEqual([{ type: 'pan', dx: 4, dy: -3 }]);
    [g] = pointerUp(g, mouse(1, 4, -3));
    expect(g).toEqual(idle);
  });

  it('포인터를 빼앗기면 그리던 것을 취소한다', () => {
    const [g] = pointerDown(idle, touch(1, 0, 0));
    expect(pointerCancel(g)).toEqual([idle, [{ type: 'cancel' }]]);
  });

  it('휠을 위로 굴리면 커지고 아래로 굴리면 작아진다', () => {
    const up = wheel(-100, 3, 4);
    const down = wheel(100, 3, 4);
    expect(up).toMatchObject({ type: 'zoom', x: 3, y: 4 });
    expect(up.type === 'zoom' && up.factor > 1).toBe(true);
    expect(down.type === 'zoom' && down.factor < 1).toBe(true);
  });
});
