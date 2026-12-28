// Small pieces of text for the screens.

export const kmh = (metresPerSecond) => `${Math.round(metresPerSecond * 3.6)} km/h`;
export const minutes = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const km = (metres) => `${metres < 100000 ? (Math.floor(metres / 100) / 10).toLocaleString('en-GB') : Math.floor(metres / 1000).toLocaleString('en-GB')} km`;
export const hours = (s) => {
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60).toLocaleString('en-GB')} h ${m % 60} min`;
};
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Date and time of an exit, in the time zone of the jump itself. Null if unknown. */
export function when({ utc, offsetMinutes, dayOnly }, nowUtc = Date.now() / 1000) {
  if (utc === null) return null;
  const local = new Date((utc + offsetMinutes * 60) * 1000);
  const thisYear = local.getUTCFullYear() === new Date(nowUtc * 1000).getUTCFullYear();
  return local.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }), ...(dayOnly ? {} : { hour: '2-digit', minute: '2-digit' }), timeZone: 'UTC',
  });
}

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

export function weatherText({ wind, gusts, direction, temperature, clouds }) {
  const from = direction === null ? '' : ` from the ${WINDS[Math.round(direction / 45) % 8]}`;
  return [
    wind !== null && `Wind ${wind} km/h${from}`,
    gusts !== null && `gusts ${gusts} km/h`,
    temperature !== null && `${temperature} °C`,
    clouds !== null && `clouds ${clouds}%`,
  ].filter(Boolean).join(', ');
}
