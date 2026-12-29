// What each screen looks like. Every function takes data and returns HTML.

import { showHeight } from '../heights.js';
import { readCurve } from '../audible/messages.js';
import { alarmPoints, curveSvg } from './curve.js';
import { GUESSED_FALL } from '../logbook/statistics.js';
import { count, esc, hours, km, kmh, minutes, weatherText, when } from './format.js';
import { KINDS, NAMES, TYPES } from '../logbook/details.js';
import { LONGEST, formOf } from '../logbook/form.js';

export const SAFETY = '<strong>An extra cue only.</strong> The audible never replaces a visual altimeter.';
const badge = ({ badge: text }) => `<span class="practice">${text}</span>`;

const link = (jump) => `#jump-${jump.id}`;

const dateText = (jump) => {
  const text = when(jump.exit);
  if (!text) return '<small class="hot">Date needed</small>';
  return `<small>${text}${jump.exit.source === 'calculated' ? ', calculated' : ''}</small>`;
};

const title = ({ shown: { type } }) => (type.text ? esc(type.text) + (type.guess ? '?' : '') : 'Jump');
const numberOf = (jump) => jump.number ?? '–';
const height = (m, unit) => (m === null ? '–' : showHeight(m, unit));
const seconds = (s) => (s === null ? '–' : `${Math.round(s)} s`);

/** The heights set for the preset of this jump, if the app has read those settings. */
const profileOf = (jump, settings) => jump.summary && settings?.profiles[jump.summary.preset - 1];

function curve(jump, { width, height, unit, settings }) {
  if (!jump.summary) return '';
  if (jump.curveState === 'none') return height > 150 ? '<p class="none">The audible no longer has the curve of this jump.</p>' : '';
  if (jump.curveState === 'wanted') return height > 150 ? '<p class="none">The curve did not arrive yet. Fetch again to get it.</p>' : '';
  const points = readCurve(jump.curve);
  const s = jump.summary;
  const alarms = s.freefallAlarms.map((i) => profileOf(jump, settings)?.alarms[i]).filter(Boolean);
  const dots = alarmPoints(points, alarms, s.landingDifference, s.freefallSeconds + 1);
  const hole = height > 150 && points.some((p) => p.gap && p.t > 0);
  return `${hole ? '<p>A part of the curve was not saved.</p>' : ''}${curveSvg(points, { width, height, unit, dots })}`;
}

export function welcome() {
  return `<div class="welcome">
    <h1>Your jumps, from your audible</h1>
    <p>${SAFETY}</p>
    <p>Always jump with a visual altimeter and decide by that one.</p>
    <p>This is a test version. It starts with a made-up audible and made-up jumps. Do not keep real jumps in it yet.</p>
    <button class="big" data-do="welcome">I understand</button>
  </div>`;
}

/** One line about the backup, or nothing if all is in it. */
function backupLine({ jumps, notBackedUp }) {
  if (!jumps.length) return '<a class="line" href="#backup">Restore a backup</a>';
  if (!notBackedUp) return '';
  return `<a class="line" href="#backup">${count(notBackedUp, 'jump')} ${notBackedUp === 1 ? 'is' : 'are'} not in a backup yet</a>`;
}

function milestoneCard(m) {
  return `<section class="cheer" aria-label="Milestone">
      <div><h2>${m.you}</h2><p>${milestoneFacts(m)} ${m.line}</p></div>
      <div class="two"><a class="big" href="#share-${m.id}">Share</a><button class="plain" data-do="cheered">Nice, close</button></div>
    </section>`;
}

/** What was added up when the milestone was passed. */
export const milestoneFacts = (m) =>
  m.kind === 'time' ? `${hours(m.freefall)} of freefall${m.estimated ? ' in this logbook' : ` in ${count(m.jumps, 'jump')}`}.` : `${m.estimated ? 'About ' : ''}${km(m.metres)} of freefall${m.kind === 'count' ? '' : ` in ${count(m.jumps, 'jump')}`}.`;

export function statistics({ space, stats: { total: t, distance, years, names, guesses, reached, next } }) {
  if (!t.jumps) return '<div class="pad" style="padding-top:20px"><h1>Statistics</h1><p>Here your jumps are added up. Fetch jumps or add one by hand first.</p></div>';
  const facts = [
    [t.outside ? 'Freefall, about' : 'Freefall', km(distance)], ['Time in freefall', hours(t.freefall)], ['Under canopy', hours(t.canopy)], ['Jumps', (t.jumps + t.outside).toLocaleString('en-GB')], ['Days', t.days.toLocaleString('en-GB')],
  ];
  const missing = [
    t.withoutDistance && `${count(t.withoutDistance, 'jump')} without altitudes`,
    t.withoutTime && `${count(t.withoutTime, 'jump')} without a freefall time`,
  ].filter(Boolean);
  const bars = (title, list) => {
    if (!list.length) return '';
    const most = Math.max(...list.map(([, n]) => n));
    const more = list.length - 10;
    return `<h2>${title}</h2>${list.slice(0, 10).map(([name, n]) => `<div class="bar"><span>${esc(name)}</span><b>${n.toLocaleString('en-GB')}</b><i style="width:${((n / most) * 100).toFixed(1)}%"></i></div>`).join('')}
      ${more > 0 ? `<p class="hint">And ${more} more.</p>` : ''}`;
  };
  return `<div class="slab">${badge(space)}<h1>Statistics</h1>
      ${next ? `<p>Next: ${next.what}. ${km(next.left)} to go, about ${count(next.jumps, 'jump')}.</p>
      <div class="way" role="img" aria-label="${Math.floor(((next.at - next.left) / next.at) * 100)}% of the way"><i style="width:${(((next.at - next.left) / next.at) * 100).toFixed(1)}%"></i></div>` : '<br>'}
    </div>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd class="n">${v}</dd></div>`).join('')}</dl>
    <div class="pad">
      <p class="soft" style="margin:0">${t.outside ? `${count(t.jumps, 'jump')} in this logbook, with ${km(t.metres)} of freefall. The other ${t.outside.toLocaleString('en-GB')}, from your own jump number, are estimated at ${km(GUESSED_FALL)} each. Time and days count this logbook only.` : 'All jumps in this logbook together. If you jumped before, set your own jump number. Then those count too, as an estimate.'}${missing.length ? ` Not complete: ${missing.join(', ')}.` : ''}</p>
      ${reached.length ? `<h2>Milestones</h2>${reached.map((m) => `<a class="stone" href="#share-${m.id}"><span><b>${m.you}</b><small>${when(m.exit) ?? 'Date unknown'}</small></span><span>Share</span></a>`).join('')}` : ''}
      ${bars('Jumps per year', years)}
      ${Object.entries(NAMES).map(([key, name]) => bars(name, names[key])).join('')}
      ${guesses ? `<p class="soft">${count(guesses, 'jump')} still ${guesses === 1 ? 'has' : 'have'} details to check. Guesses do not count here.</p>` : ''}
    </div>`;
}

export function share({ milestone: m, canSend, message }) {
  return `<div class="pad" style="padding-top:20px"><h1>Share</h1>
      <p id="message" role="status" ${message ? '' : 'hidden'} class="note">${esc(message)}</p>
      <canvas id="picture" role="img" aria-label="${m.me}. ${milestoneFacts(m)} ${m.line}"></canvas>
      <label for="extra">Add a line, if you want</label>
      <input id="extra" maxlength="60" autocomplete="off" placeholder="For example your name">
      <p class="hint">Only what you see in the picture is shared. No places, dates or names, unless you type them here.</p>
      ${canSend ? '<button class="big" data-do="sendPicture" style="margin-top:20px">Share…</button>' : ''}
      <button class="${canSend ? 'plain' : 'big'}" data-do="savePicture" ${canSend ? '' : 'style="margin-top:20px"'}>Save picture on this phone</button>
      <button class="plain" data-do="goBack">Back</button></div>`;
}

export function logbook({ space, jumps, status, busy, unit, width, notBackedUp, deleted, celebrate }) {
  const latest = jumps.find((j) => j.curveState === 'whole');
  return `<div class="slab">${badge(space)}
      <h1>${jumps.length ? count(jumps.length, 'jump') : 'No jumps yet'}</h1>
      <p id="status" role="status">${esc(status)}</p>
      <button class="big" data-do="fetch" ${busy ? 'disabled' : ''}>Fetch jumps</button>
      <a class="second" href="#new">Add a jump by hand</a>
      ${latest ? curve(latest, { width, height: 110, unit }) : ''}
    </div>
    ${celebrate ? milestoneCard(celebrate) : ''}
    ${deleted ? '<button class="line" data-do="putBack">Put the deleted jump back</button>' : ''}
    ${backupLine({ jumps, notBackedUp })}
    ${jumps.length && !jumps.some((j) => j.numberTyped) ? '<a class="line" href="#number">Set your own jump number</a>' : ''}
    ${jumps.map((j) => `<a class="row" href="${link(j)}">
      <span class="n">${numberOf(j)}</span>
      <span><b>${title(j)}</b>${dateText(j)}${j.toCheck ? '<small class="hot"> · Check details</small>' : ''}</span>
      <span class="r">${height(j.facts.exitHeight, unit)}<br>${seconds(j.facts.freefallSeconds)}</span></a>`).join('')}
    <p class="safety">${SAFETY}</p>`;
}

function soundedText(jump, settings, unit) {
  const s = jump.summary;
  if (!s.freefallAlarms.length) return 'No altitude sounded.';
  const profile = profileOf(jump, settings);
  const list = s.freefallAlarms.map((i) => {
    const height = profile?.alarms[i];
    return `Altitude ${i + 1}${height ? ` (${showHeight(height, unit)})` : ''}`;
  });
  return `Sounded: ${list.join(', ')}.${profile ? '' : ' The app has not read the heights of this jump.'}`;
}

const MEASURED = { exitHeight: 'Exit', openingHeight: 'Opening', freefallSeconds: 'Freefall' };

function measuredText(jump, unit) {
  const list = Object.entries(jump.measured).map(
    ([key, v]) => `${MEASURED[key].toLowerCase()} ${key === 'freefallSeconds' ? seconds(v) : showHeight(v, unit)}`,
  );
  return list.length ? `<p class="soft pad" style="margin:0 0 16px">You corrected this jump. The audible measured: ${list.join(', ')}.</p>` : '';
}

function weatherLine({ weather, weatherFor, exit, shown }) {
  if (weather) {
    return `${weatherText(weather)}<small>Calculated for that hour by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0)</small>`;
  }
  if (weatherFor) return '<small>Not found yet. The app looks it up when there is internet.</small>';
  if (exit.utc === null || exit.dayOnly) return '<small>Needs the time of the jump.</small>';
  return `<small>${shown.place.value && !shown.place.guess ? 'Needs to know where this drop zone is. Set that under Change.' : 'Comes after you confirm the drop zone.'}</small>`;
}

function details(j) {
  const rows = Object.entries(NAMES).map(([key, name]) => {
    const { text, guess } = j.shown[key];
    return [name, `${esc(text) || '–'}${guess ? `<small class="hot">Guess: ${esc(guess)}</small>` : ''}`];
  });
  if (j.note) rows.push(['Note', `<span class="note-text">${esc(j.note)}</span>`]);
  rows.push(['Weather', weatherLine(j)]);
  return `<h2 class="pad">${j.toCheck ? 'Filled in for you' : 'Details'}</h2>
    <dl>${rows.map(([k, v]) => `<div class="info"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <div class="pad">
      ${j.toCheck ? `<button class="big" data-do="confirm" data-id="${esc(j.id)}">Looks right</button>` : ''}
      <a class="plain" href="#edit-${esc(j.id)}">Change</a>
    </div>`;
}

export function jump({ jump: j, settings, unit, width, labels }) {
  const s = j.summary;
  const f = j.facts;
  const facts = [
    ['Exit', height(f.exitHeight, unit)],
    ['Opening', height(f.openingHeight, unit)],
    ['Freefall', seconds(f.freefallSeconds)],
    ['Average', f.averageSpeed === null ? '–' : kmh(f.averageSpeed)],
    ...(s ? [['Top speed', kmh(f.topSpeed)], ['Canopy', `${minutes(f.canopySeconds)} min`]] : []),
  ];
  const remarks = s && [
    s.flags.fellAgain && 'Fell again after opening: possibly a cutaway.',
    s.flags.sensorFault && 'The audible reported a sensor fault on this jump.',
    s.flags.restartedInAir && 'The audible restarted in the air.',
    s.flags.batteryLow && 'The battery was low.',
    s.flags.logIncomplete && 'A part of the log is missing.',
  ].filter(Boolean);
  const time = when(j.exit);
  const about = [
    time ? time + (j.exit.source === 'calculated' ? ', calculated from the time since switching on' : '') : 'Date needed',
    j.dayNumber > 1 && `jump ${j.dayNumber} of that day`,
    s ? `Preset ${s.preset}${labels?.[s.preset] ? ` (${esc(labels[s.preset])})` : ''}` : 'added by hand',
  ].filter(Boolean);
  return `<div class="slab">
      <button class="back" data-do="back">Back to logbook</button>
      <h1>${numberOf(j)}: ${title(j)}</h1>
      <p>${about.join(', ')}</p>
      ${s ? curve(j, { width, height: 190, unit, settings }) : '<br>'}
    </div>
    ${j.numberOdd ? '<p class="safety">This jump number does not follow on from the jump before it.</p>' : ''}
    ${time ? '' : `<p class="safety">The audible was switched off before it met your phone, so it lost the time. <a href="#edit-${esc(j.id)}">Fill in the date</a></p>`}
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd class="n">${v}</dd></div>`).join('')}</dl>
    ${measuredText(j, unit)}
    ${s ? `<div class="pad">
      <p style="margin:0">${soundedText(j, settings, unit)} ${
        s.lastWarningSeconds ? `Altitude 4, the last warning, sounded for ${s.lastWarningSeconds} s.` : 'Altitude 4, the last warning, did not sound.'
      }</p>
      ${remarks.map((r) => `<p class="hot" style="margin:8px 0 0">${r}</p>`).join('')}
    </div>` : ''}
    ${details(j)}`;
}

/** Names used before, most used first. */
function namesOf(kind, { things, uses }) {
  return things.filter((t) => t.kind === kind && !t.deletedAt).sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || a.name.localeCompare(b.name));
}

/** The form of a jump. Without a stored jump it is a new one, added by hand. */
export function edit({ jump: j, isNew, unit, things, uses, hereText }) {
  const values = formOf(j, unit);
  const field = (key, label, attributes, { hint = '', list } = {}) => {
    const guess = j.shown[key]?.guess;
    const options = list && namesOf(list, { things, uses });
    return `<label for="f-${key}">${label}</label>
      <input id="f-${key}" name="${key}" value="${esc(values[key])}" autocomplete="off" ${attributes} ${options ? `list="l-${key}"` : ''} aria-describedby="h-${key}">
      ${options ? `<datalist id="l-${key}">${options.map((t) => `<option value="${esc(t.name)}">`).join('')}</datalist>` : ''}
      <p class="hint ${guess ? 'hot' : ''}" id="h-${key}">${guess ? `Guess: ${esc(guess)}` : hint}</p>`;
  };
  const name = `maxlength="${LONGEST.name}"`;
  const digits = 'inputmode="numeric" maxlength="6"';
  const measured = (key) => {
    if (!j.summary) return '';
    const v = j.summary[key];
    return `Measured: ${key === 'freefallSeconds' ? seconds(v) : showHeight(v, unit)}. Leave it empty to use that.`;
  };
  const people = namesOf('person', { things, uses }).slice(0, 12);
  const fixedTime = j.exit.source === 'audible';
  const place = things.find((t) => t.id === j.shown.place.value);
  return `<form class="pad" id="form" data-id="${isNew ? '' : esc(j.id)}" style="padding-top:20px" novalidate>
      <h1>${isNew ? 'Add a jump' : `Change jump ${numberOf(j)}`}</h1>
      <p class="note" id="problem" role="alert" hidden></p>
      ${j.toCheck ? '<p class="soft">Some fields hold a guess. Saving confirms what is in them.</p>' : ''}
      ${field('number', 'Jump number', digits, { hint: j.numberTyped ? '' : 'Counted on. If you change it, the jumps after it follow.' })}
      ${fixedTime ? `<p class="soft">The audible kept the time: ${when(j.exit)}.</p>` : `<div class="two">
        <div>${field('date', 'Date', 'type="date"')}</div><div>${field('time', 'Time', 'type="time"', { hint: 'May stay empty' })}</div></div>`}
      ${field('place', NAMES.place, name, { list: 'place' })}
      <button type="button" class="plain" data-do="here">${place?.position ? 'It moved: this place is where I am now' : 'This place is where I am now'}</button>
      <p class="hint" id="here" role="status">${esc(hereText || (place?.position ? 'The app knows where this drop zone is.' : 'For the weather, and to fill in the drop zone next time.'))}</p>
      <label for="f-type">${NAMES.type}</label>
      <select id="f-type" name="type"><option value=""></option>${TYPES.map((t) => `<option ${t === values.type ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <p class="hint hot">${j.shown.type.guess ? `Guess: ${esc(j.shown.type.guess)}` : ''}</p>
      ${field('aircraft', NAMES.aircraft, name, { list: 'aircraft' })}
      ${field('gear', NAMES.gear, name, { list: 'gear' })}
      ${field('people', NAMES.people, 'maxlength="1000"', { hint: 'Put a comma between names.' })}
      ${people.length ? `<div class="chips">${people.map((t) => `<button type="button" data-person="${esc(t.name)}">${esc(t.name)}</button>`).join('')}</div>` : ''}
      ${field('exitHeight', `Exit altitude (${unit})`, digits, { hint: measured('exitHeight') })}
      ${field('openingHeight', `Opening altitude (${unit})`, digits, { hint: measured('openingHeight') })}
      ${field('freefallSeconds', 'Freefall time (seconds)', digits, { hint: measured('freefallSeconds') })}
      <label for="f-note">Note</label>
      <textarea id="f-note" name="note" rows="4" maxlength="${LONGEST.note}">${esc(values.note)}</textarea>
      <button class="big" style="margin-top:20px">Save</button>
      <button type="button" class="plain" data-do="leaveForm">Cancel</button>
      ${isNew ? '' : '<button type="button" class="plain hot" data-do="deleteJump">Delete this jump</button>'}
    </form>`;
}

/** One question: which number does the latest jump have? */
export function number({ jump: j }) {
  return `<form class="pad" id="number-form" data-id="${esc(j.id)}" style="padding-top:20px" novalidate>
      <h1>Your jump number</h1>
      <p class="note" id="problem" role="alert" hidden></p>
      <p>Your latest jump here ${when(j.exit) ? `was on ${when(j.exit)}` : 'has no date yet'}. Which number does it have in your logbook?</p>
      <label for="f-number">Number of this jump</label>
      <input id="f-number" name="number" inputmode="numeric" maxlength="6" autocomplete="off" value="${j.number ?? ''}">
      <p class="hint">The other jumps count on from it, before and after.</p>
      <button class="big" style="margin-top:20px">Save</button>
      <button type="button" class="plain" data-do="back">Cancel</button>
    </form>`;
}

/** All names, to correct or remove them. */
export function names({ things, uses, message }) {
  const kinds = Object.entries(KINDS).map(([kind, text]) => {
    const list = namesOf(kind, { things, uses });
    return list.length ? `<h2>${text}</h2>${list.map((t) => {
      const n = uses.get(t.id) ?? 0;
      return `<div class="name"><input aria-label="Name" data-thing="${esc(t.id)}" maxlength="${LONGEST.name}" autocomplete="off" value="${esc(t.name)}">
        ${n ? `<span class="soft">${count(n, 'jump')}</span>` : `<button class="small" data-do="removeThing" data-id="${esc(t.id)}">Remove</button>`}</div>`;
    }).join('')}` : '';
  }).join('');
  return `<div class="pad" style="padding-top:20px"><h1>Names</h1>
      <p id="message" role="status" ${message ? '' : 'hidden'} class="note">${esc(message)}</p>
      <p class="soft">${kinds ? 'A new name counts for all jumps that use it. Only a name without jumps can be removed.' : 'Drop zones, aircraft, gear and people come here when you fill them in at a jump.'}</p>
      ${kinds}</div>`;
}

export const TROUBLE = [
  ['none', 'Nothing'],
  ['break', 'The connection breaks halfway'],
  ['damage', 'A new jump arrives damaged'],
  ['gone', 'New jumps are gone before you fetch'],
  ['silent', 'The audible stops answering'],
  ['air', 'The audible is in the air'],
];

function heightsText(settings, unit) {
  const p = settings.profiles[settings.general.inUse - 1];
  // The last warning is altitude 4. Alarms past the third have no number of their own.
  const all = [...p.alarms.slice(0, 3).map((h, i) => [i + 1, h]), [4, p.lastWarning]];
  return `Preset ${settings.general.inUse}<br>${all.map(([n, h]) => `Altitude ${n}: ${h ? showHeight(h, unit) : 'off'}`).join('<br>')}`;
}

/** A geo: address opens the maps app of the phone. */
const lastPlace = ({ lat, lon, at }) => {
  const spot = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  return `<a href="geo:${spot}?q=${spot}(Audible)">Open in maps</a><br>${when({ utc: at / 1000, offsetMinutes: -new Date(at).getTimezoneOffset() })}`;
};

const PRACTISE = (trouble) => `<h2>Practice</h2>
      <p class="soft" style="margin:0">These buttons work the made-up audible.</p>
      <button class="plain" data-do="another">Make another jump</button>
      <label for="trouble">What goes wrong at the next fetch?</label>
      <select id="trouble">${TROUBLE.map(([v, t]) => `<option value="${v}" ${v === trouble ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <button class="plain" data-do="wipe">Start practice over</button>`;

const BLUETOOTH = `<h2>Bluetooth</h2>
      <p class="soft" style="margin:0">The first time, choose Pair on the audible. Then tap Fetch jumps here, pick "Audible" from the list, and type the code that the audible shows. After opening the app again, you pick it from the list once more.</p>
      <button class="plain" data-do="otherAudible">Pick another audible</button>
      <button class="plain" data-do="wipe" data-confirm="Tap again to wipe the test logbook">Wipe the test logbook</button>`;

export function audible({ space, device, settings, unit, trouble, safe, version, placeAllowed }) {
  const h = device?.hello;
  const faults = h && [
    h.faults.selfTest && 'self-test',
    h.faults.pressureSensor && 'pressure sensor',
    h.faults.memory && 'memory',
    h.faults.watchdogRestart && 'restarted by itself',
  ].filter(Boolean);
  const seen = device && when({ utc: device.seenAt / 1000, offsetMinutes: -new Date(device.seenAt).getTimezoneOffset() });
  const facts = h
    ? [
        ['Last contact', seen],
        ['Battery then', `${h.battery}%`],
        ['Problems', faults.length ? `<span class="hot">${faults.join(', ')}</span>` : 'None reported'],
        ...(settings ? [['In use then', heightsText(settings, unit)]] : []),
        ...(device.lastPlace ? [['Last place', lastPlace(device.lastPlace)]] : []),
        ['Program', esc(h.program)],
      ]
    : [['Last contact', 'None yet']];
  const button = (value, text) => `<button data-unit="${value}" aria-pressed="${unit === value}">${text}</button>`;
  const other = settings && settings.general.unit !== unit;
  return `<div class="pad" style="padding-top:20px;padding-bottom:16px"><h1>Audible</h1></div>
    <dl>${facts.map(([k, v]) => `<div class="info"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <p class="safety" style="margin-top:8px">${SAFETY}</p>
    <div class="pad">
      <h2>Talk to</h2>
      <div class="two" role="group" aria-label="Talk to"><button data-space="practice" aria-pressed="${space.kind === 'practice'}">Made-up audible</button><button data-space="test" aria-pressed="${space.kind === 'test'}">Bluetooth</button></div>
      <p class="soft">Each has its own logbook. ${space.kind === 'test' ? 'This one is for trying the audible on the table. Do not keep real jumps in it yet.' : ''}</p>
      ${h && !placeAllowed ? '<h2>If you lose it</h2><p class="soft" style="margin:0">The app can remember where your phone was when it last talked to the audible. That stays on your phone and in your backup.</p><button class="plain" data-do="allowPlace">Remember the last place</button>' : ''}
      <h2>Show heights in</h2>
      <div class="two" role="group" aria-label="Show heights in">${button('ft', 'Feet')}${button('m', 'Metres')}</div>
      ${other ? `<p class="soft">The audible itself showed ${settings.general.unit === 'ft' ? 'feet' : 'metres'} at the last contact.</p>
        <button class="plain" data-do="changeUnit">Change the audible to ${unit === 'ft' ? 'feet' : 'metres'}</button>` : ''}
      <h2>Your logbook</h2>
      <p class="soft" style="margin:0">${
        safe ? 'Chrome keeps it, also when the phone gets full.' : 'Chrome may clear it when the phone gets full. Putting the app on the home screen helps.'
      } Clearing the data of this site always wipes it, so keep a backup.</p>
      <a class="plain" href="#backup">Backup and export</a>
      <a class="plain" href="#names">Drop zones, gear and people</a>
      <p class="soft">For the weather, the app asks Open-Meteo.com about the place and day of a jump. It sends the place, to about a kilometre, and the day. The weather needs internet.</p>
      ${space.kind === 'practice' ? PRACTISE(trouble) : BLUETOOTH}
      <p class="soft">Version ${esc(version)}</p>
    </div>`;
}

export function backup({ jumps, lastBackup, notBackedUp, canSend, busy, message, waiting }) {
  const off = busy ? 'disabled' : '';
  const local = (ms) => when({ utc: ms / 1000, offsetMinutes: -new Date(ms).getTimezoneOffset() });
  const last = lastBackup ? `${local(lastBackup)}${notBackedUp ? `. ${count(notBackedUp, 'jump')} changed since then.` : ''}` : 'None yet';
  if (waiting) {
    return `<div class="pad" style="padding-top:20px"><h1>Restore this backup?</h1>
      <p>Made on ${local(waiting.madeAt)}, with ${count(waiting.total, 'jump')}. ${
        waiting.fresh ? `${count(waiting.fresh, 'jump')} ${waiting.fresh === 1 ? 'is' : 'are'} not in your logbook yet.` : 'All of them are in your logbook already.'
      }</p>
      <p>The jumps are added. Nothing in your logbook is removed. If a jump is in both, the copy that was changed last stays.</p>
      ${waiting.otherOwner ? '<p class="safety" style="margin:0 0 16px">This backup was made in another logbook. Restore it only if those jumps are yours.</p>' : ''}
      <button class="big" data-do="restore" ${off}>Restore</button>
      <button class="plain" data-do="cancelRestore" ${off}>Cancel</button></div>`;
  }
  return `<div class="pad" style="padding-top:20px"><h1>Backup</h1>
      <p id="message" role="status" ${message ? '' : 'hidden'} class="note">${esc(message)}</p>
      <p><strong>Last backup:</strong> ${last}</p>
      ${canSend ? `<button class="big" data-do="sendBackup" ${off}>Send backup to…</button>
      <p class="soft">For example to Google Drive or your own mail. Then you still have it if you lose your phone.</p>` : ''}
      <button class="${canSend ? 'plain' : 'big'}" data-do="saveBackup" ${off}>Save backup on this phone</button>
      <p class="soft">It goes to your downloads. Keep the file to yourself: it holds your whole logbook and the key that shows it is yours.</p>
      <h2>Restore</h2>
      <label class="plain file" for="file">Choose a backup file</label>
      <input id="file" type="file" accept=".txt,.json,text/plain,application/json" ${off}>
      <h2>Table for Excel</h2>
      <p class="soft" style="margin-top:0">A CSV file with one line per jump, in the unit the app shows now. It is not a backup.</p>
      ${canSend ? `<button class="plain" data-do="sendCsv" ${off || (jumps.length ? '' : 'disabled')}>Send table to…</button>` : ''}
      <button class="plain" data-do="saveCsv" ${off || (jumps.length ? '' : 'disabled')}>Save table on this phone</button>
    </div>`;
}
