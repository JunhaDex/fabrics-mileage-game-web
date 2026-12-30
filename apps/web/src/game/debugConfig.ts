// 디버그 패널의 순수 부분: 설정 구조에서 편집 칸을 만들고, 고친 값을 원래 구조로 되돌린다 (SPEC 12절).

export type Leaf = number | boolean | string | null;
export type Json = Leaf | Json[] | { [key: string]: Json };
export type Path = (string | number)[];

// null은 문자열이 들어갈 수 있는 빈 값으로 본다(예: map).
export type FieldKind = 'number' | 'boolean' | 'string' | 'null';

export type Field = {
  id: string;
  path: Path;
  kind: FieldKind;
  base: Leaf;
  value: Leaf;
  changed: boolean;
};

// 고친 값. 키는 Field.id, 값은 파일과 다른 값만 둔다.
export type Edits = Record<string, Leaf>;

export const STORAGE_KEY = 'mileage.debug.config';

export function fieldId(path: Path): string {
  return path.join('.');
}

function kindOf(v: Leaf): FieldKind {
  if (v === null) return 'null';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  return 'string';
}

// 칸의 종류에 맞는 값인가.
export function accepts(kind: FieldKind, v: unknown): v is Leaf {
  if (kind === 'number') return typeof v === 'number' && Number.isFinite(v);
  if (kind === 'boolean') return typeof v === 'boolean';
  if (kind === 'string') return typeof v === 'string';
  return v === null || typeof v === 'string';
}

// 파일 순서대로 모든 끝 값을 편집 칸으로 만든다. 항목을 고르지 않는다.
export function fieldsOf(base: Json, edits: Edits = {}): Field[] {
  const out: Field[] = [];
  const walk = (v: Json, path: Path) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]));
    else if (v !== null && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], [...path, k]);
    else {
      const id = fieldId(path);
      const kind = kindOf(v);
      const value = id in edits && accepts(kind, edits[id]) ? edits[id] : v;
      out.push({ id, path, kind, base: v, value, changed: value !== v });
    }
  };
  walk(base, []);
  return out;
}

// 입력 칸의 글자를 값으로 바꾼다. 숫자가 아니면 거절한다.
export function parseInput(kind: FieldKind, text: string): { ok: true; value: Leaf } | { ok: false } {
  if (kind === 'number') {
    const t = text.trim();
    const n = Number(t);
    return t !== '' && Number.isFinite(n) ? { ok: true, value: n } : { ok: false };
  }
  if (kind === 'boolean') return text === 'true' || text === 'false' ? { ok: true, value: text === 'true' } : { ok: false };
  if (kind === 'null') return { ok: true, value: text === '' ? null : text };
  return { ok: true, value: text };
}

// 칸 하나를 고친다. 파일의 값과 같아지면 고친 값에서 뺀다.
export function setEdit(edits: Edits, field: Field, value: Leaf): Edits {
  const next = { ...edits };
  if (value === field.base) delete next[field.id];
  else next[field.id] = value;
  return next;
}

// 초기화: 고친 값을 모두 버린다.
export function resetEdits(): Edits {
  return {};
}

// 고친 값을 파일과 같은 구조에 넣는다. 구조에 없거나 종류가 다른 값은 버린다.
export function applyEdits<T>(base: T, edits: Edits): T {
  const walk = (v: Json, path: Path): Json => {
    if (Array.isArray(v)) return v.map((x, i) => walk(x, [...path, i]));
    if (v !== null && typeof v === 'object') {
      const o: { [key: string]: Json } = {};
      for (const k of Object.keys(v)) o[k] = walk(v[k], [...path, k]);
      return o;
    }
    const id = fieldId(path);
    return id in edits && accepts(kindOf(v), edits[id]) ? edits[id] : v;
  };
  return walk(base as Json, []) as T;
}

// 브라우저에 남긴 글을 읽는다. 깨졌거나 지금 파일 구조와 맞지 않는 값은 버린다.
export function readEdits(raw: string | null, base: Json): Edits {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const src = parsed as Record<string, unknown>;
  let edits: Edits = {};
  for (const f of fieldsOf(base)) {
    const v = src[f.id];
    if (f.id in src && accepts(f.kind, v)) edits = setEdit(edits, f, v);
  }
  return edits;
}

// 내보내기: config.json과 같은 구조의 글.
export function exportText(base: Json, edits: Edits): string {
  return JSON.stringify(applyEdits(base, edits), null, 2) + '\n';
}
