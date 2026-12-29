// Each kind of jumps has its own logbook on the phone, so they never mix.
// The logbook for real jumps opens at the final web address. See
// docs/decisions/008-real-bluetooth.md.

import { BLUETOOTH_TEST, PRACTICE } from '../logbook/store.js';

export const SPACES = {
  practice: {
    kind: 'practice',
    database: PRACTICE,
    badge: 'Practice, with made-up jumps',
    start: 'Fetch the jumps from the made-up audible.',
    wiped: 'Practice starts over. Fetch the jumps from the made-up audible.',
  },
  test: {
    kind: 'test',
    database: BLUETOOTH_TEST,
    badge: 'Bluetooth test, no real jumps',
    start: 'Fetch the jumps over Bluetooth.',
    wiped: 'The test logbook is empty again.',
  },
};
