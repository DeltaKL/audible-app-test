// Starts the app, shows the right screen and handles every tap.

import { Logbook, PRACTICE } from '../logbook/store.js';
import { Client, LinkError } from '../audible/client.js';
import { sync } from '../audible/sync.js';
import { readSettings } from '../audible/settings.js';
import * as screens from './screens.js';
import { count } from './format.js';
import { readBackup, writeBackup } from '../logbook/backup.js';
import { writeCsv } from '../logbook/csv.js';
import { canSendFiles, saveFile, sendFile } from './files.js';
import { audibleAfterRestore, loadAudible, makeJump, prepareTrouble, saveAudible } from './practice.js';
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
  message: '', // on the Backup screen
  waiting: null, // a backup that was read and waits for a yes
};
const KIND = 'practice';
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
  const lastBackup = await book.getMeta('last backup');
  const notBackedUp = await book.changedSince(lastBackup ?? -1);
  if (name === 'backup') {
    return screens.backup({ ...state, jumps: await book.list(), lastBackup, notBackedUp, canSend: canSendFiles() });
  }
  if (name.startsWith('jump-')) {
    const jump = await book.jump(name.slice(5));
    if (jump) return screens.jump({ jump, unit, width, settings: await book.settings(jump.deviceId, jump.summary.settingsNumber) });
  }
  return screens.logbook({ ...state, jumps: await book.list(), width, notBackedUp });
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
  const tab = name === 'audible' || name === 'backup' ? 'audible' : 'logbook';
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

// ---- backup and export ----

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

/** Runs one action of the Backup screen and shows how it went. */
async function onBackupScreen(work) {
  if (state.busy) return;
  state.busy = true;
  try {
    state.message = (await work()) ?? '';
  } catch (e) {
    state.message = e.message;
  } finally {
    state.busy = false;
    await draw();
    $('main').scrollTop = 0;
  }
}

async function makeBackup(deliver, message) {
  const madeAt = Date.now();
  const content = { ...(await book.everything()), madeUpAudible: audible.save() };
  const delivered = await deliver(`audible-${KIND}-backup-${today()}.txt`, writeBackup(KIND, content, madeAt), 'text/plain');
  if (!delivered) return 'Cancelled. No backup was made.';
  await book.setMeta('last backup', madeAt);
  return message;
}

async function makeCsv(deliver, message) {
  const text = writeCsv(await book.list(), state.unit);
  return (await deliver(`audible-${KIND}-jumps-${today()}.csv`, text, 'text/csv')) ? message : 'Cancelled.';
}

async function openBackup(file) {
  const { madeAt, content } = readBackup(await file.text(), KIND);
  const here = await book.everything();
  const known = new Set(here.jumps.map((j) => j.id));
  const jumps = content.jumps.filter((j) => j.deletedAt === null);
  state.waiting = {
    madeAt,
    content,
    total: jumps.length,
    fresh: jumps.filter((j) => !known.has(j.id)).length,
    otherOwner: here.jumps.length > 0 && here.owner.id !== content.owner.id,
  };
}

async function restore() {
  const { madeAt, content } = state.waiting;
  const { added, wasEmpty } = await book.restore(content);
  state.waiting = null;
  if (wasEmpty) await book.setMeta('last backup', madeAt);
  audible = audibleAfterRestore(audible, content.madeUpAudible, wasEmpty);
  await saveAudible(book, audible);
  state.status = `${count(added, 'jump')} restored from your backup.`;
  return state.status;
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
  sendBackup: () => onBackupScreen(() => makeBackup(sendFile, 'Backup sent. Check that it arrived.')),
  saveBackup: () => onBackupScreen(() => makeBackup(saveFile, 'Backup made. You can find it in your downloads.')),
  sendCsv: () => onBackupScreen(() => makeCsv(sendFile, 'Table sent.')),
  saveCsv: () => onBackupScreen(() => makeCsv(saveFile, 'Table made. You can find it in your downloads.')),
  restore: () => onBackupScreen(restore),
  async cancelRestore() {
    state.waiting = null;
    state.message = 'Nothing was changed.';
    await draw();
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
    if (event.target.id === 'file' && event.target.files[0]) onBackupScreen(() => openBackup(event.target.files[0]));
  });
  $('main').addEventListener('scroll', () => {
    if (shown === 'logbook') listScroll = $('main').scrollTop;
  });
  addEventListener('hashchange', () => {
    state.message = '';
    state.waiting = null;
    draw();
  });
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
