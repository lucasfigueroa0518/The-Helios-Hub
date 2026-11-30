import type { ExpectedSlot } from '@/lib/social-hub/health/day/model';
import { runEvent, scheduleEvent, storyBuildEvent, storySlotEvent, type DayEvent } from '@/lib/social-hub/health/day/rules';
import type { Readiness } from '@/lib/social-hub/health/readiness';
import { addDays } from '@/lib/social-hub/time';
import { VERTICAL_IDS } from '@/lib/social-hub/verticals';

/**
 * A fixed fortnight for the Health preview and tests: today is Sun 2026-12-06, 3:00 PM New York. Text on Screen runs
 * clean every night; Morning Download posts until a day nobody approved; Field Notes skips on photos once; AI Events
 * posts Miami and is still waiting on Boston today. Built through the real rules, so the preview shows real text.
 */
export const DAY_FIXTURE_TODAY = '2026-12-06';
export const DAY_FIXTURE_NOW = new Date('2026-12-06T20:00:00Z');

const utc = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00Z`).toISOString(); // EST = UTC−5

export function previewDayHealth(): { events: DayEvent[]; expected: ExpectedSlot[]; readiness: Readiness[]; now: Date; today: string; publisher: 'worked' } {
  const now = DAY_FIXTURE_NOW;
  const events: DayEvent[] = [];
  const add = (e: DayEvent | null) => { if (e) events.push(e); };
  for (let i = 13; i >= 0; i--) {
    const day = addDays(DAY_FIXTURE_TODAY, -i);
    add(runEvent({ vertical: 'reels', day, at: utc(day, '06:00'), label: 'Night run', status: 'ok', stopReason: null, error: null }));
    add(storyBuildEvent({ vertical: 'stories', day, at: utc(day, '08:05'), label: 'Morning Download set', status: 'ready', error: null }));
    add(storySlotEvent({ vertical: 'stories', day, at: utc(day, '13:00'), label: 'Morning Download set', status: i === 2 ? 'ready' : 'published', error: null, publishedAt: utc(day, '13:04'), live: true }, now));
    if ([1, 4].includes(new Date(`${day}T12:00:00Z`).getUTCDay() % 7)) {
      add(runEvent({ vertical: 'field_notes', day, at: utc(day, '07:00'), label: 'Field Notes run', status: i === 5 ? 'skipped' : 'ok', stopReason: i === 5 ? 'photos-short: 3 photo(s) are ready and a post needs 5' : null, error: null }));
    }
  }
  add(runEvent({ vertical: 'ai_events', day: DAY_FIXTURE_TODAY, at: utc(DAY_FIXTURE_TODAY, '14:30'), label: 'AI Events run', status: 'ok', stopReason: null, error: null }));
  add(scheduleEvent({ vertical: 'ai_events', day: DAY_FIXTURE_TODAY, at: utc(DAY_FIXTURE_TODAY, '17:04'), label: 'post', status: 'published', error: null, publishedAt: utc(DAY_FIXTURE_TODAY, '17:04') }, now));
  add(scheduleEvent({ vertical: 'ai_events', day: DAY_FIXTURE_TODAY, at: utc(DAY_FIXTURE_TODAY, '19:35'), label: 'post', status: 'scheduled', error: null, publishedAt: null }, now));
  const readiness: Readiness[] = VERTICAL_IDS.map((vertical) => ({ vertical, approved: 9, rejected: 1, rate: 0.9 }));
  return { events, expected: [], readiness, now, today: DAY_FIXTURE_TODAY, publisher: 'worked' };
}
