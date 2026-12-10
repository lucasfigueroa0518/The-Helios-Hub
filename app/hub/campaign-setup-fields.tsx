'use client';

import { Input } from '@/components/ui/parts';
import { Segmented } from '@/components/ui/Segmented';
import { shareOfCapacity } from '@/lib/inboxes/capacity';
import { formatNyDateLabel } from '@/lib/drafting/send-queue-schedule';

export function ChoiceCards<T extends string>({
  legend,
  value,
  onChange,
  options,
}: {
  legend: string;
  value: T;
  onChange: (value: T) => void;
  options: Array<{ id: T; title: string; detail: string }>;
}) {
  return (
    <fieldset className="ox-choice">
      <legend className="hx-field__label ox-choice__legend">{legend}</legend>
      <div className="ox-choice__grid">
        {options.map((option) => {
          const on = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              className="ox-choice__card"
              aria-pressed={on}
              onClick={() => onChange(option.id)}
            >
              <strong>{option.title}</strong>
              <span>{option.detail}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

const SHARE_PRESETS = ['25', '50', '75', '100'] as const;

/** Built from hx parts only: it also renders on /campaigns/[id], which does not load the Outreach Hub CSS. */
export function CapacityShareField({
  pct,
  onChange,
  days,
}: {
  pct: number;
  onChange: (pct: number) => void;
  /** This sender's campaign caps, today first. */
  days?: Array<{ date: string; cap: number }>;
}) {
  const today = days?.[0];
  const todayCap = today?.cap ?? null;
  const todayShare = todayCap == null ? null : shareOfCapacity(todayCap, pct);
  const weekShare = days?.reduce((sum, day) => sum + shareOfCapacity(day.cap, pct), 0) ?? null;
  const next = days?.find((day) => day.cap > 0);

  let readout = 'Each day this campaign sends this share of the sender’s live inbox capacity. The number moves as mailboxes ramp.';
  if (todayCap != null && todayShare != null && weekShare != null) {
    readout = todayCap > 0
      ? `About ${todayShare} new ${todayShare === 1 ? 'email' : 'emails'} today, out of ${todayCap} this sender can send. ${weekShare} across the next 7 days.`
      : next
        ? `0 campaign emails today. On ${formatNyDateLabel(next.date)} this share is about ${shareOfCapacity(next.cap, pct)} of ${next.cap}. ${weekShare} across the next 7 days.`
        : 'This sender has no campaign capacity in the next 7 days. Warming mailboxes are not sending yet.';
  }

  return (
    <div className="hx-field">
      <span className="hx-field__label">Daily volume</span>
      <div>
        <Segmented
          label="Share of inbox capacity"
          value={String(pct)}
          onChange={(preset) => onChange(Number(preset))}
          options={SHARE_PRESETS.map((preset) => ({ value: preset, label: `${preset}%` }))}
        />
      </div>
      <label className="hx-field ox-cap__pct">
        <span className="hx-field__label">Percent</span>
        <Input
          inputMode="numeric"
          value={String(pct)}
          onChange={(event) => {
            const next = Number.parseInt(event.target.value.replace(/[^\d]/g, ''), 10);
            if (!Number.isFinite(next)) {
              onChange(1);
              return;
            }
            onChange(Math.max(1, Math.min(100, next)));
          }}
        />
      </label>
      <span className="hx-field__hint">{readout}</span>
    </div>
  );
}
