'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import * as Phaser from 'phaser';
import { createRandomGame, type Bundle } from '@mileage/rules';
import { assetLoads, tintSvg, type Load, type Theme } from './assets';
import type { GameData } from './Board';
import { BoardScene } from './BoardScene';
import { applyEdits, readEdits, type Edits, type Json } from './debugConfig';
import { loadEditsRaw } from './debugStorage';
import { CHOOSE_EVENT, EventBus, HUD_EVENT, PAUSE_EVENT, REJECT_EVENT, TOOL_EVENT, type Hud } from './EventBus';
import { bundleItems } from './flow';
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

const ITEM_NAMES: Record<keyof Bundle, string> = {
  roads: '도로',
  bridges: '다리',
  roundabouts: '회전교차로',
  overpasses: '고가도로',
};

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

type Colors = { ink: string; white: string };

// 판 위를 덮는 창. 뒤의 판에는 입력이 가지 않는다.
function Dialog({ title, colors, children }: { title: string; colors: Colors; children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-4">
      <div className="absolute inset-0 opacity-40" style={{ background: colors.ink }} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex w-full max-w-sm flex-col gap-4 rounded-2xl border p-6"
        style={{ borderColor: colors.ink, background: colors.white, color: colors.ink }}
      >
        <h2 className="text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function Button({ colors, primary, onClick, children }: { colors: Colors; primary?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      autoFocus={primary}
      onClick={onClick}
      className="min-h-11 rounded-full border px-4 font-medium motion-safe:transition-transform motion-safe:active:scale-95"
      style={primary ? { borderColor: colors.ink, background: colors.ink, color: colors.white } : { borderColor: colors.ink }}
    >
      {children}
    </button>
  );
}

type Props = {
  data: GameData;
  seed: number;
  best: number;
  // 판이 끝났을 때 한 번 부른다. 최고 점수를 저장한다.
  onOver: (score: number) => void;
  onRestart: () => void;
  onQuit: () => void;
};

export default function PhaserGame({ data, seed, best, onOver, onRestart, onQuit }: Props) {
  const parent = useRef<HTMLDivElement>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('road');
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [halted, setHalted] = useState(false);
  const colors: Colors = { ink: String(data.theme.misc.ink), white: String(data.theme.misc.white) };
  const over = hud?.over ?? false;
  const single = (hud?.mode ?? 'single') === 'single';
  // 파일의 설정과 디버그 패널에서 고친 값. 판마다 이 컴포넌트를 새로 만들므로,
  // 고친 값은 판을 만들 때 한 번 읽어 다음 판부터 적용된다 (SPEC 12절).
  const base = data.config as unknown as Json;
  const [edits, setEdits] = useState<Edits>(() => (DEBUG ? readEdits(loadEditsRaw(), base) : {}));
  const [config] = useState(() => applyEdits(data.config, edits));

  useEffect(() => {
    let game: Phaser.Game | null = null;
    let urls: string[] = [];
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    let reported = false;
    const onHud = (h: Hud) => {
      setHud(h);
      if (h.over && !reported) {
        reported = true;
        onOver(h.score);
      }
    };
    const onReject = (text: string) => {
      n += 1;
      setToast({ text, n });
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), TOAST_MS);
    };
    EventBus.on(HUD_EVENT, onHud);
    EventBus.on(REJECT_EVENT, onReject);

    (async () => {
      const { theme, manifest, grid } = data;
      const prepared = await prepare(assetLoads(manifest, theme, `${DATA}assets/`), theme);
      urls = prepared.urls;
      if (cancelled || !parent.current) return;
      // 화면 방향은 판을 만들 때 한 번만 정한다 (SPEC 2절).
      const portrait = window.innerHeight > window.innerWidth;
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
  }, [data, config, seed, onOver]);

  // 판은 이 값을 따라 시간을 멈춘다.
  useEffect(() => {
    EventBus.emit(PAUSE_EVENT, halted && !over);
  }, [halted, over]);

  // Esc로 멈추고 다시 이어 간다. 싱글은 화면이 가려지면 스스로 멈춘다 (SPEC 11절).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || over) return;
      e.preventDefault();
      setHalted((h) => !h);
    };
    const onVisible = () => {
      if (document.hidden && single && !over) setHalted(true);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [over, single]);

  const pick = (t: Tool) => {
    setTool(t);
    EventBus.emit(TOOL_EVENT, t);
  };

  const choice = !over && hud?.choice ? hud.choice : null;

  return (
    <div className="relative h-dvh w-full touch-none select-none overflow-hidden">
      <div ref={parent} className="absolute inset-0" />
      {hud && (
        <div
          className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-x-4 gap-y-1 pr-28 text-sm font-medium tabular-nums"
          style={{ color: colors.ink }}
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
      {hud && !over && (
        <button
          type="button"
          aria-label="일시정지"
          aria-pressed={halted}
          onClick={() => setHalted(true)}
          className="absolute right-3 top-2 min-h-11 rounded-full border px-4 text-sm font-medium"
          style={{ borderColor: colors.ink, background: colors.white, color: colors.ink }}
        >
          일시정지
        </button>
      )}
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
      <div
        aria-live="assertive"
        className="pointer-events-none absolute inset-x-0 bottom-20 flex justify-center text-sm font-medium"
      >
        {toast && (
          <span key={toast.n} className="rounded-full px-4 py-2" style={{ background: colors.ink, color: colors.white }}>
            {toast.text}
          </span>
        )}
      </div>

      {choice && !halted && (
        <Dialog title={`${hud?.week ?? ''}주 자원 고르기`} colors={colors}>
          <div className="grid grid-cols-2 gap-3">
            {choice.map((name, i) => (
              <button
                key={name}
                type="button"
                autoFocus={i === 0}
                onClick={() => EventBus.emit(CHOOSE_EVENT, i)}
                className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-xl border p-3 text-sm font-medium tabular-nums motion-safe:transition-transform motion-safe:active:scale-95"
                style={{ borderColor: colors.ink }}
              >
                {bundleItems(config.bundles[name] ?? {}).map((item) => (
                  <span key={item.key}>
                    {ITEM_NAMES[item.key]} +{item.count}
                  </span>
                ))}
              </button>
            ))}
          </div>
        </Dialog>
      )}

      {halted && !over && (
        <Dialog title="일시정지" colors={colors}>
          <Button colors={colors} primary onClick={() => setHalted(false)}>
            계속하기
          </Button>
          <Button colors={colors} onClick={onRestart}>
            다시 하기
          </Button>
          <Button colors={colors} onClick={onQuit}>
            시작 화면으로
          </Button>
        </Dialog>
      )}

      {over && hud && (
        <Dialog title="게임 오버" colors={colors}>
          <dl className="grid grid-cols-2 gap-y-1 text-sm tabular-nums">
            <dt>점수</dt>
            <dd className="text-right font-semibold">{hud.score}</dd>
            <dt>버틴 주</dt>
            <dd className="text-right font-semibold">{hud.week}주</dd>
            <dt>최고 점수</dt>
            <dd className="text-right font-semibold">{best}</dd>
          </dl>
          <Button colors={colors} primary onClick={onRestart}>
            다시 하기
          </Button>
        </Dialog>
      )}

      {DebugPanel && (
        <DebugPanel base={base} edits={edits} seed={seed} colors={colors} onEdits={setEdits} onRestart={onRestart} />
      )}
      {error && (
        <p role="alert" className="absolute inset-x-0 top-1/2 text-center text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
