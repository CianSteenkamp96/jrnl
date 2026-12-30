# Everything to build JRNL for Android and to try it on an emulator, without GitHub. See scripts/android.sh.
FROM node:24-bookworm AS node

FROM eclipse-temurin:21-jdk-noble
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && apt-get update \
 && apt-get install -y --no-install-recommends curl git unzip zip openssl jq procps \
      libpulse0 libgl1 libnss3 libnspr4 libx11-6 libx11-xcb1 libxcb1 libxcb-cursor0 libxkbfile1 libxkbcommon-x11-0 \
      libxcomposite1 libxcursor1 libxdamage1 libxi6 libxtst6 libxrandr2 libasound2t64 libdbus-1-3 libfontconfig1 \
 && rm -rf /var/lib/apt/lists/*
ENV ANDROID_HOME=/opt/android ANDROID_SDK_ROOT=/opt/android
ENV PATH=$PATH:/opt/android/cmdline-tools/latest/bin:/opt/android/platform-tools:/opt/android/emulator
RUN curl -fsSLo /tmp/tools.zip https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip \
 && mkdir -p "$ANDROID_HOME/cmdline-tools" && unzip -q /tmp/tools.zip -d "$ANDROID_HOME/cmdline-tools" \
 && mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest" && rm /tmp/tools.zip \
 && (yes | sdkmanager --licenses >/dev/null) \
 && sdkmanager "platform-tools" "platforms;android-37.0" "build-tools;36.0.0" "build-tools;37.0.0" >/dev/null \
 && chmod -R a+rwX "$ANDROID_HOME"
# On its own, because it is large and does not change with the rest.
RUN sdkmanager "emulator" "system-images;android-35;google_apis;x86_64" "system-images;android-37.2;google_apis;x86_64" >/dev/null && chmod -R a+rwX "$ANDROID_HOME"
