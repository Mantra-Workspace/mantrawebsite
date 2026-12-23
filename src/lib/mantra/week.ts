/** The last full week, Monday to Sunday in UTC: its first day, and the moment it ended. */
export function lastWeek(now = Date.now()) {
  const d = new Date(now);
  const monday = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() - ((d.getUTCDay() + 6) % 7),
  );
  return { week: new Date(monday - 7 * 86400000).toISOString().slice(0, 10), end: monday };
}
