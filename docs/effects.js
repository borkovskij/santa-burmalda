export function scatterCoins(machine) {
  const width = machine.clientWidth;
  for (let i = 0; i < 18; i++) {
    const coin = document.createElement('i');
    coin.className = 'coin flying';
    machine.append(coin);
    const x = width * ((i % 2 ? 1 : -1) * (.2 + Math.random() * .52));
    const height = width * (.32 + Math.random() * .25);
    const frames = Array.from({length: 17}, (_, step) => {
      const t = step / 16;
      const y = t * (4 * height * (t - 1) + width * .55 * t);
      return {
        transform: `translate(${x * t}px, ${y}px) rotate(${t * 210}deg) rotateY(${t * 720}deg)`,
        opacity: Math.min(1, (1 - t) * 5),
      };
    });
    const flight = coin.animate(frames, {duration: 950 + Math.random() * 260, delay: i * 10, fill: 'both'});
    flight.onfinish = () => coin.remove();
  }
}

const colors = ['#ff5876', '#ffdb35', '#82fff0', '#b5ff4d', '#faf3ff'];

function confetti(ctx, width, height) {
  const pieces = Array.from({length: 130}, (_, i) => ({
    x: Math.random() * width, y: -Math.random() * height * .8,
    speed: height * (.5 + Math.random() * .4), color: colors[i % colors.length],
  }));
  return time => {
    for (const piece of pieces) {
      const y = piece.y + time * piece.speed;
      ctx.fillStyle = piece.color;
      ctx.fillRect(piece.x + Math.sin(y / 65) * 28, y, 8, Math.cos(y / 22) * 15);
    }
  };
}

function fireworks(ctx, width, height) {
  const radius = Math.min(width * .29, height * .25);
  const bursts = Array.from({length: 12}, (_, i) => ({
    x: width * (i % 2 ? .82 : .18) + (Math.random() - .5) * radius,
    y: height * (.13 + Math.random() * .65),
    color: i % 3 ? '#ffdb35' : colors[i % colors.length],
    sparks: Array.from({length: 52}, (_, index) => {
      const angle = index * Math.PI / 26;
      const speed = (.35 + Math.random() * .75) * radius;
      return [Math.sin(angle) * speed, Math.cos(angle) * speed];
    }),
  }));
  ctx.lineCap = 'round';
  return time => {
    bursts.forEach((burst, index) => {
      const age = time - index * .29;
      if (age < 0 || age > 1) return;
      const distance = 1 - (1 - age) ** 3;
      const y = burst.y + radius * age ** 2 * .42;
      ctx.globalAlpha = 1 - age ** 2;
      ctx.strokeStyle = burst.color;
      ctx.lineWidth = 3.5 - age * 2;
      ctx.beginPath();
      for (const [dx, dy] of burst.sparks) {
        const tail = Math.max(0, distance - .16 * (1 - age));
        ctx.moveTo(burst.x + dx * tail, y + dy * tail);
        ctx.lineTo(burst.x + dx * distance, y + dy * distance);
      }
      ctx.stroke();
    });
  };
}

export function celebrate(canvas, tier) {
  if (tier !== 'medium' && tier !== 'jackpot') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.hidden = false;
  const {clientWidth: width, clientHeight: height} = canvas;
  const scale = Math.min(2, devicePixelRatio);
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  const draw = (tier === 'jackpot' ? fireworks : confetti)(ctx, width, height);
  const start = performance.now();
  function frame(now) {
    const time = (now - start) / 1000;
    ctx.clearRect(0, 0, width, height);
    if (time > 4.3) {
      canvas.hidden = true;
      return;
    }
    draw(time);
    requestId = requestAnimationFrame(frame);
  }
  let requestId = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(requestId);
    canvas.hidden = true;
  };
}
