/** A calendar day as 2026-12-26. Always the local day: a journal follows the wall clock. */
export type DateText = string;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export const toDate = (d: Date): DateText =>
  `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const parts = (date: DateText) => date.split('-').map(Number) as [number, number, number];
const local = (date: DateText) => {
  const [y, m, d] = parts(date);
  return new Date(y, m - 1, d);
};

export const daysBefore = (date: DateText, days: number): DateText => {
  const [y, m, d] = parts(date);
  return toDate(new Date(y, m - 1, d - days));
};

export const isDate = (text: string): boolean =>
  /^\d{4}-\d\d-\d\d$/.test(text) && toDate(local(text)) === text;

const format = (date: DateText, options: Intl.DateTimeFormatOptions) =>
  local(date).toLocaleDateString('en-GB', options);

export const weekday = (date: DateText) => format(date, { weekday: 'long' });

export const longDate = (date: DateText, today: DateText): string =>
  date === today
    ? `Today, ${format(date, { day: 'numeric', month: 'long' })}`
    : `${weekday(date)}, ${format(date, { day: 'numeric', month: 'long', year: 'numeric' })}`;

export const shortDate = (date: DateText, today: DateText): string => {
  if (date === today) return 'Today';
  const thisYear = date.slice(0, 4) === today.slice(0, 4);
  // Not month: 'short', which gives "Sept" in British English.
  const month = format(date, { month: 'long' }).slice(0, 3);
  const [year, , day] = parts(date);
  return thisYear ? `${day} ${month}` : `${day} ${month} ${year}`;
};
