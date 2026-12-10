/** "Dec 4" from a YYYY-MM-DD date (UTC noon, so no timezone shift). Shared by the server page and the chart. */
export function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
