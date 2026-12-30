#!/usr/bin/env bash
# Runs inside the container, see scripts/android.sh. The same steps as the android job in .github/workflows/ci.yml.
source /repo/docker/start.sh
(
  cd android
  ./gradlew :app:testDebugUnitTest :app:lintDebug :app:assembleDebug --console=plain -q || {
    grep -h -B1 -A5 "<failure" app/build/test-results/testDebugUnitTest/*.xml
    exit 1
  }
  cp app/build/outputs/apk/debug/app-debug.apk ../app.apk
  ./gradlew :app:assembleDebug --console=plain -q -PappVersion=99.0.0
  cp app/build/outputs/apk/debug/app-debug.apk ../update.apk
)
echo "built, and Java tests and lint passed"
keytool -importkeystore -srckeystore ~/.android/debug.keystore -srcstorepass android \
  -destkeystore debug.p12 -deststoretype pkcs12 -deststorepass android -noprompt 2>/dev/null
openssl pkcs12 -in debug.p12 -passin pass:android -nodes -nocerts | openssl pkey -out debug.pem
APP_VERSION=2.0.0 npm run -s build >/dev/null
scripts/web-update.sh 2.0.0 debug.pem update
mv update/web-*.zip update/web.zip && mv update/web-*.zip.sig update/web.zip.sig

echo no | avdmanager create avd -n phone -k "system-images;android-35;google_apis;x86_64" -d pixel_7 >/dev/null
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu swiftshader_indirect \
  -camera-back none -cores 2 -memory 2560 >/out/emulator.log 2>&1 &
timeout 300 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
  adb shell settings put global $scale 0.0
done
echo "the emulator is on"
adb install app.apk
result=0
WEB_UPDATE=update/web.zip UPDATE_APK=update.apk node "tests/device/$TEST" || result=$?
if [ $result != 0 ]; then
  adb exec-out screencap -p >/out/failed.png || true
  adb logcat -d >/out/phone.log || true
fi
rm -rf /out/shots && cp -r shots /out/shots 2>/dev/null || true
adb emu kill >/dev/null 2>&1 || true
exit $result
