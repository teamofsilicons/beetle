// Fetching a file from somewhere on the web, for the viewer. Beetle's server makes the request, so
// it must never be led to something only the server can reach: its own machine, the network it sits
// in, a cloud's metadata address. So: https only, the default port only, no credentials, every
// address a name resolves to checked (and the connection made to that very address), redirects
// followed by hand and checked the same way, a cap on size and on time.
import dns from 'node:dns';
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import { HttpError } from './util.js';

const closed = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) closed.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) closed.addSubnet(a, n, 'ipv6');

// Whether an address is one out on the internet. An IPv4 address written as IPv6 is read as IPv4.
export function publicAddress(address) {
  const a = String(address || '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  if (mapped) return publicAddress(mapped[1]);
  if (net.isIPv4(a)) return !closed.check(a, 'ipv4');
  if (net.isIPv6(a)) return !/^::ffff:/i.test(a) && !closed.check(a, 'ipv6');
  return false;
}

const refused = (message = 'Beetle can’t fetch that address.') => new HttpError(400, 'address_refused', message, 'Open it in your browser instead.');

// The address, when Beetle may fetch it: https, no credentials, the usual port, a real host name
// (or a public IP address). `local`: a test's stand-in on this machine is allowed too.
export function allowed(link, { local = false } = {}) {
  let u;
  try { u = new URL(String(link || '')); } catch { throw refused(); }
  const here = local && u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(u.hostname);
  if (!here) {
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) throw refused();
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) ? !publicAddress(host) : !/^(?:[a-z0-9_-]+\.)+[a-z][a-z0-9-]*\.?$/i.test(host) || /\.(local|localhost|internal|lan|home|corp|test|invalid|example)\.?$/i.test(host)) throw refused();
  }
  u.hash = '';
  return u;
}

// Looks a name up and hands the connection only addresses out on the internet.
function guardedLookup(local) {
  return (hostname, options, cb) => {
    dns.lookup(hostname, { ...options, all: true }, (err, list) => {
      if (err) return cb(err);
      const ok = (Array.isArray(list) ? list : [{ address: list, family: options.family }]).filter((x) => publicAddress(x.address) || (local && /^(127\.0\.0\.1|::1)$/.test(x.address)));
      if (!ok.length) return cb(Object.assign(new Error('That address is not on the internet.'), { code: 'EREFUSED_PRIVATE' }));
      return options.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
    });
  };
}

function once(u, { range, timeout, local }) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, {
      method: 'GET',
      lookup: guardedLookup(local),
      headers: { 'User-Agent': 'Beetle/1 (file preview)', Accept: '*/*', 'Accept-Encoding': 'identity', ...(range ? { Range: range } : {}) },
      timeout,
    }, resolve);
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end();
  });
}

// GETs `link`. Answers { status, headers, body (a readable stream), url } once the headers are in;
// the caller reads or destroys the body. `max` bytes at most: a longer answer is cut off with an error.
export async function fetchWeb(link, { range = '', max = 50e6, timeout = 20000, redirects = 4, local = false } = {}) {
  let u = allowed(link, { local });
  for (let hop = 0; ; hop += 1) {
    let res;
    try {
      res = await once(u, { range, timeout, local });
    } catch (e) {
      if (e.code === 'EREFUSED_PRIVATE') throw refused();
      throw new HttpError(502, 'unreachable', `That file could not be fetched from ${u.hostname}.`, 'Open it in your browser instead.');
    }
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
      res.resume();
      if (hop >= redirects) throw new HttpError(502, 'too_many_redirects', 'That address kept sending Beetle elsewhere.', 'Open it in your browser instead.');
      let next;
      try { next = new URL(res.headers.location, u); } catch { throw refused(); }
      u = allowed(next.href, { local });
      continue;
    }
    const length = Number(res.headers['content-length']);
    if (Number.isFinite(length) && length > max) {
      res.destroy();
      throw new HttpError(413, 'too_large', 'That file is too big to show here.', 'Open it in your browser instead.');
    }
    let seen = 0;
    res.on('data', (c) => {
      seen += c.length;
      if (seen > max) res.destroy(new Error('too large'));
    });
    return { status: res.statusCode, headers: res.headers, body: res, url: u.href };
  }
}
