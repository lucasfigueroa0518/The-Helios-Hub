import { explainersDb } from '@/lib/explainers/connection';
import { nyDate, spendForDay } from '@/lib/explainers/repository';
import { loadSettings as loadExplainersSettings } from '@/lib/explainers/settings';
import type { PageVertical } from '@/lib/content-type/config';
import { dramaSpendOn } from '@/lib/reel-ai-drama/requests';
import { loadSettings as loadDramaSettings } from '@/lib/reel-ai-drama/settings';

/** What a type has spent today (New York day) against its daily spend cap, for the Make it card's spend line. */
export type DaySpend = { spentUsd: number; capUsd: number };

/**
 * Today's spend and daily cap for the types whose Make it is held to a daily dollar cap: Explainers and AI Drama.
 * Read with the same functions the caps are enforced with (requestRender, the drama night), so the line matches
 * what will stop a render. Other types have no daily dollar cap on Make it (Field Notes caps each run): null.
 * Reads only; never throws, a failed read just drops the line.
 */
export async function readDaySpend(vertical: PageVertical, now: Date = new Date()): Promise<DaySpend | null> {
  if (vertical !== 'explainers' && vertical !== 'reel_ai_drama') return null;
  try {
    const db = await explainersDb();
    const day = nyDate(now);
    if (vertical === 'explainers') {
      const [settings, spentUsd] = await Promise.all([loadExplainersSettings(db), spendForDay(db, day)]);
      return { spentUsd, capUsd: settings.daily_spend_cap_usd };
    }
    const [settings, spentUsd] = await Promise.all([loadDramaSettings(db), dramaSpendOn(db, day)]);
    return { spentUsd, capUsd: settings.daily_spend_cap_usd };
  } catch {
    return null;
  }
}
