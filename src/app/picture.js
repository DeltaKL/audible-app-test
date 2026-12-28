// The picture of a milestone, to share. Made on the phone, nothing is sent.

export const SIZE = { width: 1080, height: 1350 };
const [INK, SLAB, DEEP] = ['#fff', '#b4461a', '#8e3410'];
const TITLE = '"Barlow Condensed", sans-serif';
const TEXT = 'Barlow, sans-serif';

function wrap(ctx, text, width) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (ctx.measureText(longer).width <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines.filter(Boolean);
}

/** Draws on a canvas. `extra` is a line the owner typed in. */
export async function drawPicture(canvas, { me, line, facts, from, to, extra = '', practice }) {
  await Promise.all([`700 100px ${TITLE}`, `400 40px ${TEXT}`, `600 40px ${TEXT}`].map((font) => document.fonts.load(font)));
  const { width, height } = Object.assign(canvas, SIZE);
  const ctx = canvas.getContext('2d');
  const left = 80;
  const room = width - 2 * left;
  ctx.fillStyle = SLAB;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = INK;
  let y = 90;
  if (practice) {
    ctx.font = `600 34px ${TEXT}`;
    ctx.fillText('Practice, with made-up jumps', left, y);
    y += 20;
  }
  let size = 150;
  let lines;
  do {
    size -= 6;
    ctx.font = `700 ${size}px ${TITLE}`;
    lines = wrap(ctx, me, room);
  } while (lines.length > 3 && size > 80);
  for (const text of lines) ctx.fillText(text, left, (y += size));
  y += 24;
  ctx.font = `400 46px ${TEXT}`;
  for (const text of [facts, line].flatMap((t) => wrap(ctx, t, room))) ctx.fillText(text, left, (y += 60));
  if (extra) {
    ctx.font = `600 46px ${TEXT}`;
    for (const text of wrap(ctx, extra, room).slice(0, 2)) {
      // One long word: make it fit.
      ctx.fillText(text, left, (y += 64), room);
    }
  }

  // The fall, in the space that is left.
  const top = Math.max(y + 140, 800);
  const low = 1190;
  const start = [150, top];
  const end = [540, low - 40];
  const path = () => {
    ctx.moveTo(0, top);
    ctx.lineTo(...start);
    ctx.bezierCurveTo(300, top, 390, end[1] - 10, ...end);
    ctx.lineTo(width, low + 25);
  };
  ctx.beginPath();
  path();
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.fillStyle = DEEP;
  ctx.fill();
  ctx.beginPath();
  path();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 14;
  ctx.stroke();
  ctx.fillStyle = INK;
  if (from) {
    for (const [cx, cy] of [start, end]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.font = `600 46px ${TEXT}`;
    ctx.fillText(from, left, top - 42);
    ctx.fillText(to, end[0] + 40, end[1] - 32);
  }
  ctx.font = `400 38px ${TEXT}`;
  ctx.fillText('Audible logbook', left, height - 60);
}

export const pictureFile = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
