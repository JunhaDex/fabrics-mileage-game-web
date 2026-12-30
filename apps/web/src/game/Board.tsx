'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Config } from '@mileage/rules';
import type { Manifest, Theme } from './assets';
import { pickSeed, readBest, saveBest, type Store } from './flow';

// Phaser는 window를 쓰므로 클라이언트에서만 불러온다.
const PhaserGame = dynamic(() => import('./PhaserGame'), { ssr: false });

const DATA = '/data/';

export type GameData = { config: Config; theme: Theme; manifest: Manifest; grid: string[] | undefined };

async function json<T>(path: string): Promise<T> {
  const res = await fetch(DATA + path);
  if (!res.ok) throw new Error(`${path}를 읽지 못했다 (${res.status})`);
  return (await res.json()) as T;
}

async function loadData(): Promise<GameData> {
  const [config, theme, manifest] = await Promise.all([
    json<Config>('config.json'),
    json<Theme>('theme.json'),
    json<Manifest>('assets/manifest.json'),
  ]);
  const grid = config.map ? (await json<{ grid: string[] }>(`maps/${config.map}.json`)).grid : undefined;
  return { config, theme, manifest, grid };
}

// 개인 정보 보호 모드처럼 저장소에 손댈 수 없으면 null이다.
function store(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// 시작 화면, 판, 다시 하기를 잇는다 (SPEC 11절).
export default function Board() {
  const [data, setData] = useState<GameData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [best, setBest] = useState(0);
  // 판 하나마다 새 시작 번호와 새 Phaser 게임을 만든다. null이면 시작 화면이다.
  const [run, setRun] = useState<{ n: number; seed: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadData()
      .then((d) => {
        if (cancelled) return;
        // 저장소는 브라우저에만 있으므로 붙은 뒤에 읽는다.
        setBest(readBest(store()));
        setData(d);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 주소에 seed가 있으면 매 판 그 번호로, 없으면 판마다 새로 뽑는다.
  const start = useCallback(() => {
    setRun((r) => ({ n: (r?.n ?? 0) + 1, seed: pickSeed(window.location.search, Math.random) }));
  }, []);
  const quit = useCallback(() => setRun(null), []);
  const record = useCallback((score: number) => setBest(saveBest(store(), score)), []);

  if (error) {
    return (
      <p role="alert" className="flex h-dvh items-center justify-center text-sm">
        {error}
      </p>
    );
  }
  if (!data) return <div className="h-dvh" aria-busy="true" />;

  if (run) {
    return <PhaserGame key={run.n} data={data} seed={run.seed} best={best} onOver={record} onRestart={start} onQuit={quit} />;
  }

  const ink = String(data.theme.misc.ink);
  const white = String(data.theme.misc.white);
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-6" style={{ background: white, color: ink }}>
      <p className="text-sm font-medium tabular-nums">최고 점수 {best}</p>
      <button
        type="button"
        autoFocus
        onClick={start}
        className="min-h-12 rounded-full px-10 text-lg font-semibold motion-safe:transition-transform motion-safe:active:scale-95"
        style={{ background: ink, color: white }}
      >
        시작
      </button>
    </div>
  );
}
