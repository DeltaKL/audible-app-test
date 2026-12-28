// Small pieces of text for the screens.

export const kmh = (metresPerSecond) => `${Math.round(metresPerSecond * 3.6)} km/h`;
export const minutes = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Date and time of an exit, in the time zone of the jump itself. Null if unknown. */
export function when({ utc, offsetMinutes }, nowUtc = Date.now() / 1000) {
  if (utc === null) return null;
  const local = new Date((utc + offsetMinutes * 60) * 1000);
  const thisYear = local.getUTCFullYear() === new Date(nowUtc * 1000).getUTCFullYear();
  return local.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }), hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
  });
}
