// data/config.json의 모양. 규칙은 파일을 읽지 않고 이 객체를 인자로 받는다.

export type BuildingKind = 'small' | 'large' | 'double' | 'station';

export type BuildingSpec = { w: number; h: number; limit: number; rate: number; slots: number };

export type ModeRules = { pauseOnChoice: boolean; week: number; rateGrowth: number };

export type Rules = {
  single: ModeRules;
  multi: ModeRules;
  startRoads: number;
  startBridges: number;
  graceTime: number;
  recover: number;
  arrivalRelief: number;
  requestEvery: number;
  carsPerHouse: number;
  tripTime: number;
  spare: number;
  maxCrowd: number;
  loadTime: number;
  restTime: number;
  carSpeed: number;
  junctionSpeed: number;
  ringSpeed: number;
  overpassSpeed: number;
  trainSpeed: number;
  trainEvery: number;
  trainLength: number;
  gap: number;
  houseEvery: number;
  destEvery: number;
  typeWeeks: number[];
  levels: number[][];
  levelWeeks: number[];
  railChance: number;
  hillCount: number;
  step: number;
  yieldRelease: number;
  strandedTime: number;
  destSpeedup: number;
  growMix: Record<string, number>;
  houseRange: number[];
};

export type Bundle = { roads?: number; bridges?: number; overpasses?: number; roundabouts?: number };

export type Config = {
  rules: Rules;
  buildings: { [K in BuildingKind]: BuildingSpec };
  bundles: Record<string, Bundle>;
  map: string | null;
};
