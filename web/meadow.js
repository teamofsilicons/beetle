// A small strip of grass for the sign-in page. Draw from the ground up, in a
// fixed height of 280 units so a phone gets fewer plants, not thinner ones.
export function plant(meadow) {
  const layers = Array.from({ length: 3 }, () => meadow.appendChild(document.createElement('canvas')));
  const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const scale = height / 280;
    layers.forEach((layer, depth) => {
      layer.width = Math.round(width * ratio);
      layer.height = Math.round(height * ratio);
      const ctx = layer.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(scale * ratio, 0, 0, -scale * ratio, 0, layer.height);
      draw(ctx, width / scale, depth);
    });
  });
  observer.observe(meadow);
  return () => observer.disconnect();
}

const grass = [
  ['#c5c790', '#d1be7a', '#b4bd8d', '#d6cc93', '#a8b489'],
  ['#9a9f58', '#9ca86d', '#b4ae6a', '#808e54', '#71834a'],
  ['#636f38', '#4b6336', '#8b974f', '#778645', '#355338'],
];

function draw(ctx, width, depth) {
  // Keep the same meadow through reloads and mobile browser bar resizes.
  let seed = 113 + depth;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const between = (a, b) => a + (b - a) * random();
  const pick = (list) => list[Math.floor(random() * list.length)];
  const height = (x) => 82 + 165 * Math.pow(Math.abs(2 * x / width - 1), 2.2)
    + 12 * Math.sin(x * .027) + 6 * Math.sin(x * .053);

  function blade(x, y, reach, lean, thickness) {
    const bend = lean * between(-.16, .48);
    const mid = reach * between(.62, 1.15);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + bend - thickness, y + mid, x + lean, y + reach);
    ctx.quadraticCurveTo(x + bend + thickness, y + mid, x + thickness, y);
    ctx.fill();
  }

  // Draw the end of a bent stem in its own frame, pointing along the curve.
  function stem(x, length, lean, tip) {
    ctx.beginPath();
    ctx.moveTo(x, -4);
    ctx.quadraticCurveTo(x, length * .62, x + lean, length);
    ctx.stroke();
    ctx.save();
    ctx.translate(x + lean, length);
    ctx.rotate(-Math.atan2(lean, length * .38));
    tip();
    ctx.restore();
  }

  function seeds() {
    const size = between(.47, 1.09);
    ctx.scale(size, size);
    ctx.lineWidth = .7;
    const count = Math.floor(between(7, 15));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, count * 2.3);
    ctx.stroke();
    for (let j = 0; j < count; j++) {
      const side = j % 2 ? -1 : 1;
      const y = j * 2.3;
      const w = side * (1 - j / count * .6);
      blade(0, y, 8, w * 3.2, 1.75);
      ctx.beginPath();
      ctx.moveTo(w * 2, y + 6);
      ctx.lineTo(w * 5, y + between(10, 17));
      ctx.stroke();
    }
  }

  function flower() {
    const size = between(.75, 1.24);
    ctx.scale(size, size * between(.55, 1));
    ctx.fillStyle = '#fffdf1';
    for (let j = 0; j < 11; j++) {
      ctx.rotate(Math.PI * 2 / 11);
      ctx.beginPath();
      ctx.ellipse(0, 5.2, 1.55, between(3.5, 5), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#cd7c18';
    ctx.beginPath();
    ctx.arc(0, 0, 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2b638';
    ctx.beginPath();
    ctx.arc(-.5, .7, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  const palette = grass[depth];
  if (depth === 0) {
    const moss = ctx.createLinearGradient(0, 0, 0, 115);
    moss.addColorStop(0, '#718244');
    moss.addColorStop(.58, '#b4b87b52');
    moss.addColorStop(1, '#d3c38600');
    ctx.fillStyle = moss;
    ctx.fillRect(0, 0, width, 115);
  }
  for (let x = -20; x < width + 20; x += between(3, 10)) {
    const length = height(x) * between(.26, .81) * (1 - depth * .15);
    const lean = between(-.32, .3) + .14 * Math.sin(x / 64);
    ctx.globalAlpha = between(.4, .85);
    ctx.fillStyle = pick(palette);
    for (let j = 0; j < 5; j++) {
      blade(x, -4, length * between(.48, 1.12), length * (lean + between(-.44, .44)), between(.8, 4.4));
    }
  }
  for (let x = 0; x < width; x += between(19, 56)) {
    const length = height(x) * between(.42, 1.03) * (1 - depth * .14);
    const lean = length * between(-.42, .4);
    ctx.globalAlpha = between(.6, 1);
    ctx.strokeStyle = ctx.fillStyle = pick(palette);
    ctx.lineWidth = between(.8, 1.5);
    blade(x + lean * .1, length * .35, length * .38, length * between(-.37, .37), 2.3);
    stem(x, length, lean, seeds);
  }
  if (depth === 1) {
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#72803e';
    for (let x = 72; x < width; x += between(120, 215)) {
      const length = height(x) * between(.5, .75);
      const count = Math.floor(between(2, 4));
      for (let i = 0; i < count; i++) {
        stem(x + i * 5, length * between(.68, 1.17), (i - 1) * 20 + between(-4, 4), flower);
      }
    }
  }

  // One small ladybird on a blade in the foreground.
  if (depth === 2) {
    ctx.globalAlpha = 1;
    ctx.translate(width * .83, 156);
    ctx.fillStyle = '#657b3e';
    ctx.beginPath();
    ctx.moveTo(54, -160);
    ctx.bezierCurveTo(52, -60, 22, -1, -26, 12);
    ctx.bezierCurveTo(20, 6, 60, -53, 62, -160);
    ctx.fill();
    ctx.rotate(-.52);
    const spot = (x, y, r, color = '#282a1b') => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    spot(-5, 3, 3.3);
    ctx.fillStyle = '#c14821';
    ctx.beginPath();
    ctx.arc(0, 1, 6.5, 0, Math.PI);
    ctx.fill();
    spot(-2, 4, 1);
    spot(2, 6, 1);
    spot(4, 3, 1.2);
    spot(-2, 6, .65, '#ffcc94');
  }
}
