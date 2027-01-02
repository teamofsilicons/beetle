// How often something may be tried at the admin panel's door: so many times in so long, for each who asks. In memory,
// and never more than a few thousand of them, however many addresses somebody has.
const KEEP = 5000;

export function limiter(most, ms) {
  const seen = new Map();                  // who -> the times of their last tries
  const fresh = (who, now) => (seen.get(who) || []).filter((t) => now - t < ms);
  return {
    // Counts one try. Answers 0 when it may be made, else in how many seconds the next one may.
    take(who, now = Date.now()) {
      const times = fresh(who, now);
      if (times.length >= most) return Math.max(1, Math.ceil((times[0] + ms - now) / 1000));
      times.push(now);
      seen.delete(who);                    // whoever asked last is the last to be let go of
      seen.set(who, times);
      if (seen.size > KEEP) seen.delete(seen.keys().next().value);
      return 0;
    },
    size: () => seen.size,
  };
}

// Who asks, for counting only. Caddy, in front of Beetle, writes the address it was asked from last; anything before
// that is the asker's own word.
export function whence(req) {
  const last = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return (last || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}
