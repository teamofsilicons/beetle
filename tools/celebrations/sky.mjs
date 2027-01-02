// Where the sun and the moon stand, good to about ten seconds of arc for the moon and a hundredth of a degree for the sun
// (Jean Meeus, Astronomical Algorithms, chapters 25 and 47). Only for working out the dates of celebrations (dates.mjs):
// Beetle itself never runs this. Times are milliseconds, angles degrees.
const RAD = Math.PI / 180;
const sin = (d) => Math.sin(d * RAD);
const cos = (d) => Math.cos(d * RAD);
export const turn = (d) => ((d % 360) + 360) % 360;
export const DAY = 86400e3;
// Seconds the earth's own turning is behind an even clock: near 70 in 2027, and hardly more by 2037.
const LATE = 72;
const centuries = (ms) => ((ms + LATE * 1000) / DAY + 2440587.5 - 2451545) / 36525;

// D, M, M', F and the coefficient, of the moon's longitude.
const MOON = `0 0 1 0 6288774|2 0 -1 0 1274027|2 0 0 0 658314|0 0 2 0 213618|0 1 0 0 -185116|0 0 0 2 -114332|2 0 -2 0 58793|2 -1 -1 0 57066|2 0 1 0 53322|2 -1 0 0 45758|0 1 -1 0 -40923|1 0 0 0 -34720|0 1 1 0 -30383|2 0 0 -2 15327|0 0 1 2 -12528|0 0 1 -2 10980|4 0 -1 0 10675|0 0 3 0 10034|4 0 -2 0 8548|2 1 -1 0 -7888|2 1 0 0 -6766|1 0 -1 0 -5163|1 1 0 0 4987|2 -1 1 0 4036|2 0 2 0 3994|4 0 0 0 3861|2 0 -3 0 3665|0 1 -2 0 -2689|2 0 -1 2 -2602|2 -1 -2 0 2390|1 0 1 0 -2348|2 -2 0 0 2236|0 1 2 0 -2120|0 2 0 0 -2069|2 -2 -1 0 2048|2 0 1 -2 -1773|2 0 0 2 -1595|4 -1 -1 0 1215|0 0 2 2 -1110|3 0 -1 0 -892|2 1 1 0 -810|4 -1 -2 0 759|0 2 -1 0 -713|2 2 -1 0 -700|2 1 -2 0 691|2 -1 0 -2 596|4 0 1 0 549|0 0 4 0 537|4 -1 0 0 520|1 0 -2 0 -487|2 1 0 -2 -399|0 0 2 -2 -381|1 1 1 0 351|3 0 -2 0 -340|4 0 -3 0 330|2 -1 2 0 327|0 2 1 0 -323|1 1 -1 0 299|2 0 3 0 294`
  .split('|').map((x) => x.split(' ').map(Number));

export function sun(ms) {
  const T = centuries(ms);
  const M = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const C = (1.914602 - 0.004817 * T) * sin(M) + (0.019993 - 0.000101 * T) * sin(2 * M) + 0.000289 * sin(3 * M);
  const node = 125.04 - 1934.136 * T;
  return turn(280.46646 + 36000.76983 * T + 0.0003032 * T * T + C - 0.00569 - 0.00478 * sin(node));
}
export function moon(ms) {
  const T = centuries(ms);
  const L = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T;
  const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T;
  const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T * T;
  const N = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T;
  const F = 93.272095 + 483202.0175233 * T - 0.0036539 * T * T;
  const E = 1 - 0.002516 * T;
  let l = 3958 * sin(119.75 + 131.849 * T) + 1962 * sin(L - F) + 318 * sin(53.09 + 479264.29 * T);
  for (const [d, m, n, f, c] of MOON) l += c * E ** Math.abs(m) * sin(d * D + m * M + n * N + f * F);
  return turn(L + l / 1e6 - 0.00478 * sin(125.04 - 1934.136 * T));
}
// How far the moon is ahead of the sun: 0 at new moon, 180 at full moon. A tithi is twelve degrees of it.
export const ahead = (ms) => turn(moon(ms) - sun(ms));
export const tithi = (ms) => Math.floor(ahead(ms) / 12) + 1;               // 1 to 15 waxing, 16 to 30 waning, 30 ends at new moon

// The first time at or after `from` that `angle` passes through `to`.
export function next(angle, to, from, step = DAY) {
  const gap = (t) => { const g = turn(angle(t) - to); return g > 180 ? g - 360 : g; };
  let a = from;
  while (!(gap(a) < 0 && gap(a + step) >= 0 && gap(a + step) - gap(a) < 180)) a += step;
  let b = a + step;
  while (b - a > 500) { const m = (a + b) / 2; if (gap(m) < 0) a = m; else b = m; }
  return b;
}
export const newMoon = (from) => next(ahead, 0, from);
export const sunAt = (to, from) => next(sun, to, from);

// Sunrise and sunset on a day ('YYYY-MM-DD') somewhere: { rise, set }, by the upper edge of the sun.
export function light(day, { lat, lon }) {
  const noon = Date.parse(`${day}T12:00:00Z`) - lon * 240e3;
  const s = sun(noon);
  const dec = Math.asin(sin(23.436) * sin(s)) / RAD;
  const ra = Math.atan2(cos(23.436) * sin(s), cos(s)) / RAD;
  const T = centuries(noon);
  const mean = turn(280.46646 + 36000.76983 * T - 0.0057183);
  let eq = mean - turn(ra); if (eq > 180) eq -= 360; if (eq < -180) eq += 360;   // degrees the sundial is ahead
  const h = Math.acos((sin(-0.833) - sin(lat) * sin(dec)) / (cos(lat) * cos(dec))) / RAD;
  const mid = noon - eq * 240e3;
  return { rise: mid - h * 240e3, set: mid + h * 240e3 };
}
