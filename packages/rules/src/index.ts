// 화면, 시계, 네트워크를 모르는 순수 규칙 (SPEC.md 10절).
// Node가 타입만 지우고 바로 실행할 수 있도록 지울 수 있는 문법만 쓴다.
export type { BuildingKind, BuildingSpec, Bundle, Config, ModeRules, Rules } from './config.ts';
export type { Cell, Grid, Rect, Terrain } from './grid.ts';
export { activeRect, generateMap, gridRows, parseGrid } from './grid.ts';
export type { Entrance, Site } from './layout.ts';
export { siteEntrances } from './layout.ts';
export type { Building, House, Inventory, Overpass, Reject, Roundabout } from './board.ts';
export { canPlaceHouse, canPlaceSite } from './board.ts';
export type { BuildingView, Command, CommandResult, CreateOptions, Game, Mode, PlayerView, RandomOptions, SiteInput, Snapshot } from './game.ts';
export type { CarState, CarView, TrainView } from './traffic.ts';
export {
  activeArea,
  advance,
  command,
  createGame,
  createRandomGame,
  finished,
  gameTime,
  linked,
  paused,
  setWaiting,
  snapshot,
  view,
  weekIndex,
} from './game.ts';
