'use client';

import type { DaySpend } from '@/lib/content-type/day-spend';

/** Today's spend for a Make it card (GET /api/content-type/day-spend). Read when the card opens, never on page load. */
export async function fetchDaySpend(type: string, signal?: AbortSignal): Promise<DaySpend | null> {
  const response = await fetch(`/api/content-type/day-spend?type=${encodeURIComponent(type)}`, { signal });
  if (!response.ok) return null;
  const body = (await response.json()) as { spend?: DaySpend | null };
  return body.spend ?? null;
}
