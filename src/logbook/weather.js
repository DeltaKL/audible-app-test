// The weather of a jump, from Open-Meteo (https://open-meteo.com/en/docs).
// It gets the place, to about a kilometre, and the day. Nothing else.
//
// Free for private use only. Show the source: the data is CC BY 4.0.

const RECENT = 'https://api.open-meteo.com/v1/forecast'; // up to about 3 months back
const OLDER = 'https://historical-forecast-api.open-meteo.com/v1/forecast'; // from 2022
const FIRST = Date.UTC(2022, 0, 1) / 1000;
const FIELDS = {
  wind: 'wind_speed_10m', gusts: 'wind_gusts_10m', direction: 'wind_direction_10m', temperature: 'temperature_2m', clouds: 'cloud_cover',
};

/** Address to ask, or null if there is no weather that old. */
export function weatherUrl({ lat, lon, hour }, now = Date.now()) {
  if (hour < FIRST) return null;
  const day = new Date(hour * 1000).toISOString().slice(0, 10);
  const recent = now / 1000 - hour < 85 * 86400;
  const query = new URLSearchParams({
    latitude: lat, longitude: lon, hourly: Object.values(FIELDS).join(','), wind_speed_unit: 'kmh', timeformat: 'unixtime', timezone: 'GMT', start_date: day, end_date: day,
  });
  return `${recent ? RECENT : OLDER}?${query}`;
}

/** The weather of that hour, or null if the answer does not have it. */
export function readWeather(answer, { lat, lon, hour }) {
  const at = answer?.hourly?.time?.indexOf(hour) ?? -1;
  if (at < 0) return null;
  const values = {};
  for (const [key, field] of Object.entries(FIELDS)) {
    const value = answer.hourly[field]?.[at];
    values[key] = Number.isFinite(value) ? Math.round(value) : null;
  }
  return values.wind === null && values.temperature === null ? null : { lat, lon, hour, ...values };
}

/**
 * Looks up what is missing, a few at a time. Stops without a word when there
 * is no internet: it is tried again later. `skip` remembers what has no answer.
 */
export async function lookUpWeather(jumps, { save, skip, get = fetch, now = Date.now, atMost = 20 }) {
  let found = 0;
  for (const jump of jumps.filter((j) => j.weatherFor && !j.weather && !skip.has(j.id + j.weatherFor.hour)).slice(0, atMost)) {
    const url = weatherUrl(jump.weatherFor, now());
    let weather = null;
    if (url) {
      let answer;
      try {
        const response = await get(url, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer', credentials: 'omit' });
        if (response.status === 429 || response.status >= 500) return found; // too busy: later
        answer = await response.json();
      } catch {
        return found;
      }
      weather = readWeather(answer, jump.weatherFor);
    }
    if (weather) {
      await save(jump.id, weather);
      found++;
    } else skip.add(jump.id + jump.weatherFor.hour);
  }
  return found;
}
