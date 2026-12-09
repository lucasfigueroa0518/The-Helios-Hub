'use client';

import clsx from 'clsx';

/** Segmented control (track). The accent variant is for the one place a screen marks "where you are" in orange. */
export function Segmented<V extends string>({ options, value, onChange, accent, label }: {
  options: Array<{ value: V; label: string; count?: number }>;
  value: V;
  onChange: (v: V) => void;
  accent?: boolean;
  label: string;
}) {
  return (
    <div className={clsx('hx-seg', accent && 'hx-seg--accent')} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="hx-seg__opt" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count != null ? <span className="hx-seg__n">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
