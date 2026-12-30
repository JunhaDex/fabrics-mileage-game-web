import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyEdits, exportText, fieldsOf, parseInput, readEdits, resetEdits, setEdit, type Json } from './debugConfig';

const config = JSON.parse(readFileSync(new URL('../../../../data/config.json', import.meta.url), 'utf8')) as Json;

const sample: Json = {
  rules: { single: { pause: true, week: 30 }, levels: [[15, 10], [18, 12]] },
  map: null,
  name: 'a',
};

describe('편집 칸 목록', () => {
  it('파일 순서대로 모든 끝 값을 항목 이름 그대로 만든다', () => {
    const f = fieldsOf(sample);
    expect(f.map((x) => x.id)).toEqual(['rules.single.pause', 'rules.single.week', 'rules.levels.0.0', 'rules.levels.0.1', 'rules.levels.1.0', 'rules.levels.1.1', 'map', 'name']);
    expect(f.map((x) => x.kind)).toEqual(['boolean', 'number', 'number', 'number', 'number', 'number', 'null', 'string']);
    expect(f.every((x) => !x.changed)).toBe(true);
  });

  it('config.json의 모든 값을 칸으로 만든다', () => {
    const f = fieldsOf(config);
    const count = (v: Json): number =>
      Array.isArray(v) ? v.reduce<number>((n, x) => n + count(x), 0) : v !== null && typeof v === 'object' ? Object.values(v).reduce<number>((n, x) => n + count(x), 0) : 1;
    expect(f.length).toBe(count(config));
    expect(f.some((x) => x.id === 'rules.single.pauseOnChoice' && x.kind === 'boolean')).toBe(true);
    expect(f.some((x) => x.id === 'rules.growMix.small' && x.kind === 'number')).toBe(true);
  });

  it('고친 값을 보여 주고 표시한다', () => {
    const f = fieldsOf(sample, { 'rules.single.week': 12 });
    const week = f.find((x) => x.id === 'rules.single.week')!;
    expect(week.value).toBe(12);
    expect(week.base).toBe(30);
    expect(week.changed).toBe(true);
  });
});

describe('입력 읽기', () => {
  it('숫자가 아니면 거절한다', () => {
    expect(parseInput('number', '1.5')).toEqual({ ok: true, value: 1.5 });
    expect(parseInput('number', '')).toEqual({ ok: false });
    expect(parseInput('number', 'x')).toEqual({ ok: false });
    expect(parseInput('boolean', 'false')).toEqual({ ok: true, value: false });
    expect(parseInput('null', '')).toEqual({ ok: true, value: null });
    expect(parseInput('null', 'river')).toEqual({ ok: true, value: 'river' });
  });
});

describe('원래 구조로 되돌리기', () => {
  it('고친 값을 같은 구조에 넣고 원본은 바꾸지 않는다', () => {
    const before = JSON.stringify(sample);
    const out = applyEdits(sample, { 'rules.single.pause': false, 'rules.levels.1.0': 20, map: 'river' });
    expect(out).toEqual({ rules: { single: { pause: false, week: 30 }, levels: [[15, 10], [20, 12]] }, map: 'river', name: 'a' });
    expect(Array.isArray((out as { rules: { levels: unknown } }).rules.levels)).toBe(true);
    expect(JSON.stringify(sample)).toBe(before);
  });

  it('구조에 없거나 종류가 다른 값은 버린다', () => {
    expect(applyEdits(sample, { 'rules.single.week': 'x', 'rules.nope': 1, 'rules.single': 3 })).toEqual(sample);
  });

  it('내보내기는 config.json과 같은 구조다', () => {
    const out = JSON.parse(exportText(config, { 'rules.step': 0.1 }));
    expect(fieldsOf(out).map((x) => x.id)).toEqual(fieldsOf(config).map((x) => x.id));
    expect((out as { rules: { step: number } }).rules.step).toBe(0.1);
  });
});

describe('저장과 초기화', () => {
  it('파일의 값과 같아지면 고친 값에서 뺀다', () => {
    const week = fieldsOf(sample).find((x) => x.id === 'rules.single.week')!;
    const e = setEdit({}, week, 10);
    expect(e).toEqual({ 'rules.single.week': 10 });
    expect(setEdit(e, week, 30)).toEqual({});
  });

  it('저장한 글을 읽되 깨졌거나 맞지 않는 값은 버린다', () => {
    expect(readEdits(JSON.stringify({ 'rules.single.week': 10, 'rules.single.pause': 1, gone: 2, name: 'a' }), sample)).toEqual({ 'rules.single.week': 10 });
    expect(readEdits('{', sample)).toEqual({});
    expect(readEdits(null, sample)).toEqual({});
    expect(readEdits('[1]', sample)).toEqual({});
  });

  it('초기화하면 파일의 값으로 돌아간다', () => {
    const edits = resetEdits();
    expect(edits).toEqual({});
    expect(applyEdits(config, edits)).toEqual(config);
    expect(fieldsOf(config, edits).every((x) => !x.changed)).toBe(true);
  });
});
