#!/usr/bin/env bash
# Drives the app on a virtual phone the way a teacher would: open, share the screen, use another app, turn the
# phone, swipe Meet away, come back, leave from the notification. check.py says whether the class kept going.
set -x
rm -f page.log
node android/test/page.mjs > server.txt 2>&1 &
trap "kill $!" EXIT
sleep 2
adb install -g app-test.apk || exit 1
adb reverse tcp:8080 tcp:8080
adb logcat -c
adb shell settings put system accelerometer_rotation 0
mark() { curl -s -d "== $1" localhost:8080; }
tap() { # text on the screen
  for _ in $(seq 15); do
    adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml u.xml >/dev/null 2>&1
    b=$(python3 -c "
import re,sys
for n in re.findall(r'<node [^>]*>',open('u.xml',encoding='utf8').read()):
    if re.search(r'text=\"($1)\"',n):
        x=list(map(int,re.findall(r'\d+',re.search(r'bounds=\"([^\"]*)\"',n)[1])));print((x[0]+x[2])//2,(x[1]+x[3])//2);break")
    [ -n "$b" ] && adb shell input tap $b && return 0; sleep 2
  done; mark "could not find $1"; return 1
}
shot() { adb exec-out screencap -p > "$1.png"; }
adb shell am start -W -n com.motiondojo.meet/.MainActivity
sleep 14; shot 1-open
tap 'Allow|ALLOW'; sleep 2; adb shell dumpsys deviceidle whitelist | grep motiondojo > battery.txt; tap 'Share now'; sleep 3; shot 2-question
tap 'Start now|Start|Share screen|Next'; sleep 10; shot 3-sharing
adb shell dumpsys activity services com.motiondojo.meet > services.txt
mark 'small'; adb shell input keyevent HOME; sleep 8; adb shell dumpsys activity activities | grep -iE 'pinned|PictureInPicture' > small.txt; adb shell dumpsys activity processes | grep -iE 'motiondojo|sandboxed' > ranks.txt; shot 3-small
mark 'other app'; adb shell am start -W -a android.settings.SETTINGS; sleep 20
adb shell dumpsys audio | grep -iE 'silenced|session' | grep -i 'motiondojo\|silenced' > mic-other.txt
mark 'on its side'; adb shell settings put system user_rotation 1; sleep 8; adb shell settings put system user_rotation 0; sleep 3
mark 'swiped away'
task=$(adb shell am stack list | grep -oE 'taskId=[0-9]+: com.motiondojo.meet' | grep -oE '[0-9]+' | head -1); adb shell am stack remove "$task"; sleep 14
adb shell dumpsys audio | grep -iE 'silenced|session' | grep -i 'motiondojo\|silenced' > mic-swiped.txt
adb shell cmd statusbar expand-notifications; sleep 3; shot 4-notification; adb shell cmd statusbar collapse; sleep 1
mark 'back'; adb shell am start -W -n com.motiondojo.meet/.MainActivity; sleep 5; shot 5-back
mark 'home'; adb shell input keyevent HOME; sleep 1; adb shell cmd statusbar expand-notifications; sleep 2
mark 'leaving'; tap 'Leave|LEAVE'; sleep 6
adb shell dumpsys activity services com.motiondojo.meet > after.txt
adb logcat -d > logcat.txt
cat page.log battery.txt small.txt ranks.txt; tail -n 12 mic-*.txt; grep -E 'types=|AllowWhileInUse|isForeground' services.txt; grep -E "FATAL|AndroidRuntime|Meet  " logcat.txt | head -40
python3 android/test/check.py
