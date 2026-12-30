import { describe, expect, it } from 'vitest';
import type { Command, CommandResult } from '@mileage/rules';
import { rejectText, runAll } from './reasons';

const link = (x: number): Command => ({ type: 'link', from: [x, 0], to: [x + 1, 0] });
const erase = (x: number): Command => ({ type: 'erase', at: [x, 0] });

describe('거절 이유', () => {
  it('같은 이유도 명령에 따라 다르게 말한다', () => {
    expect(rejectText('link', 'occupied')).not.toBe(rejectText('roundabout', 'occupied'));
    expect(rejectText('link', 'no-roads')).toBe('도로가 모자랍니다');
  });

  it('입력 쪽에서 생긴 거절은 알리지 않는다', () => {
    expect(rejectText('link', 'not-adjacent')).toBeNull();
    expect(rejectText('link', 'player')).toBeNull();
  });

  it('도로는 처음 거절에서 멈추고 그 이유를 알린다', () => {
    const sent: Command[] = [];
    const results: CommandResult[] = [{ ok: true }, { ok: false, reason: 'no-roads' }, { ok: true }];
    const text = runAll([link(0), link(1), link(2)], (c) => {
      sent.push(c);
      return results[sent.length - 1];
    });
    expect(text).toBe('도로가 모자랍니다');
    expect(sent.length).toBe(2);
  });

  it('지우기는 하나라도 지웠으면 빈 칸을 알리지 않는다', () => {
    const some = runAll([erase(0), erase(1)], (c) => (c.type === 'erase' && c.at[0] === 0 ? { ok: true } : { ok: false, reason: 'nothing' }));
    expect(some).toBeNull();
    const none = runAll([erase(0), erase(1)], () => ({ ok: false, reason: 'nothing' }));
    expect(none).toBe('지울 것이 없습니다');
  });
});
