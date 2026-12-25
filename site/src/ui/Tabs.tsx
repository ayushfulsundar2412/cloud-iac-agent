import { useRef, type KeyboardEvent } from "react";

export interface TabItem {
  id: string;
  label: string;
}

interface Props {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  idPrefix?: string;
}

/** Tabs with arrow-key, Home and End support. The caller renders the panel with id `${idPrefix}-panel-${id}`. */
export function Tabs({ items, value, onChange, label, idPrefix = "tabs" }: Props) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (to: number) => {
    const i = (to + items.length) % items.length;
    const item = items[i];
    if (!item) return;
    onChange(item.id);
    refs.current[i]?.focus();
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key === "ArrowRight") move(i + 1);
    else if (e.key === "ArrowLeft") move(i - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(items.length - 1);
    else return;
    e.preventDefault();
  };
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap border-b border-line/40">
      {items.map((t, i) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => { refs.current[i] = el; }}
            role="tab"
            id={`${idPrefix}-tab-${t.id}`}
            aria-selected={on}
            aria-controls={`${idPrefix}-panel-${t.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`-mb-px border border-b-0 px-4 py-2 font-mono text-xs font-bold uppercase tracking-[0.18em] transition-colors ${
              on ? "border-line/60 bg-sheet text-paper" : "border-transparent text-line hover:text-paper"
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
