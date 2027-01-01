// What a browser says it runs on. An iPad says it is a Mac; a Mac has no touch screen.
export function deviceOf(ua, touch) {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh/.test(ua)) return 'macos';
  return /Windows NT/.test(ua) ? 'windows' : null;
}
