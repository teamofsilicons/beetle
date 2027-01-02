// Which of Beetle's apps gets the line above the foot of the list (updates.js draws it).

// The one thing worth a line, of what /api/me says of their apps. `on`: this device, `gone`: what was put away,
// { <app>: <version> }. This computer's own app first, then a phone's, then that there are apps at all.
export function noticeFor(download, on, gone = {}) {
  if (!download) return null;
  const phoneHere = on === 'ios' || on === 'android';
  const say = {
    macos: { label: 'Update the Mac app', version: on === 'macos' && download.macosUpdate },
    windows: { label: 'Update the Windows app', version: on === 'windows' && download.windowsUpdate },
    ios: { label: 'Update the iPhone app', version: on !== 'android' && download.iosUpdate, scan: phoneHere ? null : 'Scan this with your iPhone or iPad, then tap Update.' },
    android: { label: 'Update the Android app', version: on !== 'ios' && download.androidUpdate, scan: phoneHere ? null : 'Scan this with your Android phone, then open what was downloaded.' },
  };
  for (const [id, n] of Object.entries(say)) if (n.version && gone[id] !== n.version) return { id, ...n };
  if (!download.installed && !gone.app) return { id: 'app', label: download[on]?.url ? `Get Beetle for ${on === 'macos' ? 'Mac' : 'Windows'}` : 'Get the app', version: null, scan: phoneHere || download[on]?.url ? null : 'Scan this with your phone’s camera.' };
  return null;
}
