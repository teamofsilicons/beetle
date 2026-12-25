// The web's terminal draws what tools print: rewriting, colours, the second screen, wide text, and
// pieces cut anywhere. Run from the project folder: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { Screen } from '../web/term-screen.js';

const draw = (text, cols = 40, rows = 6) => { const s = new Screen(cols, rows); s.write(text); return s; };

test('lines, tabs, returns and rewriting', () => {
  assert.equal(draw('one\r\ntwo\ttab\r\n10%\r50%\r100%').text(), 'one\ntwo     tab\n100%');
  assert.equal(draw('a\r\nb\r\nc\x1b[2A\rX\x1b[2B\rZ').text(), 'X\nb\nZ');
  assert.equal(draw('abcdef\x1b[3D\x1b[K').text(), 'abc');
  assert.equal(draw('abcdef\x1b[4D\x1b[2P').text(), 'abef');
});

test('cut anywhere, it comes out the same', () => {
  const all = '\x1b]0;title\x07\x1b[1;32m✓\x1b[0m done 漢字 \x1b[38;2;10;20;30mrgb\x1b[m 🌸 e\u0301\r\n\x1b[?1049hfull\x1b[?1049lback\x1b(B!';
  const whole = draw(all).text();
  assert.equal(whole, '✓ done 漢字 rgb 🌸 e\u0301\nback!');
  for (let i = 1; i < all.length; i++) {
    if (/[\udc00-\udfff]/.test(all[i])) continue;                 // the server never cuts a character
    const s = new Screen(40, 6);
    s.write(all.slice(0, i));
    s.write(all.slice(i));
    assert.equal(s.text(), whole, `cut at ${i}`);
  }
});

test('long lines wrap, wide characters take two cells, and the screen scrolls into what is kept', () => {
  assert.equal(draw('abcdefghij', 4, 3).text(), 'abcd\nefgh\nij');
  assert.equal(draw('漢字漢', 4, 3).text(), '漢字\n漢');
  const s = draw(Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\r\n'), 20, 5);
  assert.equal(s.text().split('\n').length, 20);
  assert.deepEqual([s.s.top, s.s.row], [15, 4]);
});

test('a program that takes the whole screen gives the old one back', () => {
  const s = draw('$ vim\r\n\x1b[?1049h\x1b[2J\x1b[1;1Hfile\x1b[3;1H~', 20, 4);
  assert.equal(s.text(), 'file\n\n~');
  s.write('\x1b[?1049l$ ');
  assert.equal(s.text(), '$ vim\n$');
});

test('part of the screen scrolls by itself, and lines are put in and taken out', () => {
  const s = draw('top\r\na\r\nb\r\nc\r\nend\x1b[2;4r\x1b[4;1H\r\nnew', 20, 5);
  assert.equal(s.text(), 'top\nb\nc\nnew\nend');
  assert.equal(draw('a\r\nb\r\nc\x1b[2;1H\x1b[L', 20, 5).text(), 'a\n\nb\nc');
  assert.equal(draw('a\r\nb\r\nc\x1b[1;1H\x1b[M', 20, 5).text(), 'b\nc');
});

test('colours: the sixteen, 256 and full, and light ones made readable', () => {
  const s = draw('\x1b[31mr\x1b[38;5;226my\x1b[38;2;255;255;255mw\x1b[7mi\x1b[0mp');
  const [r, y, w, i, p] = s.s.lines[0].map((x) => x.a);
  assert.equal(r.fg, '#c4321f');
  assert.notEqual(y.fg, '#ffff00');
  assert.notEqual(w.fg, '#ffffff');
  assert.deepEqual([i.r, p.fg, p.r], [1, null, 0]);
});

test('clear keeps what was printed above; a lot of it does not grow without end', () => {
  assert.equal(draw('old\r\n\x1b[H\x1b[2Jnew').text(), 'old\nnew');
  const s = new Screen(80, 24);
  for (let i = 0; i < 30000; i++) s.write(`row ${i}\r\n`);
  assert.ok(s.s.lines.length < 4600);
  assert.match(s.text(), /row 29999$/);
});
