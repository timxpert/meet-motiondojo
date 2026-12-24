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
for part, seconds in [('other app', 20), ('swiped away', 14)]:
    for key, rate in [('screen', .7), ('voice', 20), ('face', 3)]: grew(part, key, int(rate * (seconds - 5)))
sizes = [tuple(map(int, m.groups())) for l in parts.get('on its side', []) if (m := re.search(r'size=(\d+)x(\d+)', l))]
ok('turning the phone turns the picture', any(w > h for w, h in sizes))
ok('coming back finds the same class', sum(l.startswith('opened') for l in log) == 1)
ok('Leave in the notification leaves', 'left' in log)
ok('and nothing keeps running', 'ClassService' in services and 'ClassService' not in open('after.txt').read())
ok('no crash', 'FATAL EXCEPTION' not in open('logcat.txt', errors='replace').read() and 'share ended' not in log)
sys.exit(bad > 0)
