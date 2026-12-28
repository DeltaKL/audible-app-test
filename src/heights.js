// Heights are whole metres everywhere. Feet exist only on the screen and while
// a height is being typed in.

const FOOT = 0.3048; // metres, exactly

export const feetToMetres = (ft) => Math.round(ft * FOOT);

/** Whole metres to feet, to the nearest 10. */
export const metresToFeet = (m) => Math.round(m / FOOT / 10) * 10;

/** Text for the screen, always with the unit. unit is 'ft' or 'm'. */
export function showHeight(m, unit) {
  const value = unit === 'ft' ? metresToFeet(m) : Math.round(m);
  return `${value.toLocaleString('en-GB')} ${unit}`;
}
