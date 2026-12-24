// A tiny light display. One logical pixel per phosphor, including the empty
// cells. The CSS mask does the work of shaping the dots at screen resolution.
export function illuminate(stage, mark) {
  const screen = document.createElement('div');
  screen.className = 'signin-screen';
  screen.setAttribute('aria-hidden', 'true');
  const bloom = document.createElement('canvas');
  const dots = document.createElement('canvas');
  const glow = bloom.getContext('2d');
  const ctx = dots.getContext('2d');
  if (!glow || !ctx || !CSS.supports('mask-image', 'radial-gradient(black, transparent)')) throw Error('No dot display');
  screen.append(bloom, dots);

  const wings = document.createElement('button');
  wings.type = 'button';
  wings.setAttribute('aria-label', 'Spread the beetle’s wings');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const { signal } = events;
  let pitch, x, y, garden;
  let pointer, trail = [], sparks = [], seeds = [], dawn = -Infinity, timer;
  let stillOpen = false;
  if (reduced.matches) wings.setAttribute('aria-pressed', 'false');

  function resize() {
    const box = stage.getBoundingClientRect();
    const beetle = mark.getBoundingClientRect();
    if (!box.width || !beetle.height) return;
    pitch = Math.max(3, Math.round(beetle.height / 26));
    x = Math.ceil(box.width / (2 * pitch));
    y = Math.ceil((beetle.top - box.top + beetle.height / 2) / pitch);
    const left = Math.round(box.width / 2 - (x + .5) * pitch);
    const top = Math.round(beetle.top - box.top + beetle.height / 2 - (y + .5) * pitch);
    dots.width = bloom.width = 2 * x + 1;
    dots.height = bloom.height = Math.ceil((box.height - top) / pitch);
    Object.assign(screen.style, {
      left: left + 'px', top: top + 'px',
      width: dots.width * pitch + 'px', height: dots.height * pitch + 'px',
    });
    screen.style.setProperty('--pitch', pitch + 'px');
    screen.style.setProperty('--center', (y + .5) * pitch + 'px');
    const room = box.bottom - mark.parentElement.getBoundingClientRect().bottom;
    garden = meadow(x, dots.height - y, Math.floor((room - 16) / pitch));
    ctx.translate(x, y);
    pointer = null;
    trail = [];
    sparks = [];
    seeds = [];
    paint();
  }

  function cell(event) {
    const rect = screen.getBoundingClientRect();
    return { x: Math.floor((event.clientX - rect.left) / pitch) - x,
      y: Math.floor((event.clientY - rect.top) / pitch) - y, time: performance.now() };
  }

  function light(event) {
    if (reduced.matches) return;
    if (event.target.closest('.signin-continue, .invite-teaser')) return release();
    const p = cell(event);
    if (pointer && p.x === pointer.x && p.y === pointer.y) return;
    // Fill in the gaps even on a fast swipe, without keeping a pointer history.
    const from = pointer || p;
    const steps = Math.min(16, Math.max(1, Math.abs(p.x - from.x), Math.abs(p.y - from.y)));
    for (let i = 1; i <= steps; i++) {
      trail.push({ x: Math.round(from.x + (p.x - from.x) * i / steps),
        y: Math.round(from.y + (p.y - from.y) * i / steps), time: p.time });
    }
    if (trail.length > 100) trail.splice(0, trail.length - 100);
    pointer = p;
    if (p.time - from.time > 160 || p === from) paint();
  }
  function release() { pointer = null; }
  function open() {
    if (reduced.matches) {
      stillOpen = !stillOpen;
      wings.setAttribute('aria-pressed', String(stillOpen));
    } else {
      const now = performance.now();
      // A second tap folds the wings without restarting the animation.
      if (now - dawn >= 4700) dawn = now;
      else if (now - dawn > 680 && now - dawn < 3950) dawn = now - 3950;
    }
    paint();
  }
  function plant(event) {
    if (reduced.matches || event.target.closest('button, a, .invite-teaser')) return;
    const p = cell(event);
    sparks = [...sparks.slice(-5), p];
    if (dots.height - y - p.y <= 26) seeds = [...seeds.slice(-4), p];
    paint();
  }

  function paint() {
    clearTimeout(timer);
    if (document.hidden || !garden) return;
    const t = reduced.matches ? 0 : performance.now();
    const age = t - dawn;
    const unfold = stillOpen ? 1 : Math.max(0, Math.min(1, age / 680, (4700 - age) / 750));
    const spread = unfold * unfold * (3 - 2 * unfold);
    ctx.clearRect(-x, -y, dots.width, dots.height);
    seeds = seeds.filter(p => t - p.time < 6900);
    garden(ctx, t, pointer, seeds);
    trail = trail.filter(p => t - p.time < 650);
    for (const p of trail) {
      const life = (t - p.time) / 650;
      ctx.globalAlpha = .62 * (1 - life) ** 2;
      dot(ctx, p.x, p.y, life < .22 ? '#10cb8a' : '#119ed5');
      if ((p.x + 3 * p.y) % 8 === 0) dot(ctx, p.x - 1, p.y - Math.round(life * 5), '#ffb314');
    }
    sparks = sparks.filter(p => t - p.time < 1100);
    for (const p of sparks) {
      const life = (t - p.time) / 1100;
      ctx.globalAlpha = 1 - life;
      star(ctx, p.x, p.y - Math.round(3 * life), 2, '#ffae13');
    }
    ctx.globalAlpha = 1;
    if (spread) sunrise(ctx, t, spread, x, y);
    scarab(ctx, t, pointer, spread);
    glow.clearRect(0, 0, bloom.width, bloom.height);
    glow.drawImage(dots, 0, 0);
    if (!reduced.matches) timer = setTimeout(paint, trail.length || sparks.length || age < 4700 ? 33 : 140);
  }

  function reset() {
    release();
    dawn = -Infinity;
    stillOpen = false;
    if (reduced.matches) wings.setAttribute('aria-pressed', 'false');
    else wings.removeAttribute('aria-pressed');
    trail = [];
    sparks = [];
    seeds = [];
    paint();
  }
  resize();
  stage.prepend(screen);
  mark.append(wings);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  observer.observe(mark.parentElement);
  stage.addEventListener('pointermove', light, { signal, passive: true });
  stage.addEventListener('pointerleave', release, { signal });
  stage.addEventListener('pointercancel', release, { signal });
  stage.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') release(); }, { signal });
  stage.addEventListener('click', plant, { signal });
  wings.addEventListener('click', open, { signal });
  reduced.addEventListener('change', reset, { signal });
  document.addEventListener('visibilitychange', paint, { signal });
  return () => { clearTimeout(timer); observer.disconnect(); events.abort(); };
}

function dot(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

function star(ctx, x, y, r, color) {
  for (let i = -r; i <= r; i++) {
    dot(ctx, x + i, y, color);
    dot(ctx, x, y + i, color);
  }
  if (r > 2) for (const dx of [-1, 1]) for (const dy of [-1, 1]) dot(ctx, x + dx, y + dy, color);
}

// The left half of the shell, from crown to tail. The middle column is
// shared by the two wing cases. All movement stays on the dot grid.
const shell = [
  '..........ggg',
  '........ggggg',
  '.......gggggg',
  '......ggggggg',
  '......ggggggg',
  '......ggggggg',
  '.......gggggg',
  '........ddddd',
  '......ggggggd',
  '.....gggggggd',
  '....ggghhgggd',
  '....gghhggggd',
  '....gghgggggd',
  '...gggggggggd',
  '...gggggggggd',
  '...gggggggggd',
  '...gggggggggd',
  '....ggggggggd',
  '....ggggggggd',
  '....ggggggggd',
  '.....gggggggd',
  '.....gggggggd',
  '......ggggggd',
  '.......gggggd',
  '.........gggg',
];

function scarab(ctx, time, pointer, spread) {
  const near = pointer && Math.hypot(pointer.x, pointer.y) < 16;
  const blink = time % 5500 > 5300;
  const ink = '#00655e';
  const tilt = pointer ? Math.max(-1, Math.min(1, pointer.x / 32)) : 0;
  const jade = ctx.createLinearGradient(-7 + 6 * tilt, -10, 8 + 6 * tilt, 12);
  jade.addColorStop(0, '#95dc0b');
  jade.addColorStop(.36, '#27cb38');
  jade.addColorStop(.63, '#00bd82');
  jade.addColorStop(.88, '#009393');
  jade.addColorStop(1, '#0077bb');
  const look = pointer ? Math.max(-1, Math.min(1, Math.round(pointer.x / 10))) : 0;
  ctx.save();
  ctx.translate(0, near || spread > .5 ? -1 : 0);
  for (const side of [-1, 1]) {
    const foot = (a, b) => dot(ctx, side * a, b, ink);
    const twitch = Math.sin(time / 530 + side * .35) > .86 || near || spread > .5 ? 1 : 0;
    // Front legs curl around the sun, as on the original green mark.
    foot(6, -5); foot(7, -5); foot(8, -6);
    for (let i = -7; i >= -11; i--) foot(9, i);
    foot(8, -11 - twitch); foot(7, -12 - twitch); foot(6, -12 - twitch);
    if (spread > .8) { foot(5, -14); foot(4, -14); }
    const step = Math.sin(time / 820 + side) > .8 || near ? 1 : 0;
    foot(7, -2); foot(8, -2); foot(9, -1); foot(10, -1); foot(11, 0); foot(11, 1);
    foot(12, 2); foot(12, 3); foot(13, 4 - step);
    foot(8, 5); foot(9, 6); foot(10, 7); foot(11, 8); foot(11, 9); foot(11, 10);
    foot(10, 11 - step); foot(9, 11 - step);
    shell.forEach((row, i) => {
      for (let j = 0; j < row.length; j++) {
        const key = row[j];
        if (key === '.' || (j === 12 && side === 1)) continue;
        let fill = key === 'd' ? ink : jade;
        if (key === 'h' && side === -1) fill = '#eaffbd';
        dot(ctx, (12 - j) * side, i - 11, fill);
      }
    });
    ctx.fillStyle = '#034340';
    ctx.fillRect((side === -1 ? -4 : 3) + look, blink ? -7 : -8, 2, blink ? 1 : 2);
  }
  ctx.restore();
  if (spread < .6) {
    ctx.globalAlpha = 1 - spread / .6;
    star(ctx, 16, -10, Math.sin(time / 610) > .6 ? 3 : 2, '#ffac00');
    star(ctx, -18, 4, Math.sin(time / 530) > .55 ? 2 : 1, '#14c39e');
    dot(ctx, 13, -6, '#ffce49');
    dot(ctx, -15, 8, '#8ccb3f');
    ctx.globalAlpha = 1;
  }
}

// Khepri's sun and outstretched wings, with a band of stars behind them.
function sunrise(ctx, t, spread, radius, headroom) {
  const span = (Math.min(40, radius - 4) - 7) * spread;
  const sun = -Math.round(Math.min(headroom - 6, 18) * spread);
  for (let i = 1; i < 108; i++) {
    const a = Math.sin(i * 79) * Math.min(radius, 78);
    const b = -10 + Math.cos(i * 31) * 9 - a * .16 + Math.sin(i * 13) * 3;
    if (Math.abs(a) < 14) continue;
    ctx.globalAlpha = spread * (.45 + .35 * Math.sin(t / 380 + i));
    star(ctx, Math.round(a * spread), Math.round(b), i % 9 === 0 ? 1 : 0, ['#ffb52c', '#6092fd', '#10bfa0'][i % 3]);
  }
  ctx.globalAlpha = spread;
  // Curved gold leading edges and rows of overlapping lapis feathers.
  for (let i = 0; i <= span; i++) {
    const u = i / span;
    const edge = Math.round(-3 - 11 * u * u);
    const length = Math.round(12 * Math.sqrt(1 - u));
    for (let j = 0; j <= length; j++) {
      const ridge = (i + Math.round(j * .45)) % 4 === 0;
      const color = j === 0 || j === 4 ? '#ffae0e' : j < 4 ? '#01c0aa' :
        ridge ? '#135bc5' : j === length ? '#68d7ed' : '#0a9de2';
      dot(ctx, 7 + i, edge + j, color);
      dot(ctx, -7 - i, edge + j, color);
    }
  }
  for (let i = -4; i <= 4; i++) {
    for (let j = -4; j <= 4; j++) {
      if (Math.hypot(i, j) < 4.4) dot(ctx, i, sun + j, j < -1 ? '#ffcf29' : j < 2 ? '#ffad0a' : '#ff7625');
    }
  }
  ctx.globalAlpha = 1;
}

// Petals, centres and highlights. The same flowers keep their place as the
// browser bar comes and goes on a phone.
const poppy = ['.pp.pp.', 'ppppppp', 'ppooopp', '.pooop.', '..ppp..'];
const daisy = ['..ppp..', '.ppppp.', 'pppoopp', 'ppooopp', 'ppooppp', '.ppppp.', '..ppp..'];
const bell = ['p..p..p', 'ppppppp', 'ppppppp', '.ppppp.', '..ppp..'];
const bud = ['.p.', 'pop', '.p.'];

function meadow(radius, floor, room) {
  let seed = 321;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const stems = [];
  const height = x => Math.max(2, Math.min(room - 5, 8 + 11 * (x / radius) ** 2 + 1.5 * Math.sin(x / 6)));
  const greens = ['#009b8a', '#4bba3e', '#8bcf25', '#0eb768'];
  for (let depth = 0; depth < 3; depth++) {
    for (let x = -radius; x <= radius; x++) {
      const h = Math.ceil(height(x) * (.3 + .65 * random()) * (1 - depth * .23));
      const lean = h * (.33 * Math.sin(x / 5) + .9 * (random() - .5));
      stems.push({ x, h, lean, color: greens[Math.floor(random() * greens.length)], depth });
    }
  }

  // Taller flowers at the edges frame the sign-in, a few smaller ones between.
  const plants = radius < 57
    ? [[-.76, 21, poppy, '#ff6352'], [-.33, 10, bud, '#5082ff'], [.28, 9, bud, '#ffa900'], [.73, 18, bell, '#8770ff']]
    : [[-.91, 12, bud, '#ffae10'], [-.776, 22, poppy, '#ff5b52'], [-.58, 11, bud, '#ffa000'],
       [-.439, 14, daisy, '#5297ff'], [-.12, 8, bud, '#ff848a'], [.2, 9, bud, '#6577fe'],
       [.44, 13, poppy, '#ffac00'], [.65, 12, bud, '#ff6e67'], [.831, 21, bell, '#8c69ff'],
       [.94, 15, bud, '#ffa800']];

  return (ctx, t, pointer, seeds) => {
    if (room < 7) return;
    function sway(x, h) {
      const wind = Math.sin(t / 1750 + x / 14) * h * .069;
      if (!pointer) return wind;
      const distance = Math.hypot(pointer.x - x, pointer.y - floor + h);
      return wind + Math.max(0, 1 - distance / 14) * Math.sign(x - pointer.x) * h * .4;
    }
    for (const { x, h, lean, color, depth } of stems) {
      const dx = lean + sway(x, h);
      ctx.globalAlpha = depth === 0 ? .22 : depth === 1 ? .5 : .86;
      ctx.fillStyle = color;
      for (let i = 0; i < h; i++) ctx.fillRect(x + Math.round(dx * (i / h) ** 2), floor - 1 - i, 1, 1);
    }
    ctx.globalAlpha = 1;
    function flower(x, h, head, petals, lean) {
      const bend = sway(x, h) + lean;
      const stem = i => x + Math.round(bend * (i / h) ** 2);
      const leaf = '#00a065';
      for (let i = 1; i < h; i++) dot(ctx, stem(i), floor - i, leaf);
      if (head !== bud && h >= 9) {
        for (const sign of [-1, 1]) {
          const at = Math.round(h * .53) + sign;
          const base = stem(at);
          for (let i = 1; i < 5; i++) {
            const a = base + i * sign;
            const b = floor - at - Math.round(i * .7);
            dot(ctx, a, b, leaf);
            if (i < 4) dot(ctx, a, b - 1, '#5ec431');
            if (i > 1) dot(ctx, a, b + 1, '#00ab67');
          }
        }
      }
      const cx = stem(h);
      const cy = floor - h;
      const shape = h < 9 ? bud : head;
      shape.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          if (row[i] !== '.') dot(ctx, cx + i - (row.length >> 1), cy + j - (shape.length >> 1), row[i] === 'p' ? petals : '#ffe250');
        }
      });
    }
    for (const [fraction, high, head, petals] of plants) {
      const h = Math.min(high, room - 4);
      flower(Math.round(fraction * radius), h, head, petals, -Math.sign(fraction) * h * .1);
    }
    for (const seed of seeds) {
      const age = t - seed.time;
      const full = Math.min(room - 4, Math.max(13, floor - seed.y, height(seed.x) + 3));
      const high = Math.round(full * Math.min(1, age / 600));
      if (high < 1) continue;
      ctx.globalAlpha = Math.min(1, (6900 - age) / 1100);
      const color = ['#ff5893', '#8970ff', '#ff8e14', '#368afd'][Math.abs(seed.x) % 4];
      flower(seed.x, high, age < 550 ? bud : daisy, color, 0);
    }
    ctx.globalAlpha = 1;
  };
}
