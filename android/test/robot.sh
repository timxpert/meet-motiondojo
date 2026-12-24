#!/usr/bin/env bash
# Drives the app on a virtual phone: open, allow devices, ask to share, say yes. A real 100ms room isn't
# available here, so the pass is a made-up one and the right ending is a clear "failed", not a crash.
set -x
node android/test/page.mjs > /dev/null 2>&1 &
trap "kill $!" EXIT
sleep 2
adb install -g app-test.apk || exit 1
adb reverse tcp:8080 tcp:8080
adb logcat -c
adb shell am start -W -n com.motiondojo.meet/.MainActivity
tap() { # text on the screen
  for _ in $(seq 15); do
    adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml u.xml >/dev/null 2>&1
    b=$(python3 -c "
import re,sys
for n in re.findall(r'<node [^>]*>',open('u.xml',encoding='utf8').read()):
    if re.search(r'text=\"($1)\"',n):
        x=list(map(int,re.findall(r'\d+',re.search(r'bounds=\"([^\"]*)\"',n)[1])));print((x[0]+x[2])//2,(x[1]+x[3])//2);break")
    [ -n "$b" ] && adb shell input tap $b && return 0; sleep 2
  done; return 1
}
shot() { adb exec-out screencap -p > "$1.png"; }
sleep 12; shot 1-open
tap 'Share now'; sleep 3; shot 2-question
tap 'Start now|Start|Share screen|Next'; sleep 10; shot 3-after
adb shell dumpsys activity services com.motiondojo.meet > services.txt
adb logcat -d > logcat.txt
set +x; for i in 1-open 2-question 3-after; do echo "PNG $i $(base64 -w0 $i.png)"; done; set -x
cat page.log; grep -E "FATAL|AndroidRuntime|Meet  " logcat.txt | head -40
grep -q 'bridge object' page.log && grep -q 'devices audio:live,video:live' page.log && grep -q '^asked' page.log && grep -q 'app says' page.log && ! grep -q 'FATAL EXCEPTION' logcat.txt && adb shell pidof com.motiondojo.meet
