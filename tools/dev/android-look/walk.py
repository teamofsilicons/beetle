"""Walks through the Android app on an emulator beside a pretend Beetle (beetle.sh) and keeps a picture of each page in
look/, with the words on it beside it. A step that finds nothing to press says so and the walk goes on."""
import base64, hashlib, json, os, re, subprocess, time, urllib.request, xml.etree.ElementTree as ET
import glob

APP = 'com.teamofsilicons.beetle.debug'
MAIN = f'{APP}/com.teamofsilicons.beetle.MainActivity'
BEETLE = 'http://127.0.0.1:4940'
os.makedirs('look', exist_ok=True)
n = 0

def adb(*a, out=False, check=False):
    r = subprocess.run(['adb', *a], capture_output=True, timeout=120)
    if check and r.returncode: raise SystemExit(f'adb {a}: {r.stderr.decode()}')
    return r.stdout if out else r.stdout.decode(errors='replace')

def sh(c): return adb('shell', c)

def nodes():
    for _ in range(4):
        said = sh('uiautomator dump /sdcard/w.xml')
        if 'dumped' in said:
            try: return list(ET.fromstring(adb('exec-out', 'cat', '/sdcard/w.xml', out=True)).iter('node'))
            except ET.ParseError: pass
        time.sleep(1)
    return []

def box(x): return [int(v) for v in re.findall(r'-?\d+', x.get('bounds'))]
def words(x): return x.get('text') or x.get('content-desc') or ''

def shot(name, wait=1.5):
    global n
    time.sleep(wait); n += 1
    f = f'look/{n:02d}-{name}'
    open(f + '.png', 'wb').write(adb('exec-out', 'screencap', '-p', out=True))
    open(f + '.txt', 'w').write('\n'.join(f'{words(x)!r} {x.get("bounds")}{" press" if x.get("clickable") == "true" else ""}' for x in nodes() if words(x)))
    print('kept', f, flush=True)

def find(pattern, last=False):
    hits = [x for x in nodes() if re.search(pattern, words(x))]
    if not hits: print('  not there:', pattern, flush=True); return None
    a, b, c, d = box(hits[-1 if last else 0]); return (a + c) // 2, (b + d) // 2

def tap(pattern, last=False):
    at = find(pattern, last)
    if at: sh(f'input tap {at[0]} {at[1]}')
    return bool(at)

def hold(pattern, last=False):
    at = find(pattern, last)
    if at: sh(f'input swipe {at[0]} {at[1]} {at[0]} {at[1]} 900')
    return bool(at)

def type_(s): sh("input text '" + s.replace(' ', '%s') + "'")
def back(): sh('input keyevent 4'); time.sleep(.8)
def chat(key): sh(f"am start -n {MAIN} --es chat '{key}'"); time.sleep(2)
def page(name): sh(f"am start -n {MAIN} --es screen '{name}'"); time.sleep(2)

def sign_in():
    verifier = 'look-' + 'a' * 40
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    adb('root'); time.sleep(3); adb('wait-for-device')
    prefs = f"<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n    <string name=\"verifier\">{verifier}</string>\n</map>\n"
    open('/tmp/p.xml', 'w').write(prefs); adb('push', '/tmp/p.xml', '/data/local/tmp/p.xml')
    d = f'/data/data/{APP}'
    sh(f'am force-stop {APP}')
    sh(f'mkdir -p {d}/shared_prefs; cp /data/local/tmp/p.xml {d}/shared_prefs/beetle-signin.xml; u=$(stat -c %u {d}); chown -R $u:$u {d}/shared_prefs; chmod 771 {d}/shared_prefs; chmod 660 {d}/shared_prefs/beetle-signin.xml; restorecon -R {d}/shared_prefs')
    class Stay(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a): return None
    try: urllib.request.build_opener(Stay).open(f'{BEETLE}/auth/app?challenge={challenge}&app={APP}')
    except urllib.error.HTTPError as e: to = e.headers['Location']
    print('signed in through', to.split('code=')[0], flush=True)
    sh(f"am start -a android.intent.action.VIEW -d '{to}' {APP}")

apk = glob.glob('apps/android/app/build/outputs/apk/minidev/*.apk')[0]
print(adb('install', '-r', '-g', apk, check=True))
sh('settings put secure show_ime_with_hard_keyboard 1')
adb('logcat', '-c')
sh(f'am start -n {MAIN}'); shot('signed-out', 6)
sign_in(); shot('list', 10)
for p in ('Not now', 'Later', 'Skip'):
    if find(p): tap(p); shot('after-' + p.replace(' ', '-').lower()); break
chat('s:scout'); shot('scout', 3)
if hold(r'There are three|ferry', last=True): shot('message-menu'); back()
if tap(r'^(Add|Attach|More|Add to your message).*'): shot('plus-menu'); back()
if tap(r'(?i)emoji|sticker'): shot('emoji'); tap(r'(?i)^search'); type_('laugh'); shot('emoji-search', 3); back(); back()
chat('s:scout')
if tap(r'^Scout'): shot('scout-details'); back()
chat('c:c:ana::c:dev'); shot('ana', 3)
sh('input swipe 500 900 500 1900 250'); shot('ana-scrolled')
chat('c:g:trip'); shot('group', 3)
if tap(r'^Trip to the coast'): shot('group-page'); sh('input swipe 500 1800 500 600 300'); shot('group-page-down'); back()
for p in ('settings', 'home', 'usage', 'devices', 'notifications'): page(p); shot('page-' + p, 2.5)
sh('input swipe 500 1800 500 600 300'); shot('page-down')
try: ask = json.load(open('look/request.json')); ask = (ask.get('request') or ask).get('id')
except Exception as e: ask = None; print('no request', e)
if ask: page(f'requests/{ask}'); shot('request', 2.5)
sh(f'am force-stop {APP}'); sh(f'am start -n {MAIN}'); shot('list-again', 5)
if tap(r'(?i)^(new|create|add)\b'): shot('new')
if tap(r'(?i)silicon'): shot('new-silicon', 2.5)
sh('cmd uimode night yes'); sh(f'am force-stop {APP}'); sh(f'am start -n {MAIN}'); shot('dark-list', 5)
chat('s:scout'); shot('dark-scout', 3)
chat('c:g:trip'); shot('dark-group', 3)
log = adb('logcat', '-d'); open('look/logs/app.log', 'w').write(log)
bad = [l for l in log.splitlines() if 'FATAL EXCEPTION' in l or 'ANR in ' + APP in l]
print('crashes:', bad or 'none', flush=True)
