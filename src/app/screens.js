// What each screen looks like. Every function takes data and returns HTML.

import { showHeight } from '../heights.js';
import { readCurve } from '../audible/messages.js';
import { alarmPoints, curveSvg } from './curve.js';
import { count, esc, kmh, minutes, when } from './format.js';

export const SAFETY = '<strong>An extra cue only.</strong> The audible never replaces a visual altimeter.';
const PRACTICE = '<span class="practice">Practice, with made-up jumps</span>';

const link = (jump) => `#jump-${jump.id}`;

const dateText = (jump) => {
  const text = when(jump.exit);
  if (!text) return '<small class="hot">Date needed</small>';
  return `<small>${text}${jump.exit.source === 'calculated' ? ', calculated' : ''}</small>`;
};

/** The heights set for the preset of this jump, if the app has read those settings. */
const profileOf = (jump, settings) => settings?.profiles[jump.summary.preset - 1];

function curve(jump, { width, height, unit, settings }) {
  if (jump.curveState === 'none') return height > 150 ? '<p class="none">The audible no longer has the curve of this jump.</p>' : '';
  if (jump.curveState === 'wanted') return height > 150 ? '<p class="none">The curve did not arrive yet. Fetch again to get it.</p>' : '';
  const points = readCurve(jump.curve);
  const s = jump.summary;
  const alarms = s.freefallAlarms.map((i) => profileOf(jump, settings)?.alarms[i]).filter(Boolean);
  const dots = alarmPoints(points, alarms, s.landingDifference, s.freefallSeconds + 1);
  return curveSvg(points, { width, height, unit, dots });
}

export function welcome() {
  return `<div class="welcome">
    <h1>Your jumps, from your audible</h1>
    <p>${SAFETY}</p>
    <p>Always jump with a visual altimeter and decide by that one.</p>
    <p>This is a practice version. Its audible and its jumps are made up.</p>
    <button class="big" data-do="welcome">I understand</button>
  </div>`;
}

/** One line about the backup, or nothing if all is in it. */
function backupLine({ jumps, notBackedUp }) {
  if (!jumps.length) return '<a class="line" href="#backup">Restore a backup</a>';
  if (!notBackedUp) return '';
  return `<a class="line" href="#backup">${count(notBackedUp, 'jump')} ${notBackedUp === 1 ? 'is' : 'are'} not in a backup yet</a>`;
}

export function logbook({ jumps, status, busy, unit, width, notBackedUp }) {
  const latest = jumps.find((j) => j.curveState === 'whole');
  return `<div class="slab">${PRACTICE}
      <h1>${jumps.length ? count(jumps.length, 'jump') : 'No jumps yet'}</h1>
      <p id="status" role="status">${esc(status)}</p>
      <button class="big" data-do="fetch" ${busy ? 'disabled' : ''}>Fetch jumps</button>
      ${latest ? curve(latest, { width, height: 110, unit }) : ''}
    </div>
    ${backupLine({ jumps, notBackedUp })}
    ${jumps.map((j) => `<a class="row" href="${link(j)}">
      <span class="n">${j.jumpId}</span>
      <span><b>Preset ${j.summary.preset}</b>${dateText(j)}</span>
      <span class="r">${showHeight(j.summary.exitHeight, unit)}<br>${Math.round(j.summary.freefallSeconds)} s</span></a>`).join('')}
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

export function jump({ jump: j, settings, unit, width }) {
  const s = j.summary;
  const facts = [
    ['Exit', showHeight(s.exitHeight, unit)],
    ['Opening', showHeight(s.openingHeight, unit)],
    ['Freefall', `${Math.round(s.freefallSeconds)} s`],
    ['Average', kmh(s.averageSpeed)],
    ['Top speed', kmh(s.topSpeed)],
    ['Canopy', `${minutes(s.canopySeconds)} min`],
  ];
  const remarks = [
    s.flags.fellAgain && 'Fell again after opening: possibly a cutaway.',
    s.flags.sensorFault && 'The audible reported a sensor fault on this jump.',
    s.flags.restartedInAir && 'The audible restarted in the air.',
    s.flags.batteryLow && 'The battery was low.',
    s.flags.logIncomplete && 'A part of the log is missing.',
  ].filter(Boolean);
  const time = when(j.exit);
  return `<div class="slab">
      <button class="back" data-do="back">Back to logbook</button>
      <h1>Jump ${j.jumpId}: Preset ${s.preset}</h1>
      <p>${time ? time + (j.exit.source === 'calculated' ? ', calculated from the time since switching on' : '') : 'Date needed'}</p>
      ${curve(j, { width, height: 190, unit, settings })}
    </div>
    ${time ? '' : '<p class="safety">The audible was switched off before it met your phone, so it lost the time. Filling in the date is not possible yet.</p>'}
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd class="n">${v}</dd></div>`).join('')}</dl>
    <div class="pad">
      <p style="margin:0">${soundedText(j, settings, unit)} ${
        s.lastWarningSeconds ? `Altitude 4, the last warning, sounded for ${s.lastWarningSeconds} s.` : 'Altitude 4, the last warning, did not sound.'
      }</p>
      ${remarks.map((r) => `<p class="hot" style="margin:8px 0 0">${r}</p>`).join('')}
    </div>`;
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

export function audible({ device, settings, unit, trouble, safe, version }) {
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
        ['Program', esc(h.program)],
      ]
    : [['Last contact', 'None yet']];
  const button = (value, text) => `<button data-unit="${value}" aria-pressed="${unit === value}">${text}</button>`;
  const other = settings && settings.general.unit !== unit;
  return `<div class="pad" style="padding-top:20px;padding-bottom:16px"><h1>Audible</h1></div>
    <dl>${facts.map(([k, v]) => `<div class="info"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <p class="safety" style="margin-top:8px">${SAFETY}</p>
    <div class="pad">
      <h2>Show heights in</h2>
      <div class="two" role="group" aria-label="Show heights in">${button('ft', 'Feet')}${button('m', 'Metres')}</div>
      ${other ? `<p class="soft">The audible itself shows ${settings.general.unit === 'ft' ? 'feet' : 'metres'}.</p>` : ''}
      <h2>Your logbook</h2>
      <p class="soft" style="margin:0">${
        safe ? 'Chrome keeps it, also when the phone gets full.' : 'Chrome may clear it when the phone gets full. Putting the app on the home screen helps.'
      } Clearing the data of this site always wipes it, so keep a backup.</p>
      <a class="plain" href="#backup">Backup and export</a>
      <h2>Practice</h2>
      <p class="soft" style="margin:0">These buttons work the made-up audible.</p>
      <button class="plain" data-do="another">Make another jump</button>
      <label for="trouble">What goes wrong at the next fetch?</label>
      <select id="trouble">${TROUBLE.map(([v, t]) => `<option value="${v}" ${v === trouble ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <button class="plain" data-do="wipe">Start practice over</button>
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
