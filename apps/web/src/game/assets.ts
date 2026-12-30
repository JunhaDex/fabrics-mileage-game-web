// 그림 목록(data/assets/manifest.json)을 읽어 칸마다 그릴 방법과 위치를 정한다 (SPEC 9절).
// DOM과 Phaser 없이 돌아가는 순수 함수만 둔다.

export type Box = [number, number, number, number];

export type Slot = {
  label: string;
  file: string | null;
  box: Box | null;
  tint?: boolean;
  // 상자 안에서의 비율 [가로, 세로, 반지름(상자 가로에 대한 비율)].
  mark?: [number, number, number];
  // 상자 안에서의 비율 [가로, 세로].
  sign?: [number, number];
  // 유형 이름이나 번호마다 따로 쓰는 파일.
  byType?: Record<string, string | null>;
  note?: string;
};

export type Manifest = { unit: number; note?: string; slots: Record<string, Slot> };

export type TypeColors = { name: string; main: string; light: string; dark: string; deep: string; shape: string };

export type Theme = {
  types: TypeColors[];
  land: Record<string, string | number | string[]>;
  road: Record<string, string | number>;
  misc: Record<string, string | number>;
};

export type CellRect = { x: number; y: number; w: number; h: number };

export type Plan = {
  slot: string;
  // 파일이면 load에 쓸 키와 주소, 아니면 theme 색으로 그린다.
  draw: { kind: 'file'; key: string; url: string } | { kind: 'shape' };
  // 칸 단위. box가 null인 칸(땅, 산)은 null이며 지도 전체나 지형 칸에 맞춰 그린다.
  rect: CellRect | null;
  mark: { x: number; y: number; r: number } | null;
  sign: { x: number; y: number } | null;
};

export type Load = { key: string; url: string; tint: TypeColors | null };

// tint의 기준색은 첫 유형(동그라미)의 네 색이다 (manifest의 note, SPEC 9절).
function fileFor(slot: Slot, type: number | null, theme: Theme): { file: string; own: boolean } | null {
  if (type !== null && slot.byType) {
    const name = theme.types[type]?.name;
    const own = slot.byType[String(type)] ?? (name === undefined ? undefined : slot.byType[name]);
    if (own) return { file: own, own: true };
  }
  return slot.file ? { file: slot.file, own: false } : null;
}

function keyFor(slot: string, type: number | null, own: boolean, tinted: boolean): string {
  if (type === null || (!own && !tinted)) return slot;
  return `${slot}${own ? '@' : '#'}${type}`;
}

function join(base: string, file: string): string {
  if (/^(\/|[a-z]+:)/i.test(file)) return file;
  return base.endsWith('/') ? base + file : `${base}/${file}`;
}

export function planSlot(
  manifest: Manifest,
  theme: Theme,
  name: string,
  at: { x: number; y: number },
  type: number | null = null,
  base = '/data/assets/',
): Plan {
  const slot = manifest.slots[name];
  if (!slot) throw new Error(`그림 목록에 ${name} 칸이 없다`);
  const f = fileFor(slot, type, theme);
  const tinted = !!slot.tint && !f?.own;
  const draw: Plan['draw'] = f
    ? { kind: 'file', key: keyFor(name, type, f.own, tinted), url: join(base, f.file) }
    : { kind: 'shape' };
  const rect = slot.box
    ? { x: at.x + slot.box[0], y: at.y + slot.box[1], w: slot.box[2], h: slot.box[3] }
    : null;
  const mark =
    rect && slot.mark
      ? { x: rect.x + slot.mark[0] * rect.w, y: rect.y + slot.mark[1] * rect.h, r: slot.mark[2] * rect.w }
      : null;
  const sign = rect && slot.sign ? { x: rect.x + slot.sign[0] * rect.w, y: rect.y + slot.sign[1] * rect.h } : null;
  return { slot: name, draw, rect, mark, sign };
}

// 미리 불러올 파일 목록. tint 칸은 유형마다 색을 바꾼 그림을 하나씩 만든다.
export function assetLoads(manifest: Manifest, theme: Theme, base = '/data/assets/'): Load[] {
  const out = new Map<string, Load>();
  for (const [name, slot] of Object.entries(manifest.slots)) {
    if (slot.file && !slot.tint) out.set(name, { key: name, url: join(base, slot.file), tint: null });
    theme.types.forEach((colors, type) => {
      const f = fileFor(slot, type, theme);
      if (!f || (!f.own && !slot.tint)) return;
      const key = keyFor(name, type, f.own, !f.own);
      out.set(key, { key, url: join(base, f.file), tint: f.own ? null : colors });
    });
  }
  return [...out.values()];
}

// SVG 글에서 기준색 네 개를 유형의 색으로 바꾼다. 대소문자는 가리지 않는다.
export function tintSvg(svg: string, from: TypeColors, to: TypeColors): string {
  const pairs = (['main', 'light', 'dark', 'deep'] as const).map((k) => [from[k].toLowerCase(), to[k]] as const);
  const map = new Map(pairs);
  // 한 번에 바꿔서 바꾼 색이 다시 기준색과 겹쳐도 두 번 바뀌지 않는다.
  const pattern = new RegExp(pairs.map(([c]) => c).join('|'), 'gi');
  return svg.replace(pattern, (m) => map.get(m.toLowerCase()) ?? m);
}

export type SiteLike = { kind: string; x: number; y: number; w: number; h: number; parkingTop: boolean };

// 터 하나에 놓을 바닥과 건물 그림. double은 왼쪽과 오른쪽 절반에 작은 건물 그림을 하나씩 둔다.
export function siteSlots(site: SiteLike, index: number): {
  lot: { slot: string; at: { x: number; y: number } };
  bodies: { slot: string; shadow: string; at: { x: number; y: number } }[];
} {
  const smallSlot = (n: number) => (n % 2 === 0 ? 'building-office' : 'building-store');
  const top = { x: site.x, y: site.y };
  switch (site.kind) {
    case 'station':
      return {
        lot: { slot: site.parkingTop ? 'lot-station-flip' : 'lot-station', at: top },
        bodies: [
          {
            slot: 'building-station',
            shadow: 'building-station-shadow',
            at: { x: site.x, y: site.parkingTop ? site.y + 1 : site.y },
          },
        ],
      };
    case 'large':
      return {
        lot: { slot: 'lot-small', at: top },
        bodies: [{ slot: 'building-mall', shadow: 'building-mall-shadow', at: top }],
      };
    case 'double':
      return {
        lot: { slot: 'lot-double', at: top },
        bodies: [0, 1].map((half) => ({
          slot: smallSlot(index + half),
          shadow: 'building-small-shadow',
          at: { x: site.x + (half * site.w) / 2, y: site.y },
        })),
      };
    default:
      return {
        lot: { slot: 'lot-small', at: top },
        bodies: [{ slot: smallSlot(index), shadow: 'building-small-shadow', at: top }],
      };
  }
}

// 화면 크기를 칸 수에 맞춘 한 칸의 픽셀 크기와 지도의 왼쪽 위.
export function fitBoard(view: { w: number; h: number }, size: { w: number; h: number }) {
  const cell = Math.min(view.w / size.w, view.h / size.h);
  return { cell, x: (view.w - cell * size.w) / 2, y: (view.h - cell * size.h) / 2 };
}

// "#rrggbb"나 "rgba(r,g,b,a)"를 Phaser가 쓰는 숫자 색과 투명도로 바꾼다.
export function parseColor(css: string): { color: number; alpha: number } {
  const s = css.trim();
  if (s.startsWith('#')) {
    const hex = s.length === 4 ? s.slice(1).replace(/./g, (c) => c + c) : s.slice(1, 7);
    return { color: parseInt(hex, 16), alpha: 1 };
  }
  const m = /rgba?\(([^)]+)\)/i.exec(s);
  if (!m) throw new Error(`읽을 수 없는 색: ${css}`);
  const [r, g, b, a] = m[1].split(',').map((v) => Number(v.trim()));
  return { color: (r << 16) | (g << 8) | b, alpha: a ?? 1 };
}
