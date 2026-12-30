'use client';

import { useState } from 'react';
import { exportText, fieldsOf, parseInput, resetEdits, setEdit, type Edits, type Field, type Json } from './debugConfig';
import { saveEdits } from './debugStorage';

type Props = {
  base: Json;
  edits: Edits;
  seed: number | null;
  colors: { ink: string; white: string };
  onEdits: (e: Edits) => void;
  onRestart: () => void;
};

function download(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'config.json';
  a.click();
  URL.revokeObjectURL(url);
}

// 개발 도구 패널 (SPEC 12절). 고친 값은 다음 판부터 적용한다.
export default function DebugPanel({ base, edits, seed, colors, onEdits, onRestart }: Props) {
  const [open, setOpen] = useState(false);
  // 숫자 칸에 쓰는 중인 글자. 숫자가 아니면 여기에만 남고 저장하지 않는다.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const fields = fieldsOf(base, edits);
  const changed = fields.filter((f) => f.changed).length;

  const update = (e: Edits) => {
    saveEdits(e);
    onEdits(e);
  };

  const onText = (f: Field, text: string) => {
    setDrafts((d) => ({ ...d, [f.id]: text }));
    const r = parseInput(f.kind, text);
    if (r.ok) update(setEdit(edits, f, r.value));
  };

  const reset = () => {
    setDrafts({});
    update(resetEdits());
  };

  const button = 'min-h-9 rounded border px-2';
  const style = { borderColor: colors.ink, background: colors.white, color: colors.ink };

  return (
    <div className="absolute right-3 top-16 z-10 flex max-h-[calc(100dvh-10rem)] w-72 max-w-[calc(100vw-1.5rem)] flex-col rounded border text-xs" style={style}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-9 items-center justify-between px-2 font-medium">
        <span>디버그</span>
        <span className="tabular-nums">시작 번호 {seed ?? '-'}</span>
      </button>
      {open && (
        <>
          <div className="flex flex-wrap gap-1 border-t px-2 py-2" style={{ borderColor: colors.ink }}>
            <button type="button" className={button} style={style} onClick={onRestart}>
              다시 시작
            </button>
            <button type="button" className={button} style={style} onClick={reset} disabled={changed === 0}>
              초기화
            </button>
            <button type="button" className={button} style={style} onClick={() => download(exportText(base, edits))}>
              내보내기
            </button>
            <span className="self-center opacity-70">고친 칸 {changed} · 다음 판부터 적용</span>
          </div>
          <div className="overflow-y-auto border-t px-2 py-1" style={{ borderColor: colors.ink }}>
            {fields.map((f) => {
              const label = f.path.join('.');
              const inputId = `debug-${f.id}`;
              return (
                <div key={f.id} className="flex items-center justify-between gap-2 py-0.5">
                  <label htmlFor={inputId} className={`truncate ${f.changed ? 'font-bold' : ''}`} title={label}>
                    {label}
                  </label>
                  {f.kind === 'boolean' ? (
                    <input id={inputId} type="checkbox" checked={f.value === true} onChange={(e) => update(setEdit(edits, f, e.target.checked))} />
                  ) : (
                    <input
                      id={inputId}
                      type={f.kind === 'number' ? 'number' : 'text'}
                      step="any"
                      value={drafts[f.id] ?? (f.value === null ? '' : String(f.value))}
                      placeholder={f.kind === 'null' ? 'null' : undefined}
                      aria-invalid={f.kind === 'number' && drafts[f.id] !== undefined && !parseInput(f.kind, drafts[f.id]).ok}
                      onChange={(e) => onText(f, e.target.value)}
                      onBlur={() =>
                        setDrafts((d) => {
                          const n = { ...d };
                          delete n[f.id];
                          return n;
                        })
                      }
                      className="w-20 rounded border px-1 text-right tabular-nums aria-[invalid=true]:outline aria-[invalid=true]:outline-2"
                      style={{ borderColor: colors.ink }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
