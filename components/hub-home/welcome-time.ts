const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
const MONTH_DATE = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' });
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

/** "The day is Sunday, August 23. It is 3:54 PM" (Intl, so date-fns stays off Home). */
export function formatWelcomeDateTime(date: Date): string {
  return `The day is ${DAY.format(date)}, ${MONTH_DATE.format(date)}. It is ${TIME.format(date).replace(/ /g, ' ')}`;
}
