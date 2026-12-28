// Starts the app, shows the right screen and handles every tap.

import { Logbook, PRACTICE } from '../logbook/store.js';
import { Client, LinkError } from '../audible/client.js';
import { sync } from '../audible/sync.js';
import { readSettings } from '../audible/settings.js';
import * as screens from './screens.js';
import { count } from './format.js';
import { loadAudible, makeJump, prepareTrouble, saveAudible } from './practice.js';
import { appVersion, watchForUpdate } from './offline.js';

const $ = (id) => document.getElementById(id);

// Small choices. Losing them does no harm, so they are not in the logbook.
const choice = {
  get: (key) => {
    try {
      return localStorage.getItem(`audible-${key}`);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(`audible-${key}`, value);
    } catch {
      // Then it is asked again next time.
    }
  },
};

const state = {
  welcomed: choice.get('welcome') === 'yes',
  unit: choice.get('unit') === 'm' ? 'm' : 'ft', // feet first
  status: 'Fetch the jumps from the made-up audible.',
  busy: false,
  trouble: 'none',
  safe: false,
  version: '',
};
let book;
let audible;
let listScroll = 0;
let shown = '';

// ---- screens ----

/** The address after # says which screen, so the phone's back button works. */
const screenName = () => location.hash.slice(1) || 'logbook';

async function html(name) {
  const { unit } = state;
  const width = Math.min(480, innerWidth);
  if (!state.welcomed) return screens.welcome();
  if (name === 'audible') {
    const device = await book.lastDevice();
    const settings = device && (await book.settings(device.id, device.hello.settingsNumber));
    return screens.audible({ ...state, device, settings });
  }
  if (name.startsWith('jump-')) {
    const jump = await book.jump(name.slice(5));
    if (jump) return screens.jump({ jump, unit, width, settings: await book.settings(jump.deviceId, jump.summary.settingsNumber) });
  }
  return screens.logbook({ ...state, jumps: await book.list(), width });
}

let drawing = 0;
async function draw() {
  const turn = ++drawing;
  const name = screenName();
  const page = await html(name);
  if (turn !== drawing) return; // a newer one is on its way
  const main = $('main');
  const scroll = name === shown ? main.scrollTop : name === 'logbook' ? listScroll : 0;
  main.innerHTML = page;
  main.scrollTop = scroll;
  shown = name;
  const tab = name === 'audible' ? 'audible' : 'logbook';
  $('nav').hidden = !state.welcomed;
  $('nav').innerHTML = [['logbook', 'Logbook'], ['audible', 'Audible']]
    .map(([id, text]) => `<a href="#${id}" ${id === tab ? 'aria-current="page"' : ''}>${text}</a>`).join('');
}

function say(text) {
  state.status = text;
  if ($('status')) $('status').textContent = text;
}

// ---- fetching ----

function describe({ added, curves, missing, damaged, restartedCount }) {
  const lines = [added.length ? `${count(added.length, 'jump')} added.` : curves ? 'The missing curves arrived.' : 'No new jumps.'];
  if (missing) {
    const [from, to] = missing;
    lines.push(`${from === to ? `Jump ${from} is` : `Jumps ${from} to ${to} are`} missing: the audible no longer has ${from === to ? 'it' : 'them'}.`);
  }
  if (damaged.length) lines.push(`Jump ${damaged.join(', ')} arrived damaged. Fetch again to retry.`);
  if (restartedCount) lines.push('The audible has fewer jumps than your logbook. Yours are kept.');
  return lines.join(' ');
}

async function fetchJumps() {
  if (state.busy) return;
  state.busy = true;
  say('Fetching…');
  await draw();
  const endTrouble = prepareTrouble(audible, state.trouble);
  let client;
  let added = 0;
  try {
    client = new Client(audible.connect());
    const report = await sync(client, book, {
      onProgress: ({ jump, of }) => {
        added++;
        say(`Fetching jump ${jump} of ${of}…`);
      },
    });
    const settings = await readSettings(client);
    await book.saveSettings(report.hello.deviceId, settings);
    await book.saveContact({ ...report.hello, settingsNumber: settings.number }, Date.now());
    say(describe(report));
  } catch (e) {
    const kept = added ? ` ${count(added, 'jump')} arrived and ${added === 1 ? 'is' : 'are'} kept.` : '';
    say(e instanceof LinkError ? `${e.message}${kept} Fetch again to go on.` : e.message);
  } finally {
    client?.close();
    endTrouble();
    state.trouble = 'none';
    await saveAudible(book, audible);
    state.busy = false;
    await draw();
  }
}

// ---- taps ----

const actions = {
  async welcome() {
    state.welcomed = true;
    choice.set('welcome', 'yes');
    await draw();
  },
  fetch: fetchJumps,
  back() {
    location.hash = 'logbook';
  },
  async another() {
    makeJump(audible);
    await saveAudible(book, audible);
    state.status = 'A new made-up jump is waiting on the audible.';
    location.hash = 'logbook';
  },
  async wipe() {
    book.close();
    await Logbook.delete(PRACTICE);
    book = await Logbook.open(PRACTICE);
    audible = await loadAudible(book);
    state.status = 'Practice starts over. Fetch the jumps from the made-up audible.';
    location.hash = 'logbook';
  },
};

function listen() {
  $('main').addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { do: action, unit } = button.dataset;
    if (state.busy && action !== 'back' && !unit) return;
    if (unit) {
      state.unit = unit;
      choice.set('unit', unit);
      await draw();
    } else if (action) await actions[action]();
  });
  $('main').addEventListener('change', (event) => {
    if (event.target.id === 'trouble') state.trouble = event.target.value;
  });
  $('main').addEventListener('scroll', () => {
    if (shown === 'logbook') listScroll = $('main').scrollTop;
  });
  addEventListener('hashchange', draw);
  let width = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth !== width) draw();
    width = innerWidth;
  });
}

async function start() {
  // Ask Chrome not to clear the logbook by itself. It decides without a question.
  state.safe = (await navigator.storage?.persist?.().catch(() => false)) ?? false;
  state.version = await appVersion();
  book = await Logbook.open(PRACTICE); // the real logbook opens when real Bluetooth is there
  audible = await loadAudible(book);
  await saveAudible(book, audible);
  listen();
  await draw();
  await watchForUpdate($('update'));
}

start().catch((e) => {
  const p = document.createElement('p');
  p.className = 'pad';
  p.textContent = `The app could not start: ${e.message}`;
  $('main').replaceChildren(p);
});
