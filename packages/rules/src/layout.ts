// 건물 터의 모양: 본체, 주차장, 입구 (SPEC 3절).
import type { BuildingKind } from './config.ts';
import type { Cell } from './grid.ts';

// 입구 칸(in)은 주차장 칸이고, 바깥 칸(out)과만 이어진다.
export type Entrance = { in: Cell; out: Cell };

export type Site = {
  kind: BuildingKind;
  x: number;
  y: number;
  w: number;
  h: number;
  // double은 왼쪽 절반과 오른쪽 절반의 유형 두 개, 나머지는 하나다.
  types: number[];
  // 주차장이 위쪽 끝 줄이면 true. 철로가 아래에 있는 역만 그렇다.
  parkingTop: boolean;
  entrances: Entrance[];
};

export function parkingRow(y: number, h: number, parkingTop: boolean): number {
  return parkingTop ? y : y + h - 1;
}

// 주차장 줄의 왼쪽 끝과 오른쪽 끝이 입구이고, 각 입구의 바로 왼쪽과 바로 오른쪽이 바깥 칸이다.
export function siteEntrances(x: number, y: number, w: number, h: number, parkingTop: boolean): Entrance[] {
  const row = parkingRow(y, h, parkingTop);
  return [
    { in: [x, row], out: [x - 1, row] },
    { in: [x + w - 1, row], out: [x + w, row] },
  ];
}

export function copyEntrances(es: Entrance[]): Entrance[] {
  return es.map(e => ({ in: [e.in[0], e.in[1]], out: [e.out[0], e.out[1]] }));
}

export function siteCells(s: Site): Cell[] {
  const cells: Cell[] = [];
  for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) cells.push([x, y]);
  return cells;
}

export function isParking(s: Site, x: number, y: number): boolean {
  return y === parkingRow(s.y, s.h, s.parkingTop) && x >= s.x && x < s.x + s.w;
}
