// Making a silicon takes two requests, and either can take minutes: one makes its account and its files, the other
// deploys it. Beetle goes on with them whoever still waits for the answer, and the line to an app may drop, or its
// patience end, long before. So the same thing asked again by the same carbon joins what runs, and gets its answer: never
// a second silicon, nor "it is already being deployed" to the one who asked for it.

const going = new Map();                   // "make pebble", "deploy pebble" -> { carbon, work }

// The answer to come, when this is being done for this carbon already.
// `carbon`: the key of the Home it is for (may.js). `by`: who asked, where several may (an organization's Home).
export const joined = (what, handle, carbon, by = null) => {
  const on = going.get(`${what} ${handle}`);
  return on?.carbon === carbon && (!by || !on.by || on.by === by) ? on.work : null;
};

async function begin(what, handle, carbon, run, by = null) {
  const key = `${what} ${handle}`;
  const entry = { carbon, by, work: run() };
  going.set(key, entry);
  try { return await entry.work; } finally { if (going.get(key) === entry) going.delete(key); }
}

export const make = (handle, carbon, run, by = null) => joined('make', handle, carbon, by) || begin('make', handle, carbon, run, by);

// A first deploy is joined. One of a silicon that runs already carries what was changed since, so it is not: it is told
// that one is on, as before. One asked for while the silicon is still being made waits for that.
export async function deploy(spec, run) {
  const on = joined('deploy', spec.handle, spec.owner);
  if (on) return spec.stage === 'setup' ? on : run();
  await joined('make', spec.handle, spec.owner)?.catch(() => {});
  return joined('deploy', spec.handle, spec.owner) || begin('deploy', spec.handle, spec.owner, run);
}

// Whether a silicon that is here is the very one this request asks for: made for this carbon a moment ago, from the
// picture their form picked (each new form picks its own), and never deployed.
export const sameOne = (spec, carbon, seed) => !!seed && spec.owner === carbon && spec.stage === 'setup' && spec.pfpSeed === seed;
