#!/usr/bin/env bash
# Does here, in Docker, what GitHub does for Android. It uses the last commit, not what is still uncommitted.
#   scripts/android.sh check            build, Java tests, Android's lint, and tests/device on an emulator
#   scripts/android.sh check net.mjs    the same with another file from tests/device
#   ANDROIDS=37.2 scripts/android.sh check     on one version of Android (an API level) instead of an older and a new one
#   scripts/android.sh release <folder with jrnl.p12 and password.txt>    the signed files of a release
# What it made is in update/docker. CPUS and MEMORY limit what it takes of the computer.
set -euo pipefail
cd "$(dirname "$0")/.."
what=${1:-check}
out=$PWD/update/docker
mkdir -p "$out"
docker build -q -t jrnl-android docker >/dev/null
options=(--rm --init --name "jrnl-$what" --cpus "${CPUS:-3}" --memory "${MEMORY:-6g}"
  -v "$PWD:/repo:ro" -v "$out:/out" -v jrnl-gradle:/root/.gradle -v jrnl-npm:/root/.npm
  -e "OWNER=$(id -u):$(id -g)" -e "GRADLE_OPTS=-Dorg.gradle.daemon=false")
case $what in
  check) options+=(--device /dev/kvm --shm-size 1g -e "TEST=${2:-device.mjs}" -e "ANDROIDS=${ANDROIDS:-35 37.2}") ;;
  release) options+=(-v "$(realpath "$2"):/key:ro") ;;
  *) echo "check or release" >&2 && exit 1 ;;
esac
docker run "${options[@]}" jrnl-android bash /repo/docker/"$what".sh
