// What kind of thing a file is, for the viewer: how it is drawn, the icon and word its card
// shows, and how big it may be before the viewer says "too big to preview" (a tab must never
// freeze on a file someone sent). By its name's ending first, then by its type.
import { extOf } from './links.js';

const MB = 1e6;
// [kind, word, icon, endings, type, most bytes, where it is drawn]
//   where: 'native' (the browser's own <img>, <video>, <audio>) or 'stage' (the sandboxed frame).
const TABLE = [
  ['image', 'Image', 'file-image', 'png jpg jpeg gif webp avif bmp ico apng svg heic heif', /^image\//, 60 * MB, 'native'],
  ['video', 'Video', 'file-video', 'mp4 m4v mov webm ogv', /^video\//, Infinity, 'native'],
  ['audio', 'Audio', 'file-audio', 'mp3 m4a wav ogg oga opus flac aac weba', /^audio\//, Infinity, 'native'],
  ['pdf', 'PDF', 'file-pdf', 'pdf', /^application\/pdf$/, 150 * MB, 'stage'],
  ['markdown', 'Markdown', 'file-md', 'md markdown mdx', /^text\/(x-)?markdown$/, 4 * MB, 'stage'],
  ['notebook', 'Notebook', 'notebook', 'ipynb', /x-ipynb/, 30 * MB, 'stage'],
  ['sheet', 'Spreadsheet', 'file-xls', 'xlsx xls xlsm xlsb ods numbers', /(ms-excel|spreadsheetml|opendocument\.spreadsheet|apple\.numbers)/, 40 * MB, 'stage'],
  ['table', 'Table', 'file-csv', 'csv tsv', /^text\/(csv|tab-separated-values)$/, 40 * MB, 'stage'],
  ['docx', 'Document', 'file-doc', 'docx', /wordprocessingml/, 40 * MB, 'stage'],
  ['odt', 'Document', 'file-doc', 'odt ott', /opendocument\.text/, 40 * MB, 'stage'],
  ['rtf', 'Document', 'file-doc', 'rtf', /^(text|application)\/rtf$/, 20 * MB, 'stage'],
  ['pptx', 'Slides', 'file-ppt', 'pptx', /presentationml/, 80 * MB, 'stage'],
  ['epub', 'Book', 'book-open', 'epub', /epub\+zip/, 80 * MB, 'stage'],
  ['font', 'Font', 'text-aa', 'ttf otf woff woff2', /^font\//, 30 * MB, 'stage'],
  ['archive', 'Archive', 'file-zip', 'zip tar gz tgz', /(^application\/zip$|x-tar|gzip)/, 150 * MB, 'stage'],
  ['model', '3D model', 'cube', 'gltf glb stl obj ply 3mf usdz', /^model\//, 150 * MB, 'stage'],
  ['geo', 'Map data', 'map-trifold', 'geojson kml gpx', /(geo\+json|vnd\.google-earth\.kml|gpx)/, 30 * MB, 'stage'],
  ['calendar', 'Calendar', 'calendar-blank', 'ics', /^text\/calendar$/, 3 * MB, 'stage'],
  ['contact', 'Contact', 'address-book', 'vcf', /vcard/, 3 * MB, 'stage'],
  ['email', 'Email', 'envelope-simple', 'eml', /^message\/rfc822$/, 30 * MB, 'stage'],
  ['subtitles', 'Subtitles', 'closed-captioning', 'srt vtt', /^text\/vtt$/, 3 * MB, 'stage'],
  ['html', 'Web page', 'file-html', 'html htm', /^text\/html$/, 5 * MB, 'stage'],
  ['data', 'Data', 'brackets-curly', 'json jsonl ndjson json5 yaml yml toml xml plist', /(json|yaml|toml|[/+]xml)/, 8 * MB, 'stage'],
  ['code', 'Code', 'file-code', 'js mjs cjs jsx ts tsx py rb go rs java kt swift c h cc cpp hpp cs php sh bash zsh fish ps1 sql css scss less lua r pl dart scala vue svelte diff patch ini conf cfg env gitignore dockerfile makefile silicon', /(javascript|typescript|x-python|x-sh|x-c|css|sql)/, 3 * MB, 'stage'],
  ['text', 'Text', 'file-txt', 'txt log text', /^text\//, 8 * MB, 'stage'],
];
const BY_EXT = new Map();
for (const row of TABLE) for (const e of row[3].split(' ')) BY_EXT.set(e, row);
// Files known by their whole name, not an ending.
const BY_NAME = { dockerfile: 'code', makefile: 'code', readme: 'text', license: 'text', licence: 'text', changelog: 'text', '.gitignore': 'code', '.env': 'code' };

const shape = (row, ext) => ({ kind: row[0], word: row[1], icon: row[2], max: row[5], where: row[6], ext });
const UNKNOWN = { kind: 'unknown', word: 'File', icon: 'file', max: 0, where: 'none', ext: '' };

export function kindOf(name, mime = '') {
  const ext = extOf(name);
  if (ext && BY_EXT.has(ext)) return shape(BY_EXT.get(ext), ext);
  const whole = BY_NAME[String(name || '').toLowerCase()];
  if (whole) return shape(TABLE.find((r) => r[0] === whole), ext);
  const m = String(mime || '').split(';')[0].trim().toLowerCase();
  if (m && m !== 'application/octet-stream') {
    const row = TABLE.find((r) => r[4].test(m));
    if (row) return shape(row, ext);
  }
  return { ...UNKNOWN, ext };
}

export const sizeText = (n) => (!Number.isFinite(n) || n === null || n < 0 ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);
