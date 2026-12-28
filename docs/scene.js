const canvas = document.querySelector('#landscape');
const ctx = canvas.getContext('2d');
const ink = '#19132d';
const snowbanks = [[.82, '#9e87ed'], [.88, '#c6baff'], [.93, '#eeeaff']]
  .map(([edge, color]) => ({ start: edge, bend: 1.9 - edge, end: edge - .025, color }));
const foreground = snowbanks[snowbanks.length - 1];
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const guestObstacles = document.querySelectorAll('main .machine, main .mascot, main .lever, main .hint');
let seed;

const guestLayer = document.createElement('div');
guestLayer.setAttribute('aria-hidden', 'true');
Object.assign(guestLayer.style, {
  position: 'absolute', overflow: 'hidden', pointerEvents: 'none',
});
canvas.after(guestLayer);

const guests = [
  { image: 'peek-raccoon.svg', side: 'left', delay: 700 },
  { image: 'peek-axolotl.svg', side: 'right', delay: 4700 },
].map(({ image, side, delay }) => {
  const opening = document.createElement('div');
  opening.hidden = true;
  opening.style.position = 'absolute';
  const sticker = document.createElement('img');
  sticker.src = new URL(image, import.meta.url).href;
  sticker.alt = '';
  sticker.width = 128;
  sticker.height = 116;
  Object.assign(sticker.style, { display: 'block', width: '100%', height: 'auto' });
  opening.append(sticker);
  guestLayer.append(opening);
  return { side, delay, opening, sticker, animation: null };
});

function syncGuestMotion() {
  const hidden = 'translateY(100%)';
  const raised = 'translateY(0)';
  for (const guest of guests) {
    guest.animation?.cancel();
    guest.animation = null;
    if (reducedMotion.matches || !guest.sticker.animate) continue;
    guest.animation = guest.sticker.animate([
      { transform: hidden, offset: 0, easing: 'cubic-bezier(.16,.78,.28,1)' },
      { transform: raised, offset: .039 },
      { transform: raised, offset: .11, easing: 'ease-in-out' },
      { transform: 'translateY(9%)', offset: .125, easing: 'ease-out' },
      { transform: raised, offset: .143 },
      { transform: raised, offset: .205, easing: 'cubic-bezier(.5,0,.9,.45)' },
      { transform: hidden, offset: .239 },
      { transform: hidden, offset: 1 },
    ], { duration: 12800, delay: guest.delay, iterations: Infinity, fill: 'both' });
  }
}

function positionGuests(w, h) {
  guestLayer.hidden = !w || !h;
  if (guestLayer.hidden) return;
  const origin = canvas.getBoundingClientRect();
  const left = canvas.offsetLeft;
  const top = canvas.offsetTop;
  const obstacles = [...guestObstacles].map(element => element.getBoundingClientRect())
    .filter(rect => rect.width && rect.height);
  Object.assign(guestLayer.style, {
    left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px`,
  });

  function snowY(x) {
    const t = x / w, u = 1 - t;
    return h * (foreground.start * u * u + 2 * foreground.bend * u * t + foreground.end * t * t);
  }

  const inset = Math.round(Math.max(4, Math.min(24, w * .016)));
  const preferred = Math.round(Math.max(52, Math.min(122, w * .085)));
  const gap = 4;
  for (const { side, opening } of guests) {
    let fits = false;
    for (let size = preferred; size >= 36; size -= 4) {
      const x = side === 'left' ? inset : w - inset - size;
      const start = snowY(x), middle = snowY(x + size / 2), end = snowY(x + size);
      // Recover the control point so the clip follows the painted bank exactly.
      const bend = 2 * middle - (start + end) / 2;
      const bottom = Math.max(start, bend, end);
      const y = Math.floor(bottom - size * .82);
      if (obstacles.some(rect =>
        origin.left + x + size + gap > rect.left && origin.left + x - gap < rect.right
        && origin.top + y - gap < rect.bottom && origin.top + bottom + gap > rect.top
      )) continue;
      Object.assign(opening.style, {
        left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${Math.ceil(bottom - y)}px`,
        clipPath: `path("M0 0H${size}V${end - y}Q${size / 2} ${bend - y} 0 ${start - y}Z")`,
      });
      fits = true;
      break;
    }
    opening.hidden = !fits;
  }
}

function random() {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return seed / 4294967296;
}

function path(d, color, outline, weight) {
  const shape = new Path2D(d);
  if (color) {
    ctx.fillStyle = color;
    ctx.fill(shape);
  }
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = weight;
    ctx.stroke(shape);
  }
}

function dot(x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function flake(x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 20, size / 20);
  ctx.rotate(random());
  for (let i = 0; i < 6; i++) {
    path('M0 0V20M-5 13L0 9L5 13', null, color, 3);
    ctx.rotate(Math.PI / 3);
  }
  ctx.restore();
}

function lights(width, height) {
  const colors = ['#ff4f89', '#ffc833', '#9ffe72', '#6ce5ff'];
  ctx.save();
  ctx.scale(width / 400, height / 200);
  path('M-10 110Q190 198 400 -14', null, ink, 5);
  for (let i = 0; i < 8; i++) {
    const t = (i + .4) / 8;
    ctx.save();
    ctx.translate(-10 + 400 * t + 10 * t * t, 110 + 176 * t - 300 * t * t);
    ctx.rotate(.4 - 1.4 * t + random() * .28);
    ctx.fillStyle = ink;
    ctx.fillRect(-6, -2, 12, 14);
    path('M-6 10C-18 25 -6 40 0 40C6 40 18 25 6 10Z', colors[i % 4], ink, 4);
    path('M-4 17L-4 23', null, '#fff', 3);
    ctx.restore();
  }
  ctx.restore();
}

function pine(x, y, height, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(height / 100, height / 100);
  path('M0 -100L-20 -59L-13 -60L-30 -30L-21 -31L-40 0H40L21 -32L30 -30L12 -61L21 -59Z', color);
  ctx.restore();
}

function paint() {
  seed = 552;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio, 2);
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  ctx.scale(ratio, ratio);
  ctx.lineJoin = ctx.lineCap = 'round';
  const scale = Math.min(w / 1300, h / 810, 1.6);
  const sky = ctx.createRadialGradient(w / 2, h * .65, 0, w / 2, h * .6, Math.max(w * .55, h * .7));
  sky.addColorStop(0, '#9160f4');
  sky.addColorStop(.58, '#472789');
  sky.addColorStop(1, '#1e1348');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h * .61);
  const reach = Math.max(w, h);
  for (let i = 0; i < 30; i++) {
    ctx.rotate(Math.PI / 15);
    path(`M0 0L${reach} 0v${reach * .095}Z`, '#1706361c');
  }
  ctx.restore();
  for (let i = 0; i < w * h / 2200; i++) {
    const x = random() * w, y = random() * h;
    if (i % 16 === 0) {
      ctx.save();
      ctx.translate(x, y);
      path('M0-9Q1-1 6 0Q1 1 0 9Q-1 1-6 0Q-1-1 0-9', '#fbf4ffb0');
      ctx.restore();
    } else dot(x, y, random() ** 3 * 2 + .75, '#fffaff80');
  }
  if (w >= 711) {
    const strand = Math.min(390 * scale, w * .23);
    lights(strand, Math.max(175, 197 * scale));
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    lights(strand, Math.max(185, 203 * scale));
    ctx.restore();
  }
  for (const [x, y, size] of [[.06,.4,21],[.29,.29,15],[.89,.32,19],[.94,.72,24],[.24,.78,14],[.73,.86,13]]) {
    flake(w * x, h * y, size * Math.max(.6, scale), '#c9b8ff99');
  }
  for (const [layer, color] of ['#40257a', '#281957'].entries()) {
    const step = Math.max(32, 75 * scale);
    for (let x = 0; x < w + step; x += step * .7) {
      const slope = Math.abs(x / w - .5) * 2;
      pine(x, h, step * (1.3 + random() + slope ** 3 * 2.5 - layer * .9), color);
    }
  }
  for (const { start, bend, end, color } of snowbanks) {
    path(`M0 ${h * start}Q${w * .5} ${h * bend} ${w} ${h * end}V${h}H0Z`, color);
  }
  positionGuests(w, h);
}

reducedMotion.addEventListener('change', syncGuestMotion);
syncGuestMotion();
new ResizeObserver(paint).observe(canvas);
