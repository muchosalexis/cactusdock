import { config } from './config.js';

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: config.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function localDay(now = new Date()) {
  const values = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: [values.year, values.month, values.day].join('-'), midnight: values.hour === '00' };
}

export function dailyDate(name) {
  return /^daily-(\d{4}-\d{2}-\d{2})(?:--|$)/.exec(name)?.[1];
}

// Both storage providers return newest first. Count calendar dates, not 24-hour periods.
export function expiredBackups(backups, today = localDay().date) {
  const cutoff = new Date(today + 'T00:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() - 6);
  const first = cutoff.toISOString().slice(0, 10);
  const seen = new Set();
  let regular = 0;
  return backups.filter(({ daily }) => {
    if (!daily) return ++regular > 5;
    if (daily < first || seen.has(daily)) return true;
    seen.add(daily);
    return false;
  });
}
