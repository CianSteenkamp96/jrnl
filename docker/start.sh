# Used by check.sh and release.sh: a clean copy of the last commit, ready to build.
set -euo pipefail
trap 'chown -R "$OWNER" /out' EXIT
git config --global --add safe.directory '*'
git clone -q /repo /work
cd /work
git log --oneline -1
npm ci --no-audit --no-fund --loglevel=error
npm run -s android:sync
