// The Alarms screen. What is in use comes only from what the audible reported.
// Changes that are being prepared are always marked as not on the audible yet.

import { LAST, heightsOf, isEmpty, withDraft } from '../alarms.js';
import { settingsProblems } from '../audible/messages.js';
import { showHeight } from '../heights.js';
import { esc, when } from './format.js';
import { SAFETY } from './screens.js';

const local = (ms) => when({ utc: ms / 1000, offsetMinutes: 0 - new Date(ms).getTimezoneOffset() });
export const presetName = (n, labels) => `Preset ${n}${labels?.[n] ? `, ${esc(labels[n])}` : ''}`;

export function alarms({ device, settings, draft, preset, unit, busy, note, offered, canPress }) {
  const off = busy ? 'disabled' : '';
  const message = `<p class="note" id="message" role="status" ${note ? '' : 'hidden'}>${esc(note)}</p>`;
  const press = canPress ? '<button class="plain" data-do="showAudible">Show the made-up audible</button>' : '';
  if (!settings) {
    return `<div class="pad" style="padding-top:20px"><h1>Alarms</h1>${message}
      <p>The app does not know the heights on your audible yet. Read them first.</p>
      <button class="big" data-do="readAudible" ${off}>Read the audible</button>${press}</div>
      <p class="safety">${SAFETY}</p>`;
  }
  const { labels } = device;
  const { general } = settings;
  const wanted = withDraft(settings, draft);
  const problems = settingsProblems(wanted);
  const shown = settings.profiles[preset - 1] ? preset : general.inUse;
  const [old, now] = [settings, wanted].map((s) => heightsOf(s.profiles[shown - 1]));
  const changed = settings.profiles.map((_, i) => Object.keys(draft.heights).some((k) => k.startsWith(`${i + 1}.`)));

  const row = (height, i) => {
    const n = i + 1;
    const button = (what, text, label, blocked) =>
      `<button data-alarm="${n}" data-what="${what}" aria-label="Altitude ${n} ${label}" ${blocked || busy ? 'disabled' : ''}>${text}</button>`;
    const was = height !== old[i] ? `<small class="hot">Now on the audible: ${old[i] ? showHeight(old[i], unit) : 'off'}</small>` : '';
    return `<div class="alarm"><span><b>Altitude ${n}</b>${was}
        ${n === LAST ? '<small>The last warning, always on</small>' : button(height ? 'off' : 'on', height ? 'Switch off' : 'Switch on', height ? 'off' : 'on')}</span>
      ${button('down', '−', 'lower', !height)}<span class="n">${height ? showHeight(height, unit) : 'off'}</span>${button('up', '+', 'higher', !height)}</div>`;
  };

  const p = settings.profiles[shown - 1];
  const fixed = [
    ['Climb beep', p.climbBeep ? showHeight(p.climbBeep, unit) : 'off'],
    ['Canopy beeps', p.canopy.length ? p.canopy.map((h) => showHeight(h, unit)).join(', ') : 'off'],
    ...(p.alarms.length > 3 ? [['More altitudes', p.alarms.slice(3).map((h) => (h ? showHeight(h, unit) : 'off')).join(', ')]] : []),
    ['Slow fall, for wingsuit', p.slowFall ? 'on' : 'off'],
    ['Landing area', general.landingDifference ? `${showHeight(Math.abs(general.landingDifference), unit)} ${general.landingDifference > 0 ? 'higher' : 'lower'} than take-off` : 'same height as take-off'],
  ];

  return `<div class="pad" style="padding-top:20px"><h1>Alarms</h1>${message}
      <p><b>In use when last read, ${local(device.seenAt)}:</b> ${presetName(general.inUse, labels)}.${
        offered ? ' <span class="hot">A change was sent after that. Read the audible to see what it uses now.</span>' : ''
      }</p>
      ${offered || canPress ? `<button class="${offered ? 'big' : 'plain'}" data-do="readAudible" ${off}>Read the audible</button>${press}` : ''}
      ${device.hello.faults.memory ? '<p class="note hot">The audible reports a problem with its memory. Check the heights on the audible itself before you jump.</p>' : ''}
    </div>
    ${general.unit === unit || offered ? '' : `<div class="pad"><p class="note">The audible itself shows ${general.unit === 'ft' ? 'feet' : 'metres'}, and this app ${unit === 'ft' ? 'feet' : 'metres'}. That makes it hard to compare the heights when you accept them.</p>
      <button class="plain" data-do="changeUnit" ${off}>Change the audible to ${unit === 'ft' ? 'feet' : 'metres'}</button></div>`}
    <div class="chips pad" role="group" aria-label="Preset">${settings.profiles.map((_, i) => `<button data-preset="${i + 1}" aria-pressed="${i + 1 === shown}">${i + 1}${changed[i] ? '<span class="hot"> •</span>' : ''}</button>`).join('')}</div>
    <div class="pad"><h2>${presetName(shown, labels)}</h2>
      ${wanted.general.inUse === shown
        ? `<p class="soft" style="margin:0">${general.inUse !== shown ? 'Chosen here, but not in use yet.' : changed[shown - 1] ? 'The audible uses this preset, still with its old heights.' : 'In use on the audible when last read.'}</p>`
        : `<button class="plain" data-do="usePreset" ${off}>Use this preset</button>`}</div>
    ${now.map(row).join('')}
    <div class="pad">
      ${problems.length ? problems.map((t) => `<p class="hot">${esc(t)}</p>`).join('') : `<p><b>${isEmpty(draft) ? 'No changes to send.' : 'Not on the audible yet. It keeps its old heights until you accept the new ones there.'}</b></p>`}
      <button class="big" data-do="sendAlarms" ${busy || problems.length || isEmpty(draft) || offered ? 'disabled' : ''}>Send to the audible</button>
      ${isEmpty(draft) ? '' : `<button class="plain" data-do="dropDraft" ${off}>Throw my changes away</button>`}
      <p class="soft">Heights are above the landing area.</p>
      <label for="label">Your own name for Preset ${shown}</label>
      <input id="label" data-label="${shown}" maxlength="30" autocomplete="off" value="${esc(labels?.[shown] ?? '')}" placeholder="For example Belly">
      <p class="hint">Only in this app. The audible shows the number.</p>
      <h2>Only on the audible itself</h2>
    </div>
    <dl>${fixed.map(([k, v]) => `<div class="info"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <p class="safety">${SAFETY}</p>`;
}

/** Over the screen while the audible waits for its buttons. `drawn` only for the made-up one. */
export function waitingSheet(drawn) {
  return `<div class="card"><h2 id="sheet-title">Now look at the audible</h2>
      <p>Check what its screen says. Centre accepts, and left refuses. Until you accept, it keeps its old heights.</p>
      ${drawn
        ? `<p class="soft">This one is drawn. After centre, press centre again both times that a dot fills.</p>
      <div id="drawn">${drawn}</div>`
        : '<p class="soft">Follow the steps on its screen. You have 60 seconds.</p>'}
      <button class="plain" data-do="hideAudible">Close, and look later</button></div>`;
}
