// 화면 이동과 확대의 순수 계산. 월드 단위는 칸이고 zoom은 한 칸의 픽셀 크기다.
import { fitBoard } from './assets';

export type View = { w: number; h: number };
export type Size = { w: number; h: number };
// cx, cy는 화면 가운데에 오는 월드 좌표.
export type Cam = { zoom: number; cx: number; cy: number };
export type Point = { x: number; y: number };

// 가장 크게 확대했을 때 한 칸의 크기는 판 전체가 보일 때의 몇 배인지.
export const ZOOM_RANGE = 4;

export function zoomLimits(view: View, size: Size) {
  const min = fitBoard(view, size).cell;
  return { min, max: min * ZOOM_RANGE };
}

export function fitCam(view: View, size: Size): Cam {
  return { zoom: zoomLimits(view, size).min, cx: size.w / 2, cy: size.h / 2 };
}

// 확대를 범위 안에 두고, 판이 화면 밖으로 밀려나지 않게 가운데를 묶는다.
export function clampCam(cam: Cam, view: View, size: Size): Cam {
  const { min, max } = zoomLimits(view, size);
  const zoom = Math.min(max, Math.max(min, cam.zoom));
  const axis = (c: number, viewPx: number, len: number) => {
    const half = viewPx / zoom / 2;
    if (half * 2 >= len) return len / 2;
    return Math.min(len - half, Math.max(half, c));
  };
  return { zoom, cx: axis(cam.cx, view.w, size.w), cy: axis(cam.cy, view.h, size.h) };
}

export function toWorld(cam: Cam, view: View, p: Point): Point {
  return { x: cam.cx + (p.x - view.w / 2) / cam.zoom, y: cam.cy + (p.y - view.h / 2) / cam.zoom };
}

export function toScreen(cam: Cam, view: View, p: Point): Point {
  return { x: (p.x - cam.cx) * cam.zoom + view.w / 2, y: (p.y - cam.cy) * cam.zoom + view.h / 2 };
}

// 화면에서 손가락이 dx, dy 픽셀 움직이면 판도 그만큼 따라 움직인다.
export function panCam(cam: Cam, view: View, size: Size, dx: number, dy: number): Cam {
  return clampCam({ ...cam, cx: cam.cx - dx / cam.zoom, cy: cam.cy - dy / cam.zoom }, view, size);
}

// at(화면 좌표) 아래의 월드 점이 그 자리에 머물도록 확대한다.
export function zoomCam(cam: Cam, view: View, size: Size, factor: number, at: Point): Cam {
  const { min, max } = zoomLimits(view, size);
  const zoom = Math.min(max, Math.max(min, cam.zoom * factor));
  const w = toWorld(cam, view, at);
  const next = { zoom, cx: w.x - (at.x - view.w / 2) / zoom, cy: w.y - (at.y - view.h / 2) / zoom };
  return clampCam(next, view, size);
}

// 화면 밖 점을 가리키는 가장자리 표시의 자리와 방향(라디안). 화면 안이면 null.
export function edgeMarker(view: View, p: Point, margin: number): (Point & { angle: number }) | null {
  if (p.x >= 0 && p.y >= 0 && p.x <= view.w && p.y <= view.h) return null;
  const cx = view.w / 2;
  const cy = view.h / 2;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const hw = Math.max(0, cx - margin);
  const hh = Math.max(0, cy - margin);
  // 가운데에서 점으로 가는 선이 안쪽 사각형의 테두리와 만나는 곳.
  const t = Math.min(dx !== 0 ? hw / Math.abs(dx) : Infinity, dy !== 0 ? hh / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}
