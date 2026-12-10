/** The content types whose Make it is held to a daily dollar cap, so the Make it card can show today's spend. Client-safe. */
export const DAY_SPEND_TYPES = ['explainers', 'reel_ai_drama'] as const;
export type DaySpendType = (typeof DAY_SPEND_TYPES)[number];

export function hasDaySpend(type: string | null | undefined): type is DaySpendType {
  return (DAY_SPEND_TYPES as readonly string[]).includes(type ?? '');
}
