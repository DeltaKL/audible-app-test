// Starts the app, shows the right screen and handles every tap.

import { Logbook, handJump, jumpKey } from '../logbook/store.js';
import { landedJustNow, lookAt, nearestPlace } from '../logbook/details.js';
import { cleanName, readForm, typedExit } from '../logbook/form.js';
import { lookUpWeather } from '../logbook/weather.js';
import { locationAllowed, whereAmI } from './location.js';
import { Client, LinkError } from '../audible/client.js';
import { Radio } from '../audible/bluetooth.js';
import { SPACES } from './spaces.js';
import { sync } from '../audible/sync.js';
import { NoSettingsError, changeIsWaiting, offerSettings, readSettings } from '../audible/settings.js';
import { joinBytes, sameBytes, settingsParts } from '../audible/messages.js';
import { EMPTY, change, tidy, withDraft } from '../alarms.js';
import { alarms as alarmsScreen, waitingSheet } from './alarms-screen.js';
import { DrawnAudible } from './drawn.js';
import * as screens from './screens.js';
import { count } from './format.js';
import { readBackup, writeBackup } from '../logbook/backup.js';
import { writeCsv } from '../logbook/csv.js';
import { addUp, toCelebrate } from '../logbook/statistics.js';
import { drawPicture, pictureFile } from './picture.js';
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
  space: SPACES[choice.get('space')] ?? SPACES.practice,
  status: '',
  busy: false,
  trouble: 'none',
  safe: false,
  version: '',
  message: '', // on the Backup screen
  waiting: null, // a backup that was read and waits for a yes
  deleted: null, // id of the jump that was just deleted
  here: null, // position for the drop zone in the form
  preset: null, // the one on the Alarms screen
  alarmNote: '',
  picture: null, // the picture to share, ready before the tap: the share menu does not wait
  draft: null, // a new jump that is being typed in
};
const radio = new Radio(navigator.bluetooth);
let book;
let audible; // the made-up one, only in practice
let talking; // the Client while there is a connection
let drawn; // the made-up audible with its screen and buttons
let listScroll = 0;
let shown = '';

// ---- screens ----

/** The address after # says which screen, so the phone's back button works. */
const screenName = () => location.hash.slice(1) || 'logbook';

/** The jumps as the screens show them, newest first, and the names used in them. */
async function look(draft) {
  const { jumps, things } = await book.whole();
  const views = lookAt({ jumps: draft ? [...jumps, draft] : jumps, things });
  const uses = new Map();
  for (const { details: d } of views) {
    for (const id of [d.place, d.aircraft, d.gear, d.people].flatMap((x) => x?.value ?? [])) uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  return { jumps: views, things, uses };
}

/** The jump of the form: a stored one, or a new one that starts at today. */
async function formJump(id) {
  if (!id) {
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-');
    state.draft ??= { ...handJump(), details: { exit: { value: typedExit(date, ''), source: 'owner', changedAt: Date.now() } } };
  }
  const all = await look(id ? null : state.draft);
  return { ...all, jump: all.jumps.find((j) => j.id === (id || state.draft.id)) };
}

const isForm = (name) => /^(edit-|new$|number$|names$|share-|alarms$)/.test(name);

async function html(name) {
  const { unit } = state;
  const width = Math.min(480, innerWidth);
  if (!state.welcomed) return screens.welcome();
  if (name === 'audible') {
    const device = await book.lastDevice();
    const settings = device && (await book.settings(device.id, device.hello.settingsNumber));
    return screens.audible({ ...state, device, settings, placeAllowed: await locationAllowed() });
  }
  if (name === 'alarms') return alarmsScreen({ ...state, ...(await alarmState()), note: state.alarmNote, canPress: !!audible?.waiting });
  if (name === 'new' || name.startsWith('edit-')) {
    const form = await formJump(name.slice(5));
    if (form.jump) return screens.edit({ ...form, unit, isNew: name === 'new' });
  }
  const all = await look();
  if (name === 'names') return screens.names({ ...all, message: state.message });
  if (name === 'number' && all.jumps.length) return screens.number({ jump: all.jumps[0] });
  if (name === 'statistics') return screens.statistics({ ...state, stats: addUp(all.jumps) });
  if (name.startsWith('share-')) {
    const milestone = addUp(all.jumps).reached.find((m) => m.id === name.slice(6));
    if (milestone) return screens.share({ milestone, canSend: canSendFiles(), message: state.message });
  }
  const celebrate = toCelebrate(addUp(all.jumps).reached, (await book.getMeta('celebrated')) ?? []);
  const lastBackup = await book.getMeta('last backup');
  const notBackedUp = await book.changedSince(lastBackup ?? -1);
  if (name === 'backup') {
    return screens.backup({ ...state, jumps: all.jumps, lastBackup, notBackedUp, canSend: canSendFiles() });
  }
  if (name.startsWith('jump-')) {
    const jump = all.jumps.find((j) => j.id === name.slice(5));
    if (jump) return screens.jump({ jump, unit, width, labels: (await book.device(jump.deviceId ?? ''))?.labels, settings: jump.summary && (await book.settings(jump.deviceId, jump.summary.settingsNumber)) });
  }
  return screens.logbook({ ...state, jumps: all.jumps, width, notBackedUp, celebrate });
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
  if ($('picture')) await paint();
  const tab = name === 'alarms' ? 'alarms' : name === 'statistics' || name.startsWith('share-') ? 'statistics' : ['audible', 'backup', 'names'].includes(name) ? 'audible' : 'logbook';
  $('nav').hidden = !state.welcomed;
  $('nav').innerHTML = [['logbook', 'Logbook'], ['statistics', 'Statistics'], ['alarms', 'Alarms'], ['audible', 'Audible']]
    .map(([id, text]) => `<a href="#${id}" ${id === tab ? 'aria-current="page"' : ''}>${text}</a>`).join('');
}

/** For news that comes by itself. It never wipes a form that is being filled in. */
const drawQuietly = () => (isForm(screenName()) ? null : draw());

function say(text) {
  state.status = text;
  if ($('status')) $('status').textContent = text;
}

// ---- fetching ----

function describe({ added, curves, missing, damaged, restartedCount }) {
  const lines = [added.length ? `${count(added.length, 'jump')} added.` : curves ? 'The missing curves arrived.' : 'No new jumps.'];
  if (missing) {
    const [from, to] = missing;
    lines.push(`Jumps may be missing: the audible no longer has ${from === to ? `number ${from}` : `numbers ${from} to ${to}`}.`);
  }
  if (damaged.length) lines.push(`Jump ${damaged.join(', ')} arrived damaged. Fetch again to retry.`);
  if (restartedCount) lines.push('The audible has fewer jumps than your logbook. Yours are kept.');
  return lines.join(' ');
}

/** Call it straight from the tap: Chrome shows its list of Bluetooth devices only then. */
function connect(onStatus) {
  const link = (async () => (audible ? audible.connect() : radio.connect(onStatus)))();
  link.catch(() => {}); // it is awaited later
  return link;
}

const keepAudible = () => audible && saveAudible(book, audible);

/** Every contact starts like this: docs/bluetooth.md, "Date and time". */
async function greet(client) {
  const hello = await client.hello();
  await client.setTime();
  rememberLastPlace(book, hello.deviceId).catch(() => {});
  return hello;
}

async function rememberLastPlace(inBook, deviceId) {
  if (!(await locationAllowed())) return;
  const at = Date.now();
  await inBook.saveLastPlace(deviceId, await whereAmI(), at);
}

/** Remembers where the phone was, for jumps that landed just now. */
async function rememberPlace(deviceId, jumpIds) {
  if (!jumpIds.length || !(await locationAllowed())) return;
  const now = Date.now();
  const inBook = book;
  const { jumps } = await inBook.whole();
  const keys = new Set(jumpIds.map((id) => jumpKey(deviceId, id)));
  const landed = jumps.filter((j) => keys.has(j.id) && !j.seenNear && landedJustNow(j, now)).map((j) => j.id);
  if (!landed.length) return;
  const here = await whereAmI().catch(() => null);
  if (!here) return; // then the owner fills in the drop zone
  await inBook.saveSeenNear(landed, here);
  await drawQuietly();
}

const noWeather = new Set(); // asked, and there is none
let looking = false;
async function weather() {
  if (looking || !navigator.onLine) return;
  looking = true;
  const inBook = book; // practice and the test can change places meanwhile
  try {
    const { jumps } = await look();
    if (await lookUpWeather(jumps, { save: (id, value) => inBook.saveWeather(id, value), skip: noWeather })) await drawQuietly();
  } catch {
    // For example practice that starts over meanwhile. Tried again later.
  } finally {
    looking = false;
  }
}

async function fetchJumps() {
  if (state.busy) return;
  state.busy = true;
  const endTrouble = audible ? prepareTrouble(audible, state.trouble) : () => {};
  say('Fetching…');
  const link = connect(say);
  await draw();
  let added = 0;
  try {
    const client = (talking = new Client(await link));
    const { deviceId } = await greet(client);
    const report = await sync(client, book, {
      onProgress: ({ jump, of }) => {
        added++;
        say(`Fetching jump ${jump} of ${of}…`);
      },
    });
    const { problem } = await readAudible(client);
    say([describe(report), problem].filter(Boolean).join(' '));
    rememberPlace(deviceId, report.added).catch(() => {});
  } catch (e) {
    const kept = added ? ` ${count(added, 'jump')} arrived and ${added === 1 ? 'is' : 'are'} kept.` : '';
    say(e instanceof LinkError ? `${e.message}${kept} Fetch again to go on.` : e.message);
  } finally {
    stopTalking();
    endTrouble();
    state.trouble = 'none';
    await keepAudible();
    state.busy = false;
    await draw();
    weather();
  }
}

// ---- alarm heights ----

/** What the audible reported last, and what is being prepared for it. */
async function alarmState() {
  const device = await book.lastDevice();
  const settings = device && (await book.settings(device.id, device.hello.settingsNumber));
  const draft = settings ? tidy((await book.getMeta('alarm draft')) ?? EMPTY, settings) : EMPTY;
  // A change that was sent, and of which the end is not known.
  const offered = await book.getMeta('offered change');
  return { device, settings, draft, preset: state.preset ?? settings?.general.inUse, offered: offered?.deviceId === device?.id ? offered : null };
}

const sameSet = (a, b) => sameBytes(joinBytes(...settingsParts(a)), joinBytes(...settingsParts(b)));

/** Stores what the audible says is in use now. */
async function keepSettings(hello, settings) {
  await book.saveSettings(hello.deviceId, settings);
  await book.saveContact({ ...hello, settingsNumber: settings.number }, Date.now());
}

/** Reads the heights in use, and finds out how an earlier change ended. */
async function readAudible(client) {
  const hello = await greet(client);
  let settings;
  try {
    settings = await readSettings(client);
  } catch (e) {
    if (!(e instanceof NoSettingsError)) throw e;
    await book.saveContact(hello, Date.now()); // number 0: the app knows no heights
    return { problem: e.message };
  }
  await keepSettings(hello, settings);
  const offered = await book.getMeta('offered change');
  if (offered?.deviceId !== hello.deviceId) return {};
  if (settings.number === offered.basedOn && (await changeIsWaiting(client))) {
    return { ended: 'Your change still waits on the audible. Accept or refuse it there, and read the audible again.' };
  }
  await book.setMeta('offered change', null);
  if (settings.number !== offered.basedOn && sameSet(settings, offered.set)) return { ended: 'Your change was accepted. The audible uses it now.' };
  if (settings.number !== offered.basedOn) return { ended: 'The audible has other heights now than the ones you sent. Below is what it uses now.' };
  return { ended: 'Your change was not accepted. The heights below are what the audible uses now. Your changes are still here, and not sent.' };
}

/** Connects, works, and always lets go of the audible again. */
async function onAlarmsScreen(work) {
  if (state.busy) return;
  state.busy = true;
  state.alarmNote = 'Talking to the audible…';
  const link = connect((text) => {
    state.alarmNote = text;
    if ($('message')) $('message').textContent = text;
  });
  await draw();
  try {
    talking = new Client(await link);
    state.alarmNote = (await work(talking)) ?? '';
  } catch (e) {
    state.alarmNote = e.message;
    if (e instanceof LinkError) {
      state.alarmNote += (await alarmState()).offered ? ' The app does not know if your change was accepted. Read the audible to find out.' : ' Nothing was changed.';
    }
  } finally {
    stopTalking();
    hideAudible();
    await keepAudible();
    state.busy = false;
    await draw();
    $('main').scrollTop = 0;
  }
}

/** Lets go of the audible: it has room for one phone. */
function stopTalking() {
  talking?.close();
  talking = null;
}

const RESULT_TEXT = {
  accepted: 'Accepted. The audible uses this now.',
  refused: 'Refused on the audible. It keeps its old heights.',
  'not accepted in time': 'Nobody accepted within 60 seconds. The audible keeps its old heights.',
  'climb started': 'A climb started, so the change was thrown away. The audible keeps its old heights.',
  'not saved': 'The audible did not save the change. The heights from before are still in use.',
  'changed meanwhile': 'The heights were changed on the audible itself. Nothing was sent. Look at the heights below, and send your changes again if you still want them.',
  'already waiting': 'An earlier change still waits on the audible. Accept or refuse that one first.',
  'in the menu': 'Someone is in the menu of the audible. Go back to its main screen and send again.',
};

const sendChange = (choose) =>
  onAlarmsScreen(async (client) => {
    const { device, settings, draft, offered } = await alarmState();
    if (offered) {
      // First find out how the last one ended.
      const { problem, ended } = await readAudible(client);
      return problem ?? ended;
    }
    const set = withDraft(settings, choose(draft));
    const hello = await greet(client);
    if (hello.deviceId !== device.id) throw new Error('This is another audible. Read it first.');
    // Stored first: also when the connection breaks, the app knows what to look for.
    await book.setMeta('offered change', { deviceId: device.id, basedOn: settings.number, set });
    let result;
    let inUse;
    try {
      ({ result, inUse } = await offerSettings(client, set, settings.number, { onWaiting: showAudible }));
    } catch (e) {
      if (!(e instanceof LinkError)) await book.setMeta('offered change', null); // refused, so nothing waits
      throw e;
    }
    await book.setMeta('offered change', null);
    await keepSettings(hello, inUse);
    return RESULT_TEXT[result];
  });

function showAudible() {
  if (audible && !audible.waiting) return;
  drawn?.stop();
  drawn = audible && new DrawnAudible(audible, () => $('drawn') && ($('drawn').innerHTML = drawn.html()));
  $('sheet').innerHTML = waitingSheet(drawn?.html());
  $('sheet').hidden = false;
  $('sheet').querySelector('button')?.focus();
}

function hideAudible() {
  drawn?.stop();
  $('sheet').hidden = true;
  $('sheet').innerHTML = '';
}

async function setDraft(work) {
  const { settings, draft, preset } = await alarmState();
  await book.setMeta('alarm draft', tidy(work(draft, settings, preset), settings));
  state.alarmNote = '';
  await draw();
}

// One tap after the other, also when they come fast.
let taps = Promise.resolve();
const inTurn = (work) => (taps = taps.then(work, work));

// ---- milestones ----

let painting = 0;
/** Makes the picture again, with the line that is typed in now. */
async function paint() {
  const turn = ++painting;
  state.picture = null;
  const canvas = $('picture');
  const milestone = addUp((await look()).jumps).reached.find((m) => m.id === screenName().slice(6));
  if (!milestone || !canvas) return;
  await drawPicture(canvas, { ...milestone, facts: screens.milestoneFacts(milestone), extra: $('extra')?.value.trim(), badge: state.space.badge });
  const file = await pictureFile(canvas);
  if (turn === painting) state.picture = file;
}

/** Everything reached until now counts as seen. */
async function celebrated() {
  await book.setMeta('celebrated', addUp((await look()).jumps).reached.map((m) => m.id));
}

async function deliverPicture(deliver, message) {
  let text;
  try {
    if (!state.picture) throw new Error('The picture is not ready yet. Try again.');
    text = (await deliver('audible-logbook.png', state.picture, 'image/png')) ? message : 'Cancelled.';
    if (text === message) await celebrated();
  } catch (e) {
    text = e.message;
  }
  // Without drawing again: the line that was typed in stays.
  if (!$('message')) return;
  $('message').textContent = text;
  $('message').hidden = false;
  $('main').scrollTop = 0;
}

// ---- filling in ----

function showProblem([field, text]) {
  $('problem').textContent = text;
  $('problem').hidden = false;
  $(`f-${field}`)?.focus();
  $('problem').scrollIntoView({ block: 'nearest' });
}

/** Leaves a form, so that the back button of the phone does not open it again. */
const leaveTo = (name) => location.replace(`#${name}`);

async function saveForm(form) {
  const { id } = form.dataset;
  const { jump, things } = await formJump(id);
  if (!jump) return leaveTo('logbook');
  const { problems, details, things: changed } = readForm(jump, Object.fromEntries(new FormData(form)), { unit: state.unit, things, here: state.here });
  if (problems.length) return showProblem(problems[0]);
  await book.saveDetails(jump.id, details, changed, id ? null : state.draft);
  leaveTo(`jump-${jump.id}`);
  weather();
}

async function saveNumber(form) {
  const text = new FormData(form).get('number').trim();
  if (!/^[1-9]\d{0,4}$/.test(text)) return showProblem(['number', 'The jump number must be a whole number from 1.']);
  await book.saveDetails(form.dataset.id, { number: { value: Number(text), source: 'owner', changedAt: Date.now() } });
  leaveTo('logbook');
}

async function rename(input) {
  const { things } = await book.whole();
  const thing = things.find((t) => t.id === input.dataset.thing);
  const name = cleanName(input.value);
  const taken = things.some((t) => t !== thing && t.kind === thing.kind && !t.deletedAt && t.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (!name || taken) state.message = name ? `There is already a "${name}".` : 'A name cannot be empty.';
  else if (name !== thing.name) {
    await book.saveThing({ ...thing, name });
    state.message = `Saved: ${name}.`;
  }
  await draw();
}

async function setLabel(input) {
  const { device } = await alarmState();
  await book.setLabel(device.id, input.dataset.label, cleanName(input.value).slice(0, 30));
  await draw();
}

/** Fills in or takes out a name in the People field. */
function togglePerson(name) {
  const field = $('f-people');
  const list = field.value.split(',').map(cleanName).filter(Boolean);
  const left = list.filter((n) => n.toLocaleLowerCase() !== name.toLocaleLowerCase());
  field.value = (left.length === list.length ? [...list, name] : left).join(', ');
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
  const content = { ...(await book.everything()), ...(audible && { madeUpAudible: audible.save() }) };
  const delivered = await deliver(`audible-${state.space.kind}-backup-${today()}.txt`, writeBackup(state.space.kind, content, madeAt), 'text/plain');
  if (!delivered) return 'Cancelled. No backup was made.';
  await book.setMeta('last backup', madeAt);
  return message;
}

async function makeCsv(deliver, message) {
  const text = writeCsv((await look()).jumps, state.unit);
  return (await deliver(`audible-${state.space.kind}-jumps-${today()}.csv`, text, 'text/csv')) ? message : 'Cancelled.';
}

async function openBackup(file) {
  const { madeAt, content } = readBackup(await file.text(), state.space.kind);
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
  if (audible) audible = audibleAfterRestore(audible, content.madeUpAudible, wasEmpty);
  await keepAudible();
  state.status = `${count(added, 'jump')} restored from your backup.`;
  weather();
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
  sendPicture: () => deliverPicture(sendFile, 'Shared.'),
  savePicture: () => deliverPicture(saveFile, 'Saved. You can find it in your downloads.'),
  async cheered() {
    await celebrated();
    await draw();
  },
  goBack: () => history.back(),
  readAudible: () => onAlarmsScreen(async (client) => {
    const { problem, ended } = await readAudible(client);
    return problem ?? ended ?? 'These are the heights on the audible now.';
  }),
  sendAlarms: () => sendChange((draft) => draft),
  async changeUnit() {
    location.hash = 'alarms';
    await sendChange(() => ({ ...EMPTY, unit: state.unit })); // only the unit, not the heights being prepared
  },
  usePreset: () => setDraft((draft, settings, preset) => ({ ...draft, inUse: preset })),
  dropDraft: () => setDraft(() => EMPTY),
  showAudible,
  /** The audible goes on waiting, as after a lost connection. */
  hideAudible() {
    hideAudible();
    if (state.busy) stopTalking();
  },
  leaveForm(button) {
    const { id } = button.form.dataset;
    leaveTo(id ? `jump-${id}` : 'logbook');
  },
  async confirm(button) {
    const { jumps, things } = await look();
    const jump = jumps.find((j) => j.id === button.dataset.id);
    const { details, things: changed } = readForm(jump, {}, { unit: state.unit, things });
    await book.saveDetails(jump.id, details, changed);
    await draw();
    weather();
  },
  async here(button) {
    button.disabled = true;
    $('here').textContent = 'Looking for your location…';
    let text;
    try {
      const here = await whereAmI();
      state.here = here;
      const field = $('f-place');
      const near = nearestPlace(here, (await book.whole()).things);
      if (field && !field.value.trim() && near) field.value = near.name;
      text = field?.value.trim() ? 'Got it. It is stored when you save.' : 'Got it. Now give the drop zone a name.';
    } catch (e) {
      text = e.message;
    }
    if ($('here')) $('here').textContent = text;
    button.disabled = false;
  },
  async deleteJump(button) {
    if (!button.dataset.sure) {
      button.dataset.sure = 'yes';
      button.textContent = 'Tap again to delete this jump';
      return;
    }
    const { id } = button.form.dataset;
    await book.setDeleted(id, true);
    state.deleted = id;
    state.status = 'The jump is deleted.';
    leaveTo('logbook');
  },
  async putBack() {
    await book.setDeleted(state.deleted, false);
    state.deleted = null;
    state.status = 'The jump is back.';
    await draw();
  },
  async removeThing(button) {
    const { things, uses } = await look();
    const thing = things.find((t) => t.id === button.dataset.id);
    if (!uses.get(thing.id)) await book.saveThing({ ...thing, deletedAt: Date.now() });
    state.message = `Removed: ${thing.name}.`;
    await draw();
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
    await keepAudible();
    state.status = 'A new made-up jump is waiting on the audible.';
    location.hash = 'logbook';
  },
  async wipe(button) {
    if (button.dataset.confirm && !button.dataset.sure) {
      button.dataset.sure = 'yes';
      button.textContent = button.dataset.confirm;
      return;
    }
    book.close();
    await Logbook.delete(state.space.database);
    await openSpace(state.space);
    state.status = state.space.wiped;
    location.hash = 'logbook';
  },
  otherAudible() {
    radio.forget();
    state.status = 'Tap Fetch jumps and pick another audible.';
    location.hash = 'logbook';
  },
  async allowPlace(button) {
    button.disabled = true;
    try {
      await whereAmI(); // asks for permission
      state.status = 'From the next contact on, the app remembers the place.';
      await draw();
    } catch (e) {
      button.textContent = e.message;
    }
  },
};

function listen() {
  $('main').addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { do: action, unit, person } = button.dataset;
    if (person) return togglePerson(person);
    const { alarm, what, preset, space } = button.dataset;
    if (space) {
      if (state.busy || space === state.space.kind) return;
      book.close();
      await openSpace(SPACES[space]);
      choice.set('space', space);
      return draw();
    }
    if (preset) {
      state.preset = Number(preset);
      return draw();
    }
    if (alarm && !state.busy) {
      await inTurn(() => setDraft((draft, settings, shownPreset) => change(settings, draft, shownPreset, Number(alarm), what, state.unit)));
      return $('main').querySelector(`[data-alarm="${alarm}"][data-what="${what}"]`)?.focus({ preventScroll: true });
    }
    if (state.busy && action !== 'back' && !unit) return;
    if (unit) {
      state.unit = unit;
      choice.set('unit', unit);
      await draw();
    } else if (action) await actions[action](button);
  });
  $('sheet').addEventListener('click', (event) => {
    const { key, do: action } = event.target.closest('button')?.dataset ?? {};
    if (action) actions[action]();
    if (!key) return;
    drawn.press(key);
    if (!audible.waiting && !state.busy) {
      // Nobody listens: the app finds out when it reads the audible again.
      hideAudible();
      state.alarmNote = 'You answered on the audible. Read it to see what it uses now.';
      keepAudible().then(draw);
    }
  });
  let saving = false;
  $('main').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return; // a double tap
    saving = true;
    try {
      await (event.target.id === 'form' ? saveForm : saveNumber)(event.target);
    } catch (e) {
      showProblem(['', `Not saved: ${e.message}`]);
    } finally {
      saving = false;
    }
  });
  $('main').addEventListener('change', (event) => {
    if (event.target.id === 'trouble') state.trouble = event.target.value;
    if (event.target.id === 'file' && event.target.files[0]) onBackupScreen(() => openBackup(event.target.files[0]));
  });
  $('main').addEventListener('change', (event) => {
    if (event.target.dataset.thing) rename(event.target);
    if (event.target.dataset.label) setLabel(event.target);
  });
  $('main').addEventListener('input', (event) => {
    if (event.target.id === 'extra') paint();
  });
  $('main').addEventListener('scroll', () => {
    if (shown === 'logbook') listScroll = $('main').scrollTop;
  });
  addEventListener('hashchange', () => {
    state.message = '';
    state.waiting = null;
    state.here = null;
    state.draft = null;
    if (screenName() !== 'alarms') state.alarmNote = '';
    draw();
  });
  let width = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth !== width) drawQuietly();
    width = innerWidth;
  });
}

/** Opens the logbook of practice or of the Bluetooth test. */
async function openSpace(space) {
  book = await Logbook.open(space.database);
  audible = space.kind === 'practice' ? await loadAudible(book) : null;
  await keepAudible();
  Object.assign(state, { space, status: space.start, deleted: null, waiting: null, preset: null, alarmNote: '', message: '' });
}

async function start() {
  // Ask Chrome not to clear the logbook by itself. It decides without a question.
  state.safe = (await navigator.storage?.persist?.().catch(() => false)) ?? false;
  state.version = await appVersion();
  await openSpace(state.space);
  listen();
  await draw();
  addEventListener('online', weather);
  weather();
  await watchForUpdate($('update'));
}

start().catch((e) => {
  const p = document.createElement('p');
  p.className = 'pad';
  p.textContent = `The app could not start: ${e.message}`;
  $('main').replaceChildren(p);
});
