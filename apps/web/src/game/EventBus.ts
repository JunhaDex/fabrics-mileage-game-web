import * as Phaser from 'phaser';

// React와 Phaser 사이의 신호는 이 버스 하나로 주고받는다.
export const EventBus = new Phaser.Events.EventEmitter();

export type Hud = {
  mode: 'single' | 'multi';
  score: number;
  week: number;
  // 고를 묶음이 남아 규칙이 시간을 멈췄는지.
  paused: boolean;
  over: boolean;
  // 이번 주에 고를 묶음 이름. 고를 것이 없으면 null.
  choice: string[] | null;
  inventory: { roads: number; bridges: number; roundabouts: number; overpasses: number };
};

export const HUD_EVENT = 'hud';
// React가 판의 일시정지를 켜고 끈다. 값은 boolean.
export const PAUSE_EVENT = 'pause';
// React가 고른 묶음의 순번을 판에 알린다. 판은 choose 명령으로 보낸다.
export const CHOOSE_EVENT = 'choose';
// React가 고른 도구를 판에 알린다. 값은 reasons.ts의 Tool.
export const TOOL_EVENT = 'tool';
// 판이 거절된 이유의 짧은 문장을 React에 알린다.
export const REJECT_EVENT = 'reject';
