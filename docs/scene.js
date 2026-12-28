const canvas = document.querySelector('#landscape');
const ctx = canvas.getContext('2d');
const ink = '#19132d';
let seed;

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
  for (const [y, color] of [[.82, '#9e87ed'], [.88, '#c6baff'], [.93, '#eeeaff']]) {
    path(`M0 ${h*y}Q${w*.5} ${h*(1.9-y)} ${w} ${h*(y-.025)}V${h}H0Z`, color);
  }
}

new ResizeObserver(paint).observe(canvas);
