// Made-up jumps, with a height curve. Not measured: good enough to try the app,
// and saying nothing about how the alarms behave in real air.

const G = 9.81;

/**
 * Flies one jump. Returns { climb, fall, opened, landed, top, exit, opening }:
 * climb has a height every second, fall one every 0.25 s from the exit.
 */
export function fly({ exit, open, terminal, glide = 6, climbSeconds = 900 }) {
  const climb = [];
  for (let s = 0; s <= climbSeconds; s++) climb.push(exit * Math.sin((s / climbSeconds) * (Math.PI / 2)));

  const dt = 0.05;
  const fall = [exit];
  let h = exit;
  let v = 0;
  let top = 0;
  let opened = null;
  let opening = 0;
  let t = 0;
  for (let step = 1; h > 0; step++) {
    t = step * dt;
    if (opened === null && h <= open) {
      opened = t;
      opening = h;
    }
    // Under canopy the speed drops to the glide speed in about 3 seconds.
    if (opened === null) v += G * (1 - (v / terminal) ** 2) * dt;
    else v += ((glide - v) / 1.0) * dt;
    h -= v * dt;
    top = Math.max(top, v);
    if (step % 5 === 0) fall.push(Math.max(0, h));
  }
  return { climb, fall, opened, landed: t, top, exit, opening };
}

const HOUR = 3600;

/**
 * The jumps on a new made-up audible, seen at `nowUtc` (seconds).
 * Switch-on 7 is the present one, 6 and 5 are earlier days.
 */
export function madeUpJumps(nowUtc, secondsOn) {
  const on = nowUtc - secondsOn;
  const today = (utc) => ({ switchOn: 7, secondsToExit: utc - on });
  const day = 24 * HOUR;
  return [
    // Fetched long ago or never: the clock was not set and the audible was
    // switched off since. The app has to ask for the date.
    { ...fly({ exit: 1500, open: 1320, terminal: 54 }), id: 1, switchOn: 5, secondsToExit: 2100, utc: 0, preset: 6, alarms: [] },
    { ...fly({ exit: 3950, open: 1080, terminal: 55 }), id: 2, switchOn: 6, secondsToExit: 3000, utc: nowUtc - 9 * day, preset: 2, alarms: [0, 1, 2], curveGone: true },
    { ...fly({ exit: 4000, open: 1050, terminal: 56 }), id: 3, switchOn: 6, secondsToExit: 9000, utc: nowUtc - 9 * day + 6000, preset: 2, alarms: [0, 1, 2] },
    // Today, before the phone set the clock: the app can calculate the time.
    { ...fly({ exit: 4000, open: 1120, terminal: 55 }), id: 4, ...today(nowUtc - 3 * HOUR), utc: 0, preset: 2, alarms: [0, 1, 2] },
    { ...fly({ exit: 4000, open: 900, terminal: 74 }), id: 5, ...today(nowUtc - 1 * HOUR), utc: 0, preset: 3, alarms: [0, 1, 2], fellAgain: true },
  ];
}

/** Another jump to add later. They take turns. */
export function anotherJump(n) {
  return [
    { ...fly({ exit: 4000, open: 1100, terminal: 55 }), preset: 2, alarms: [0, 1, 2] },
    { ...fly({ exit: 4000, open: 1000, terminal: 74 }), preset: 3, alarms: [0, 1, 2] },
    { ...fly({ exit: 1500, open: 1300, terminal: 54 }), preset: 6, alarms: [] },
  ][n % 3];
}
