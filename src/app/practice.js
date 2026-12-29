// The made-up audible inside the app. It is stored in the practice logbook, so
// it still has its jumps after the app was closed.

import { MadeUpAudible } from '../../made-up/audible.js';
import { anotherJump } from '../../made-up/jumps.js';

const KEY = 'made-up audible';

export async function loadAudible(book) {
  const saved = await book.getMeta(KEY);
  return saved ? MadeUpAudible.restore(saved) : new MadeUpAudible();
}

export const saveAudible = (book, audible) => book.setMeta(KEY, audible.save());

export function makeJump(audible) {
  audible.addJump(anotherJump(audible.jumps.at(-1)?.id ?? 0));
}

/** Prepares what goes wrong at the next fetch. Returns a function that ends it. */
export function prepareTrouble(audible, kind) {
  if (kind === 'break' || kind === 'damage') for (let i = 0; i < 3; i++) makeJump(audible);
  if (kind === 'gone') {
    for (let i = 0; i < 3; i++) makeJump(audible);
    audible.forgetOldest(audible.jumps.length - 1);
  }
  if (kind === 'break') audible.trouble = { breakAfter: 11 }; // two jumps arrive
  if (kind === 'damage') audible.trouble = { damageSummary: audible.jumps.at(-2).id };
  if (kind === 'silent') audible.trouble = { silent: true };
  if (kind === 'air') audible.startClimb();
  return () => {
    audible.trouble = {};
    audible.land();
  };
}

/**
 * The made-up audible goes into the practice backup too. After a restore it
 * must not have fewer jumps than the logbook.
 */
export function audibleAfterRestore(audible, saved, wasEmpty) {
  const newest = (a) => a?.jumps?.at(-1)?.id ?? 0;
  return saved && (wasEmpty || newest(saved) > newest(audible)) ? MadeUpAudible.restore(saved) : audible;
}
