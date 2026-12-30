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
