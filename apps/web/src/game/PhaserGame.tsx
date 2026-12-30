'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import * as Phaser from 'phaser';
import { createRandomGame, type Config } from '@mileage/rules';
import { assetLoads, tintSvg, type Load, type Manifest, type Theme } from './assets';
import { BoardScene } from './BoardScene';
import { applyEdits, readEdits, type Edits, type Json } from './debugConfig';
import { loadEditsRaw } from './debugStorage';
import { EventBus, HUD_EVENT, REJECT_EVENT, TOOL_EVENT, type Hud } from './EventBus';
import { TOOLS, type Tool } from './reasons';

const DATA = '/data/';

// 디버그 패널은 개발 서버에서 늘 넣고, 운영 빌드에서는 NEXT_PUBLIC_DEBUG_PANEL=1로 빌드할 때만 넣는다 (SPEC 12절).
// 값은 빌드할 때 박히므로 꺼진 빌드에는 패널 코드가 들어가지 않는다.
const DEBUG = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DEBUG_PANEL === '1';
const DebugPanel = DEBUG ? dynamic(() => import('./DebugPanel'), { ssr: false }) : null;

// 거절 이유를 보여 주는 시간(밀리초).
const TOAST_MS = 2000;

const TOOL_NAMES: Record<Tool, string> = {
  road: '도로',
  erase: '지우기',
  roundabout: '회전교차로',
  overpass: '고가도로',
};

async function json<T>(path: string): Promise<T> {
  const res = await fetch(DATA + path);
  if (!res.ok) throw new Error(`${path}를 읽지 못했다 (${res.status})`);
  return (await res.json()) as T;
}

// tint 그림은 기준색을 유형의 색으로 바꾼 SVG를 만들어 그 주소로 불러온다.
async function prepare(loads: Load[], theme: Theme): Promise<{ loads: Load[]; urls: string[] }> {
  const urls: string[] = [];
  const out = await Promise.all(
    loads.map(async (l) => {
      if (!l.tint) return l;
      const res = await fetch(l.url);
      if (!res.ok) throw new Error(`${l.url}를 읽지 못했다 (${res.status})`);
      const svg = tintSvg(await res.text(), theme.types[0], l.tint);
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      urls.push(url);
      return { ...l, url };
    }),
  );
  return { loads: out, urls };
}

export default function PhaserGame() {
  const parent = useRef<HTMLDivElement>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [colors, setColors] = useState<{ ink: string; white: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('road');
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  // 판 번호. 바뀌면 판을 새로 만든다.
  const [run, setRun] = useState(0);
  const [seed, setSeed] = useState<number | null>(null);
  // 파일의 설정과 디버그 패널에서 고친 값.
  const [base, setBase] = useState<Json | null>(null);
  const [edits, setEdits] = useState<Edits>({});

  useEffect(() => {
    let game: Phaser.Game | null = null;
    let urls: string[] = [];
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const onHud = (h: Hud) => setHud(h);
    const onReject = (text: string) => {
      n += 1;
      setToast({ text, n });
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), TOAST_MS);
    };
    EventBus.on(HUD_EVENT, onHud);
    EventBus.on(REJECT_EVENT, onReject);

    (async () => {
      const [file, theme, manifest] = await Promise.all([
        json<Config>('config.json'),
        json<Theme>('theme.json'),
        json<Manifest>('assets/manifest.json'),
      ]);
      // 고친 값은 판을 만들 때 읽으므로 다음 판부터 적용된다 (SPEC 12절).
      const saved = DEBUG ? readEdits(loadEditsRaw(), file as unknown as Json) : {};
      const config = applyEdits(file, saved);
      if (cancelled) return;
      setBase(file as unknown as Json);
      setEdits(saved);
      const grid = config.map ? (await json<{ grid: string[] }>(`maps/${config.map}.json`)).grid : undefined;
      const prepared = await prepare(assetLoads(manifest, theme, `${DATA}assets/`), theme);
      urls = prepared.urls;
      if (cancelled || !parent.current) return;
      setColors({ ink: String(theme.misc.ink), white: String(theme.misc.white) });
      // 화면 방향은 판을 만들 때 한 번만 정한다 (SPEC 2절).
      const portrait = window.innerHeight > window.innerWidth;
      const seed = Math.floor(Math.random() * 0x7fffffff);
      setSeed(seed);
      const board = createRandomGame(config, { seed, portrait, grid });
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: parent.current,
        backgroundColor: String(theme.misc.white),
        scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
        // 두 손가락 확대를 위해 마우스 외에 손가락 둘 이상을 받는다.
        input: { activePointers: 3 },
        scene: [new BoardScene({ config, theme, manifest, game: board, loads: prepared.loads })],
      });
    })().catch((e: unknown) => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      EventBus.off(HUD_EVENT, onHud);
      EventBus.off(REJECT_EVENT, onReject);
      game?.destroy(true);
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, [run]);

  const pick = (t: Tool) => {
    setTool(t);
    EventBus.emit(TOOL_EVENT, t);
  };

  // 새 판은 기본 도구인 도로로 시작한다.
  const restart = () => {
    setHud(null);
    setToast(null);
    setTool('road');
    setRun((r) => r + 1);
  };

  return (
    <div className="relative h-dvh w-full touch-none select-none overflow-hidden">
      <div ref={parent} className="absolute inset-0" />
      {hud && (
        <div
          className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium tabular-nums"
          style={{ color: colors?.ink }}
          aria-live="polite"
        >
          <span>점수 {hud.score}</span>
          <span>{hud.week}주</span>
          <span>도로 {hud.inventory.roads}</span>
          <span>다리 {hud.inventory.bridges}</span>
          <span>회전교차로 {hud.inventory.roundabouts}</span>
          <span>고가도로 {hud.inventory.overpasses}</span>
        </div>
      )}
      {colors && (
        <div
          role="toolbar"
          aria-label="도구"
          className="absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] mx-auto flex w-max gap-1 rounded-full border p-1 text-sm font-medium"
          style={{ borderColor: colors.ink, background: colors.white, color: colors.ink }}
        >
          {TOOLS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tool === t}
              onClick={() => pick(t)}
              className="min-h-11 rounded-full px-4 motion-safe:transition-colors"
              style={tool === t ? { background: colors.ink, color: colors.white } : undefined}
            >
              {TOOL_NAMES[t]}
            </button>
          ))}
        </div>
      )}
      <div
        aria-live="assertive"
        className="pointer-events-none absolute inset-x-0 bottom-20 flex justify-center text-sm font-medium"
      >
        {toast && colors && (
          <span
            key={toast.n}
            className="rounded-full px-4 py-2"
            style={{ background: colors.ink, color: colors.white }}
          >
            {toast.text}
          </span>
        )}
      </div>
      {DebugPanel && base && colors && (
        <DebugPanel base={base} edits={edits} seed={seed} colors={colors} onEdits={setEdits} onRestart={restart} />
      )}
      {error && (
        <p role="alert" className="absolute inset-x-0 top-1/2 text-center text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
