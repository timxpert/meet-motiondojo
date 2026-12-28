"""Reads what the robot's class wrote down, and says what kept going."""
import re, sys
log = open('page.log').read().split('\n')
parts, name = {'start': []}, 'start'
for l in log:
    if l.startswith('== '): name = l[3:]; parts[name] = []
    else: parts[name].append(l)
bad = 0
def ok(what, yes):
    global bad
    print('ok  ' if yes else 'FAIL', what); bad += not yes
def grew(part, key, least):
    n = [int(m[1]) for l in parts.get(part, []) if (m := re.search(rf'{key}=(\d+)', l))]
    ok(f'{part}: {key} went up by {n[-1] - n[0] if n else "nothing"} (at least {least})', len(n) > 1 and n[-1] - n[0] >= least)
services = open('services.txt').read()
ok('camera and microphone work', 'devices audio:live,video:live' in log)
ok('the screen is shared', 'sharing' in log)
ok('the picture is not black', any(int(m[1]) > 100 for l in log if (m := re.search(r'light=(\d+)', l))))
ok('Android lets Meet run in the background', 'motiondojo' in open('battery.txt').read())
ok('and the class is told so', any(l.startswith('phone ') and l.endswith('battery free') for l in log))
ok('leaving makes a small window', 'pinned' in open('small.txt').read().lower() and 'small' in log)
for key, least in [('voice', 100), ('face', 15)]: grew('small', key, least)
for key, least in [('screen', 10), ('voice', 300), ('face', 45)]: grew('other app', key, least)
# With the app swiped away the camera rests, and starts again when they come back
for key, least in [('screen', 6), ('voice', 180)]: grew('swiped away', key, least)
grew('back', 'face', 20)
ok('the page counts as visible all through class', not any(l.startswith('sent') and l.endswith('hidden') for p in ['small', 'other app', 'swiped away'] for l in parts.get(p, [])))
def pictures(part): return [int(m[1]) for l in parts.get(part, []) if (m := re.search(r'pictures=(\d+)', l))]
ok('no pictures while Meet itself is in front', max(pictures('start'), default=1) == 0)
back = pictures('back')
ok(f'nor after coming back {back}', len(back) > 1 and back[1] == back[-1])
cam = next((m for l in log if (m := re.match(r'camera (\d+)x(\d+)', l))), None)
ok(f'the camera is upright on an upright phone ({cam and cam[0]})', bool(cam) and int(cam[2]) > int(cam[1]))
sizes = [tuple(map(int, m.groups())) for l in parts.get('on its side', []) if (m := re.search(r'size=(\d+)x(\d+)', l))]
for f in ['mic-other.txt', 'mic-swiped.txt']: ok(f'the microphone is not silenced ({f})', 'not silenced' in open(f).read().strip().split('\n')[-1])
ok('turning the phone turns the picture', any(w > h for w, h in sizes))
ok('coming back finds the same class', sum(l.startswith('opened') for l in log) == 1)
ok('Leave in the notification leaves', 'left' in log)
ok('and nothing keeps running', 'ClassService' in services and 'ClassService' not in open('after.txt').read())
ok('no crash', 'FATAL EXCEPTION' not in open('logcat.txt', errors='replace').read() and 'share ended' not in log)
sys.exit(bad > 0)
