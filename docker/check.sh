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

result=0
rm -rf /out/shots
for android in $ANDROIDS; do
  rm -rf shots
  echo no | avdmanager create avd -n "phone-$android" -k "system-images;android-$android;google_apis;x86_64" -d pixel_7 >/dev/null
  # Without these features, Android 17 keeps crashing on an emulator that has no graphics card.
  emulator -avd "phone-$android" -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu swiftshader_indirect \
    -feature GLDirectMem,HasSharedSlotsHostMemoryAllocator -camera-back none -cores 3 -memory 4096 >"/out/emulator-$android.log" 2>&1 &
  phone=$!
  timeout 400 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
  for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
    adb shell settings put global $scale 0.0
  done
  echo "the emulator is on, with API level $android"
  adb install app.apk
  WEB_UPDATE=update/web.zip UPDATE_APK=update.apk node "tests/device/$TEST" || {
    result=1
    adb exec-out screencap -p >"/out/failed-$android.png" || true
    adb logcat -d >"/out/phone-$android.log" || true
  }
  mkdir -p /out/shots && cp -r shots "/out/shots/$android" 2>/dev/null || true
  adb emu kill >/dev/null 2>&1 || true
  wait $phone || true
done
exit $result
