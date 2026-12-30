// 합격 시험 어댑터 (conformance/ADAPTER.md). 규칙의 공개 인터페이스만 부른다.
import {
  advance,
  command,
  createGame,
  createRandomGame,
  finished,
  linked,
  setWaiting,
  view,
  type Cell,
  type Command,
  type Config,
  type CreateOptions,
  type Game,
  type PlayerView,
} from '../src/index.ts';

let config: Config | null = null;

function need(): Config {
  if (!config) throw new Error('configure를 먼저 불러야 한다');
  return config;
}

export const adapter = {
  configure(c: Config): void {
    config = c;
  },
  // 고정 배치에서는 집, 건물, 사람이 저절로 생기지 않는다.
  create(o: CreateOptions): Game {
    return createGame(need(), { ...o, auto: false });
  },
  createRandom(o: { seed: number }): Game {
    return createRandomGame(need(), { seed: o.seed });
  },
  command(h: Game, player: number, message: Command): boolean {
    return command(h, player, message).ok;
  },
  run(h: Game, seconds: number): void {
    advance(h, seconds);
  },
  setWaiting(h: Game, player: number, building: number, count: number): void {
    setWaiting(h, player, building, count);
  },
  linked(h: Game, player: number, a: Cell, b: Cell): boolean {
    return linked(h, player, a, b);
  },
  view(h: Game, player: number): PlayerView {
    return view(h, player);
  },
  finished(h: Game): boolean {
    return finished(h);
  },
};
