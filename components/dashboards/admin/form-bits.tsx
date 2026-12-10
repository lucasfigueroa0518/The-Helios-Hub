'use client';

import { useState } from 'react';

import { Segmented } from '@/components/ui/Segmented';

const STATUS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'COMPLETE', label: 'Complete' },
  { value: 'ARCHIVED', label: 'Archived' },
] as const;
type Status = (typeof STATUS)[number]['value'];

/** Project status as a track; posts the same `status` form value the old select did. */
export function StatusTrack({ defaultValue = 'ACTIVE' }: { defaultValue?: string }) {
  const [value, setValue] = useState<Status>((STATUS.find((s) => s.value === defaultValue)?.value ?? 'ACTIVE'));
  return (
    <div className="hx-field">
      <span className="hx-field__label">Status</span>
      <input type="hidden" name="status" value={value} />
      <Segmented label="Status" options={STATUS.map((s) => ({ ...s }))} value={value} onChange={setValue} />
    </div>
  );
}

/** A labelled on/off switch posting a checkbox, as before. */
export function SwitchRow({ name, title, note, defaultChecked }: { name: string; title: string; note: string; defaultChecked?: boolean }) {
  return (
    <div className="dbx-split">
      <div>
        <p className="dbx-split__title" id={`${name}-t`}>{title}</p>
        <p className="dbx-split__note">{note}</p>
      </div>
      <label className="dbx-switch">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} aria-labelledby={`${name}-t`} />
        <i aria-hidden="true" />
      </label>
    </div>
  );
}
