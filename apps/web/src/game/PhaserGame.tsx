'use client';

import { useEffect, useRef, useState } from 'react';
import * as Phaser from 'phaser';
import { createRandomGame, type Config } from '@mileage/rules';
import { assetLoads, tintSvg, type Load, type Manifest, type Theme } from './assets';
import { BoardScene } from './BoardScene';
import { EventBus, HUD_EVENT, type Hud } from './EventBus';

const DATA = '/data/';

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
  const [ink, setInk] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let game: Phaser.Game | null = null;
    let urls: string[] = [];
    let cancelled = false;
    const onHud = (h: Hud) => setHud(h);
    EventBus.on(HUD_EVENT, onHud);

    (async () => {
      const [config, theme, manifest] = await Promise.all([
        json<Config>('config.json'),
        json<Theme>('theme.json'),
        json<Manifest>('assets/manifest.json'),
      ]);
      const grid = config.map ? (await json<{ grid: string[] }>(`maps/${config.map}.json`)).grid : undefined;
      const prepared = await prepare(assetLoads(manifest, theme, `${DATA}assets/`), theme);
      urls = prepared.urls;
      if (cancelled || !parent.current) return;
      setInk(String(theme.misc.ink));
      // 화면 방향은 판을 만들 때 한 번만 정한다 (SPEC 2절).
      const portrait = window.innerHeight > window.innerWidth;
      const seed = Math.floor(Math.random() * 0x7fffffff);
      const board = createRandomGame(config, { seed, portrait, grid });
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: parent.current,
        backgroundColor: String(theme.misc.white),
        scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
        scene: [new BoardScene({ config, theme, manifest, game: board, loads: prepared.loads })],
      });
    })().catch((e: unknown) => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    });

    return () => {
      cancelled = true;
      EventBus.off(HUD_EVENT, onHud);
      game?.destroy(true);
      for (const u of urls) URL.revokeObjectURL(u);
    };
  }, []);

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <div ref={parent} className="absolute inset-0" />
      {hud && (
        <div
          className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium tabular-nums"
          style={{ color: ink }}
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
      {error && (
        <p role="alert" className="absolute inset-x-0 top-1/2 text-center text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
