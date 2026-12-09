'use client';

import { useState } from 'react';

import { Segmented } from '@/components/ui';

export function SegmentedDemo() {
  const [tab, setTab] = useState<'ideas' | 'made'>('ideas');
  const [range, setRange] = useState<'week' | 'month'>('week');
  const [nights, setNights] = useState<'14' | '30'>('14');
  return (
    <div className="ds-row" style={{ gap: 18 }}>
      <div className="ds-cell"><Segmented label="Pool" accent value={tab} onChange={setTab} options={[{ value: 'ideas', label: 'Ideas', count: 16 }, { value: 'made', label: 'Made', count: 6 }]} /><span className="ds-cap">Accent: where you are on a pool</span></div>
      <div className="ds-cell"><Segmented label="Range" value={range} onChange={setRange} options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} /><span className="ds-cap">Default</span></div>
      <div className="ds-cell"><Segmented label="Nights" value={nights} onChange={setNights} options={[{ value: '14', label: '14 nights' }, { value: '30', label: '30 nights' }]} /><span className="ds-cap">Default</span></div>
    </div>
  );
}
