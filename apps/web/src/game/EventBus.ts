import * as Phaser from 'phaser';

// React와 Phaser 사이의 신호는 이 버스 하나로 주고받는다.
export const EventBus = new Phaser.Events.EventEmitter();

export type Hud = {
  score: number;
  week: number;
  paused: boolean;
  over: boolean;
  inventory: { roads: number; bridges: number; roundabouts: number; overpasses: number };
};

export const HUD_EVENT = 'hud';
// React가 고른 도구를 판에 알린다. 값은 reasons.ts의 Tool.
export const TOOL_EVENT = 'tool';
// 판이 거절된 이유의 짧은 문장을 React에 알린다.
export const REJECT_EVENT = 'reject';
