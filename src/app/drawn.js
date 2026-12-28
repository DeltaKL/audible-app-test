// The made-up audible, drawn: a screen and three buttons, for practice.
// It shows what the made-up audible holds, not what the app thinks it sent.
//
// Accepting takes the unlock of the real one: centre, and then again each of
// the two times that a dot fills. The times are the first guess of
// decisions/021-buttons-and-lock.md in DeltaKL/audible.

import { readGeneral, readProfile } from '../audible/messages.js';
import { heightsOf } from '../alarms.js';
import { showHeight } from '../heights.js';

const FILL = 700; // ms until a dot fills
const OPEN = 1200; // ms to press after that

/** What the question on the screen says: only what changes. */
export function question(audible) {
  const read = ([general, ...profiles]) => ({ general: readGeneral(general), profiles: profiles.map(readProfile) });
  const now = read(audible.settings);
  const next = read(audible.waiting.parts);
  const { unit } = next.general;
  const lines = [];
  if (next.general.inUse !== now.general.inUse) lines.push(`Use Preset ${next.general.inUse}`);
  if (unit !== now.general.unit) lines.push(`Show ${unit === 'ft' ? 'feet' : 'metres'}`);
  next.profiles.forEach((p, i) => {
    if (JSON.stringify(p) === JSON.stringify(now.profiles[i])) return;
    lines.push(`Preset ${i + 1}`, ...heightsOf(p).map((h, a) => `${a + 1}: ${h ? showHeight(h, unit) : 'off'}`));
  });
  return lines;
}

export class DrawnAudible {
  #timer;
  #stage = 'question'; // 'question', 'empty 1', 'full 1', 'empty 2', 'full 2'
  #failed = false;

  constructor(audible, onChange) {
    this.audible = audible;
    this.onChange = onChange;
  }

  #go(stage) {
    clearTimeout(this.#timer);
    this.#stage = stage;
    const [kind, n] = stage.split(' ');
    if (kind === 'empty') this.#timer = setTimeout(() => this.#go(`full ${n}`), FILL);
    if (kind === 'full') this.#timer = setTimeout(() => this.#fail(), OPEN);
    this.onChange();
  }

  #fail() {
    this.#failed = true;
    this.#go('question');
  }

  press(button) {
    if (!this.audible.waiting || button === 'right') return;
    if (this.#stage === 'question') {
      if (button === 'left') this.audible.press('left');
      else {
        this.#failed = false;
        this.#go('empty 1');
      }
    } else if (button !== 'centre' || this.#stage.startsWith('empty')) this.#fail();
    else if (this.#stage === 'full 1') this.#go('empty 2');
    else {
      this.stop();
      this.audible.press('centre');
    }
  }

  stop() {
    clearTimeout(this.#timer);
    this.#stage = 'question';
  }

  html() {
    if (!this.audible.waiting) return '<div class="screen"><p>Nothing to accept</p></div>';
    const [kind, n] = this.#stage.split(' ');
    const dots = [1, 2].map((d) => `<i class="${d < n || (d === +n && kind === 'full') ? 'full' : ''}"></i>`).join('');
    const screen =
      this.#stage === 'question'
        ? `<p>${this.#failed ? 'Not unlocked. Again?' : 'New from phone'}</p><b>${question(this.audible).join('<br>')}</b><p>Left no, centre yes</p>`
        : `<p>Press centre when a dot fills</p><div class="dots">${dots}</div>`;
    return `<div class="screen">${screen}</div>
      <div class="keys">${['left', 'centre', 'right'].map((k) => `<button data-key="${k}">${k}</button>`).join('')}</div>`;
  }
}
