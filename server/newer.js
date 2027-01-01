// Whether one of Beetle's apps is newer than another. A different one is not a newer one: whoever has 1.3.1
// is not asked to take 1.3.0. Every app decides the same way for itself: apps/apple/Shared/Core/Newer.swift,
// Beetle.Core/Newer.cs and update/Newer.kt, with the same cases in their tests.

// "1.3.1" as numbers, or null for what is not a version ("dev").
const numbers = (v) => (typeof v === 'string' && /^\d{1,9}(\.\d{1,9}){0,3}$/.test(v) ? v.split('.').map(Number) : null);
const code = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);

// The version decides, and between two of one version the build. Without a version on either side only the
// build can say it. What can't be told is not newer.
export function newer(have, out) {
  const [a, b] = [numbers(have?.name), numbers(out?.name)];
  if (a && b) for (let i = 0; i < 4; i += 1) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  const [x, y] = [code(have?.code), code(out?.code)];
  return x !== null && y !== null && x < y;
}

// Whether a device with this system takes an app that needs at least `least`. Not known: it does.
export function fits(os, least) {
  const [a, b] = [numbers(os), numbers(least)];
  if (!a || !b) return true;
  for (let i = 0; i < 4; i += 1) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return true;
}
