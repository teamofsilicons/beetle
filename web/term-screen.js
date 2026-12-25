// What a terminal's screen holds after what was printed to it: text goes in, rows of characters with
// their colours come out (terminal.js draws them). Enough of a terminal for shells, build tools and
// full-screen programs (vim, htop, less): the cursor and rewriting, scrolling parts of the screen,
// the second screen, 256 and full colour, wide characters.

const KEEP = 4000;                         // rows kept above the screen
export const PLAIN = { fg: null, bg: null, b: 0, d: 0, i: 0, u: 0, x: 0, r: 0 };

// The sixteen colours, dark enough to read on a light background, and the rest worked out.
const INK = ['#1b1b1b', '#c4321f', '#087c54', '#946200', '#074db7', '#8a2fb8', '#0b7285', '#6b6b6b', '#737373', '#d9422e', '#0a9464', '#ad7400', '#0562ef', '#a344d6', '#0e8a9f', '#353535'];
const PAPER = ['#1b1b1b', '#f7c9c3', '#c0ebd9', '#f9e2ae', '#c3dafb', '#e6cdf5', '#c4e6ec', '#e8e8e8', '#cdcdcd', '#fbd9d5', '#d3f3e6', '#fcedc9', '#dbe8fd', '#f0dffa', '#d8f0f4', '#f3f3f3'];
const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
// A colour a program chose for a dark window, as text on ours: made darker until it reads.
function readable(r, g, b) {
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const k = lum > 0.42 ? 0.42 / lum : 1;
  return hex(r * k, g * k, b * k);
}
function colour(n, back) {
  if (n < 16) return (back ? PAPER : INK)[n];
  let rgb;
  if (n < 232) { const c = [0, 95, 135, 175, 215, 255]; const k = n - 16; rgb = [c[Math.floor(k / 36)], c[Math.floor(k / 6) % 6], c[k % 6]]; } else { const v = 8 + (n - 232) * 10; rgb = [v, v, v]; }
  return back ? hex(...rgb) : readable(...rgb);
}

// Two cells wide: East Asian text and pictures.
const WIDE = /^[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|^\p{Emoji_Presentation}/u;
const JOINS = /^[\u0300-\u036f\u200d\u20d0-\u20ff\ufe00-\ufe0f]|^\p{Mn}/u;
// eslint-disable-next-line no-control-regex
const TOKEN = /\x1b\[([0-9;:<=>?]*)[ -/]*([@-~])|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()*+#%].|\x1b([^\[\]PX^_()*+#%])|([\x00-\x1f\x7f])|[^\x00-\x1f\x7f]/gu;
// What may be the start of one of those, cut off at the end of a piece.
// eslint-disable-next-line no-control-regex
const HALF = /\x1b(?:\[[0-9;:<=>?]*[ -/]*|[\]PX^_][^\x07\x1b]{0,4096}\x1b?|[()*+#%])?$/;

export class Screen {
  constructor(cols = 100, rows = 30) {
    this.cols = cols;
    this.rows = rows;
    this.wrap = true;
    this.half = '';
    this.main = this.fresh();
    this.alt = null;
    this.s = this.main;
    this.dropped = 0;                      // rows gone from the top for good
    this.dirty = new Set();
    this.all = true;
    this.cursor = true;
  }

  fresh() { return { lines: [], top: 0, row: 0, col: 0, look: PLAIN, saved: null, from: 0, to: this.rows - 1 }; }
  line(r = this.s.row) { const i = this.s.top + r; while (this.s.lines.length <= i) this.s.lines.push([]); this.dirty.add(i + this.dropped); return this.s.lines[i]; }

  size(cols, rows) {
    if (cols === this.cols && rows === this.rows) return;
    this.cols = cols;
    for (const s of [this.main, this.alt]) {
      if (!s) continue;
      // The last line stays the last: the screen is the end of what there is.
      const end = s.top + s.row;
      if (s === this.main) s.top = Math.max(0, Math.min(s.top, end), end - rows + 1);
      s.row = Math.min(rows - 1, end - s.top);
      s.col = Math.min(s.col, cols - 1);
      s.from = 0;
      s.to = rows - 1;
    }
    this.rows = rows;
    this.all = true;
  }

  down() {
    const { s } = this;
    if (s.row === s.to) this.scroll(1); else if (s.row < this.rows - 1) s.row += 1;
    this.line();
  }
  // The screen, or the part of it a program set aside, moves up (or down) by n.
  scroll(n) {
    const { s } = this;
    if (n > 0 && s.from === 0 && s.to === this.rows - 1 && s === this.main) {
      s.top += n;
      this.line(this.rows - 1);
      if (s.lines.length > KEEP + 500 + this.rows) { const cut = s.lines.length - KEEP - this.rows; s.lines.splice(0, cut); s.top -= cut; this.dropped += cut; this.all = true; }
      return;
    }
    this.line(s.to);
    for (let i = 0; i < Math.min(Math.abs(n), this.rows); i++) {
      if (n > 0) { s.lines.splice(s.top + s.from, 1); s.lines.splice(s.top + s.to, 0, []); } else { s.lines.splice(s.top + s.to, 1); s.lines.splice(s.top + s.from, 0, []); }
    }
    for (let r = s.from; r <= s.to; r++) this.dirty.add(s.top + r + this.dropped);
  }

  put(ch) {
    const { s } = this;
    if (JOINS.test(ch)) { const l = this.line(); for (let i = Math.min(s.col, l.length) - 1; i >= 0; i--) if (l[i]?.c) { l[i] = { ...l[i], c: l[i].c + ch }; break; } return; }
    const w = WIDE.test(ch) ? 2 : 1;
    if (s.col + w > this.cols) { if (this.wrap) { s.col = 0; this.down(); } else s.col = this.cols - w; }
    const l = this.line();
    while (l.length < s.col) l.push({ c: ' ', a: PLAIN });
    l[s.col] = { c: ch, a: s.look };
    if (w === 2) l[s.col + 1] = { c: '', a: s.look };
    s.col += w;
  }

  write(text) {
    let all = this.half + text;
    const cut = HALF.exec(all);
    this.half = cut ? cut[0] : '';
    if (cut) all = all.slice(0, cut.index);
    for (const m of all.matchAll(TOKEN)) {
      const [t, args, op, esc, ctl] = m;
      const { s } = this;
      if (ctl !== undefined) {
        if (ctl === '\n' || ctl === '\v' || ctl === '\f') this.down();
        else if (ctl === '\r') s.col = 0;
        else if (ctl === '\b') s.col = Math.max(0, Math.min(s.col, this.cols - 1) - 1);
        else if (ctl === '\t') s.col = Math.min(this.cols - 1, (Math.floor(s.col / 8) + 1) * 8);
        this.dirty.add(s.top + s.row + this.dropped);
      } else if (op) this.control(op, args);
      else if (esc) this.escape(esc);
      else if (!t.startsWith('\x1b')) this.put(t);
    }
  }

  escape(c) {
    const { s } = this;
    if (c === '7') s.saved = { row: s.row, col: s.col, look: s.look };
    else if (c === '8') Object.assign(s, s.saved || { row: 0, col: 0, look: PLAIN });
    else if (c === 'D') this.down();
    else if (c === 'E') { s.col = 0; this.down(); } else if (c === 'M') { if (s.row === s.from) this.scroll(-1); else s.row = Math.max(0, s.row - 1); } else if (c === 'c') { const top = this.main.lines.length; this.alt = null; this.s = this.main; Object.assign(this.main, this.fresh(), { lines: this.main.lines, top }); this.all = true; }
  }

  control(op, args) {
    const { s } = this;
    if (args[0] === '?') { if (op === 'h' || op === 'l') for (const n of args.slice(1).split(';').map(Number)) this.mode(n, op === 'h'); return; }
    if (/^[<=>]/.test(args)) return;
    const list = args.split(';').map((x) => Number.parseInt(x, 10));
    const n = list[0] > 0 ? list[0] : 1;
    const l = () => { this.line(); return s.lines[s.top + s.row]; };
    const was = s.top + s.row + this.dropped;
    s.col = Math.min(s.col, op === 'm' ? s.col : this.cols - 1);
    switch (op) {
      case 'A': s.row = Math.max(0, s.row - n); break;
      case 'B': case 'e': s.row = Math.min(this.rows - 1, s.row + n); break;
      case 'C': case 'a': s.col = Math.min(this.cols - 1, s.col + n); break;
      case 'D': s.col = Math.max(0, s.col - n); break;
      case 'E': s.row = Math.min(this.rows - 1, s.row + n); s.col = 0; break;
      case 'F': s.row = Math.max(0, s.row - n); s.col = 0; break;
      case 'G': case '`': s.col = Math.min(this.cols, n) - 1; break;
      case 'd': s.row = Math.min(this.rows, n) - 1; break;
      case 'H': case 'f': s.row = Math.min(this.rows, n) - 1; s.col = Math.min(this.cols, list[1] > 0 ? list[1] : 1) - 1; break;
      case 'J': {
        const k = list[0] || 0;
        if (k === 0) { l().length = Math.min(l().length, s.col); for (let r = s.row + 1; r < this.rows && s.top + r < s.lines.length; r++) this.line(r).length = 0; } else if (k === 1) { for (let r = 0; r < s.row; r++) this.line(r).length = 0; this.blank(l(), 0, s.col + 1); } else if (k === 2) {
          // What was on the screen moves up out of it, as a real one does, and stays to be read.
          if (s === this.main && s.lines.length > s.top && s.lines.slice(s.top).some((x) => x.length)) { while (s.lines.length > s.top && !s.lines.at(-1).length) s.lines.pop(); s.top = s.lines.length; this.all = true; } else for (let r = 0; r < this.rows && s.top + r < s.lines.length; r++) this.line(r).length = 0;
        } else if (k === 3 && s === this.main) { this.dropped += s.top; s.lines.splice(0, s.top); s.top = 0; this.all = true; }
        break;
      }
      case 'K': if (!(list[0] > 0)) l().length = Math.min(l().length, s.col); else if (list[0] === 2) l().length = 0; else this.blank(l(), 0, s.col + 1); break;
      case 'P': l().splice(s.col, n); break;
      case '@': { const x = l(); while (x.length < s.col) x.push({ c: ' ', a: PLAIN }); x.splice(s.col, 0, ...Array.from({ length: n }, () => ({ c: ' ', a: s.look }))); x.length = Math.min(x.length, this.cols); break; }
      case 'X': this.blank(l(), s.col, s.col + n); break;
      case 'L': case 'M': if (s.row >= s.from && s.row <= s.to) { const { from } = s; s.from = s.row; const main = this.s === this.main && s.from === 0; if (main) { this.scrollIn(op === 'M' ? n : -n); } else this.scroll(op === 'M' ? n : -n); s.from = from; } break;
      case 'S': this.scroll(n); break;
      case 'T': this.scroll(-n); break;
      case 'r': s.from = Math.min(this.rows - 1, n - 1); s.to = Math.max(s.from, Math.min(this.rows, list[1] > 0 ? list[1] : this.rows) - 1); s.row = 0; s.col = 0; break;
      case 's': s.saved = { row: s.row, col: s.col, look: s.look }; break;
      case 'u': Object.assign(s, s.saved || {}); break;
      case 'm': this.look(args); break;
      default: break;
    }
    this.dirty.add(was);
    this.dirty.add(s.top + s.row + this.dropped);
  }
  // Lines taken out at the very top of the screen are gone, not kept above it.
  scrollIn(n) { const { s } = this; this.line(s.to); for (let i = 0; i < Math.min(Math.abs(n), this.rows); i++) { if (n > 0) { s.lines.splice(s.top, 1); s.lines.splice(s.top + s.to, 0, []); } else { s.lines.splice(s.top + s.to, 1); s.lines.splice(s.top, 0, []); } } for (let r = 0; r <= s.to; r++) this.dirty.add(s.top + r + this.dropped); }
  blank(l, a, b) { while (l.length < Math.min(b, this.cols)) l.push({ c: ' ', a: PLAIN }); for (let i = a; i < Math.min(b, l.length); i++) l[i] = { c: ' ', a: this.s.look.bg ? { ...PLAIN, bg: this.s.look.bg } : PLAIN }; }

  mode(n, on) {
    if (n === 25) this.cursor = on;
    else if (n === 7) this.wrap = on;
    else if (n === 47 || n === 1047 || n === 1049) {
      if (on && !this.alt) { this.alt = this.fresh(); this.s = this.alt; } else if (!on && this.alt) { this.alt = null; this.s = this.main; }
      this.all = true;
    }
  }

  look(args) {
    const list = args.replace(/:/g, ';').split(';').map((x) => Number.parseInt(x, 10) || 0);
    let a = { ...this.s.look };
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n === 0) a = { ...PLAIN };
      else if (n === 1) a.b = 1; else if (n === 2) a.d = 1; else if (n === 3) a.i = 1; else if (n === 4) a.u = 1; else if (n === 7) a.r = 1; else if (n === 9) a.x = 1;
      else if (n === 22) { a.b = 0; a.d = 0; } else if (n === 23) a.i = 0; else if (n === 24) a.u = 0; else if (n === 27) a.r = 0; else if (n === 29) a.x = 0;
      else if (n >= 30 && n <= 37) a.fg = colour(n - 30); else if (n >= 90 && n <= 97) a.fg = colour(n - 82); else if (n === 39) a.fg = null;
      else if (n >= 40 && n <= 47) a.bg = colour(n - 40, true); else if (n >= 100 && n <= 107) a.bg = colour(n - 92, true); else if (n === 49) a.bg = null;
      else if (n === 38 || n === 48) {
        const back = n === 48;
        let c = null;
        if (list[i + 1] === 5) { c = colour(Math.min(255, list[i + 2] || 0), back); i += 2; } else if (list[i + 1] === 2) { const rgb = list.slice(i + 2, i + 5).map((v) => Math.min(255, v)); c = back ? hex(...rgb) : readable(...rgb); i += 4; }
        if (c) a[back ? 'bg' : 'fg'] = c;
      }
    }
    this.s.look = a;
  }

  // Everything there is to show, as text (for copying, and for tests).
  text() { return this.s.lines.map((l) => l.map((x) => x?.c ?? ' ').join('').trimEnd()).join('\n').trimEnd(); }
}
