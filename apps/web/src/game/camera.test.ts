import { describe, expect, it } from 'vitest';
import { clampCam, edgeMarker, fitCam, panCam, toScreen, toWorld, zoomCam, ZOOM_RANGE } from './camera';

const view = { w: 400, h: 200 };
const size = { w: 20, h: 10 };

describe('화면 이동과 확대', () => {
  it('처음에는 판 전체가 보이고 더 작게 줄일 수 없다', () => {
    const cam = fitCam(view, size);
    expect(cam).toEqual({ zoom: 20, cx: 10, cy: 5 });
    expect(zoomCam(cam, view, size, 0.5, { x: 200, y: 100 }).zoom).toBe(20);
    expect(zoomCam(cam, view, size, 100, { x: 200, y: 100 }).zoom).toBe(20 * ZOOM_RANGE);
  });

  it('확대해도 포인터 아래의 칸은 그 자리에 머문다', () => {
    const cam = fitCam(view, size);
    const at = { x: 300, y: 50 };
    const before = toWorld(cam, view, at);
    const next = zoomCam(cam, view, size, 2, at);
    const after = toWorld(next, view, at);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('화면 좌표와 월드 좌표는 서로 되돌릴 수 있다', () => {
    const cam = { zoom: 40, cx: 7, cy: 3 };
    const p = toScreen(cam, view, toWorld(cam, view, { x: 12, y: 34 }));
    expect(p.x).toBeCloseTo(12);
    expect(p.y).toBeCloseTo(34);
  });

  it('판이 화면 밖으로 밀려나지 않는다', () => {
    const cam = { zoom: 40, cx: 10, cy: 5 };
    const moved = panCam(cam, view, size, 10000, 10000);
    // 화면 너비 400 / 40 = 10칸이므로 가운데는 5보다 작아질 수 없다.
    expect(moved.cx).toBe(5);
    expect(moved.cy).toBe(2.5);
    expect(clampCam({ zoom: 20, cx: 0, cy: 0 }, view, size)).toEqual({ zoom: 20, cx: 10, cy: 5 });
  });
});

describe('가장자리 표시', () => {
  it('화면 안이면 표시하지 않는다', () => {
    expect(edgeMarker(view, { x: 10, y: 10 }, 20)).toBeNull();
  });

  it('화면 밖이면 그쪽 가장자리에 붙인다', () => {
    const right = edgeMarker(view, { x: 1000, y: 100 }, 20);
    expect(right).toMatchObject({ x: 380, y: 100, angle: 0 });
    const up = edgeMarker(view, { x: 200, y: -500 }, 20);
    expect(up?.x).toBeCloseTo(200);
    expect(up?.y).toBeCloseTo(20);
    const corner = edgeMarker(view, { x: 2000, y: 1000 }, 20) as { x: number; y: number };
    expect(corner.x).toBeLessThanOrEqual(380);
    expect(corner.y).toBeLessThanOrEqual(180);
  });
});
