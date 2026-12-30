// 규칙이 거절한 이유를 짧은 문장으로 바꾼다 (SPEC 8절). 같은 이유도 명령에 따라 말이 다르다.
import type { Command, CommandResult } from '@mileage/rules';

export type Tool = 'road' | 'erase' | 'roundabout' | 'overpass';
export const TOOLS: Tool[] = ['road', 'erase', 'roundabout', 'overpass'];

type Reason = Extract<CommandResult, { ok: false }>['reason'];

const COMMON: Partial<Record<Reason, string>> = {
  bounds: '판 밖입니다',
  inactive: '아직 열리지 않은 곳입니다',
  hill: '산에는 놓을 수 없습니다',
  'rail-water': '철로나 물 위에는 놓을 수 없습니다',
  entrance: '입구는 바깥쪽 한 칸으로만 이어집니다',
  erasing: '지우는 중인 칸입니다',
  crossing: '비스듬한 도로끼리 엇갈릴 수 없습니다',
  'no-roads': '도로가 모자랍니다',
  'no-bridges': '다리가 모자랍니다',
  'bridge-shape': '다리는 곧게만 놓을 수 있습니다',
  'no-roundabouts': '회전교차로가 없습니다',
  'no-overpasses': '고가도로가 없습니다',
  'overpass-short': '고가도로가 너무 짧습니다',
  'overpass-direction': '고가도로는 가로, 세로, 대각선으로만 놓습니다',
  over: '게임이 끝났습니다',
};

const BY_COMMAND: Partial<Record<Command['type'], Partial<Record<Reason, string>>>> = {
  link: { occupied: '여기에는 도로를 놓을 수 없습니다', terrain: '이 땅에는 도로를 놓을 수 없습니다' },
  erase: { nothing: '지울 것이 없습니다' },
  roundabout: { occupied: '회전교차로를 놓을 자리가 비어 있지 않습니다', terrain: '회전교차로는 땅에만 놓습니다' },
  overpass: { occupied: '고가도로의 양 끝이 비어 있지 않습니다', terrain: '고가도로의 양 끝은 땅이어야 합니다', hill: '고가도로는 산을 넘지 못합니다' },
};

// 명령을 차례로 보내고 알릴 거절 하나를 돌려준다. 도로는 처음 거절에서 멈춘다.
// 지우기는 지나간 칸을 모두 보내고, 하나도 지우지 못했을 때만 '지울 것이 없다'고 알린다.
export function runAll(cmds: Command[], exec: (c: Command) => CommandResult): string | null {
  let first: string | null = null;
  let erased = false;
  for (const c of cmds) {
    const r = exec(c);
    if (r.ok) {
      if (c.type === 'erase') erased = true;
      continue;
    }
    if (c.type === 'erase') {
      if (r.reason !== 'nothing') first ??= rejectText(c.type, r.reason);
      continue;
    }
    return rejectText(c.type, r.reason);
  }
  if (first) return first;
  if (!erased && cmds.length > 0 && cmds.every((c) => c.type === 'erase')) return rejectText('erase', 'nothing');
  return null;
}

// 보여 줄 말이 없으면 null. 이웃하지 않은 칸처럼 입력 쪽에서 생긴 거절은 알리지 않는다.
export function rejectText(type: Command['type'], reason: Reason): string | null {
  return BY_COMMAND[type]?.[reason] ?? COMMON[reason] ?? null;
}
