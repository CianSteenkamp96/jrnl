#!/usr/bin/env bash
# Runs inside the container, see scripts/android.sh. The same steps as .github/workflows/release.yml.
source /repo/docker/start.sh
version=$(jq -r .version package.json)
KEYSTORE_FILE=/key/jrnl.p12
KEYSTORE_PASSWORD=$(cat /key/password.txt)
export KEYSTORE_FILE KEYSTORE_PASSWORD
(cd android && ./gradlew :app:assembleRelease --console=plain -q)
rm -rf "/out/$version" && mkdir "/out/$version"
cp android/app/build/outputs/apk/release/app-release.apk "/out/$version/jrnl.apk"
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs "/out/$version/jrnl.apk" | grep SHA-1
openssl pkcs12 -in "$KEYSTORE_FILE" -passin env:KEYSTORE_PASSWORD -nodes -nocerts | openssl pkey -out /tmp/key.pem
scripts/web-update.sh "$version" /tmp/key.pem "/out/$version"
