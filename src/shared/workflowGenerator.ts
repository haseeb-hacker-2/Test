import type { WorkflowOptions } from '../types/apk';

export const DEFAULT_WORKFLOW_OPTIONS: WorkflowOptions = {
  workflowName: 'HASEEB Universal Android Build',
  stackId: 'auto',
  outputFormat: 'both',
  buildMode: 'release',
  javaVersion: '21',
  targetSdk: 35,
  minSdk: 24,
  publishToRelease: true,
  enableFastCache: true,
  allowExternalRepoClone: true,
  defaultPackageId: 'com.haseeb.studio',
  defaultAppName: 'HASEEB',
};

export function generateUniversalWorkflowYaml(opts: WorkflowOptions): string {
  const safeName = opts.workflowName.replace(/[\r\n"']/g, '').trim() || 'HASEEB Universal Android Build';
  const safeAppName = opts.defaultAppName.replace(/[\r\n"'$`\\]/g, '').trim() || 'HASEEB';
  const safePkg = opts.defaultPackageId.replace(/[^a-zA-Z0-9._]/g, '') || 'com.haseeb.studio';

  return `name: "${safeName}"

on:
  workflow_dispatch:
    inputs:
      source_repo:
        description: "Optional external public GitHub URL or owner/repo to clone and build"
        required: false
        default: ""
      source_branch:
        description: "Branch, tag, or commit to build"
        required: false
        default: "main"
      stack_type:
        description: "Project stack (auto detects all languages automatically)"
        required: false
        default: "${opts.stackId}"
        type: choice
        options:
          - auto
          - android-gradle
          - flutter
          - expo
          - react-native
          - capacitor
          - cordova-ionic
          - web-spa
          - web-static
          - python-kivy
          - dotnet-maui
          - unity
          - godot
          - rust-tauri
          - cpp-ndk
      output_format:
        description: "Android output format (apk, aab for Play Store, or both)"
        required: false
        default: "${opts.outputFormat}"
        type: choice
        options:
          - apk
          - aab
          - both
      build_mode:
        description: "debug (fast test) or release (Play Store signing when secrets exist)"
        required: false
        default: "${opts.buildMode}"
        type: choice
        options:
          - debug
          - release
      app_name:
        description: "Display app name (used when auto-wrapping web projects)"
        required: false
        default: "${safeAppName}"
      package_id:
        description: "Android package ID (applicationId)"
        required: false
        default: "${safePkg}"
      version_name:
        description: "Version name (e.g. 1.0.0)"
        required: false
        default: "1.0.0"
      version_code:
        description: "Version code integer (increment per Play Store release)"
        required: false
        default: "1"
      publish_release:
        description: "Publish permanent APK/AAB to GitHub Releases"
        required: false
        default: ${opts.publishToRelease ? 'true' : 'false'}
        type: boolean
  push:
    branches:
      - "build/**"

permissions:
  contents: write

concurrency:
  group: haseeb-studio-\${{ github.ref }}-\${{ inputs.source_repo || github.repository }}
  cancel-in-progress: true

env:
  JAVA_VERSION: "${opts.javaVersion}"
  ANDROID_TARGET_SDK: "${opts.targetSdk}"
  ANDROID_MIN_SDK: "${opts.minSdk}"
  ORG_GRADLE_OPTS: "-Xmx4096m -Dfile.encoding=UTF-8 -Dorg.gradle.daemon=false"
  GRADLE_OPTS: "-Dorg.gradle.parallel=true -Dorg.gradle.caching=true"
  NPM_CONFIG_LEGACY_PEER_DEPS: "true"

jobs:
  build-android:
    name: Build APK / Play Store AAB
    runs-on: ubuntu-latest
    timeout-minutes: 45

    steps:
      - name: Checkout builder repository
        uses: actions/checkout@v4
        with:
          ref: \${{ inputs.source_branch != '' && inputs.source_repo == '' && inputs.source_branch || github.ref }}
          fetch-depth: 1

      - name: Resolve source workspace (in-repo or external clone)
        id: source
        shell: bash
        env:
          INPUT_REPO: \${{ inputs.source_repo }}
          INPUT_BRANCH: \${{ inputs.source_branch }}
        run: |
          set -euo pipefail
          WORKDIR="$GITHUB_WORKSPACE/src_app"
          mkdir -p "$WORKDIR"

          if [ -n "$INPUT_REPO" ]; then
            echo "Cloning external source: $INPUT_REPO"
            REPO_URL="$INPUT_REPO"
            if [[ "$REPO_URL" =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ ]]; then
              REPO_URL="https://github.com/\${REPO_URL}.git"
            fi
            if [[ ! "$REPO_URL" =~ ^https://github\\.com/[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+(\\.git)?$ ]]; then
              echo "::error::Only valid https://github.com/owner/repo URLs are allowed."
              exit 1
            fi
            BRANCH="\${INPUT_BRANCH:-main}"
            if ! git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$WORKDIR" 2>/dev/null; then
              echo "Branch '$BRANCH' not found, cloning default branch..."
              rm -rf "$WORKDIR" && mkdir -p "$WORKDIR"
              git clone --depth 1 "$REPO_URL" "$WORKDIR"
            fi
          else
            echo "Using repository files in current checkout..."
            shopt -s dotglob
            cp -a "$GITHUB_WORKSPACE"/* "$WORKDIR"/ 2>/dev/null || true
            rm -rf "$WORKDIR/src_app" "$WORKDIR/.git"
          fi

          # Auto-unwrap single top-level directory (common in uploaded ZIP exports)
          shopt -s nullglob
          ENTRIES=("$WORKDIR"/*)
          if [ "\${#ENTRIES[@]}" -eq 1 ] && [ -d "\${ENTRIES[0]}" ] && [ ! -f "$WORKDIR/package.json" ] && [ ! -f "$WORKDIR/pubspec.yaml" ] && [ ! -f "$WORKDIR/build.gradle" ] && [ ! -f "$WORKDIR/build.gradle.kts" ]; then
            echo "Unwrapping single nested folder: \${ENTRIES[0]}"
            WORKDIR="\${ENTRIES[0]}"
          fi
          echo "workdir=$WORKDIR" >> "$GITHUB_OUTPUT"
          echo "Resolved workspace: $WORKDIR"

      - name: Auto-detect coding language & framework
        id: detect
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          REQUESTED: \${{ inputs.stack_type || '${opts.stackId}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          STACK="$REQUESTED"

          if [ -z "$STACK" ] || [ "$STACK" = "auto" ]; then
            if [ -f "pubspec.yaml" ]; then
              STACK="flutter"
            elif [ -f "ProjectSettings/ProjectVersion.txt" ] && [ -d "Assets" ]; then
              STACK="unity"
            elif [ -f "project.godot" ]; then
              STACK="godot"
            elif [ -f "src-tauri/tauri.conf.json" ]; then
              STACK="rust-tauri"
            elif ls *.csproj >/dev/null 2>&1 && grep -qi "Maui" *.csproj 2>/dev/null; then
              STACK="dotnet-maui"
            elif [ -f "buildozer.spec" ]; then
              STACK="python-kivy"
            elif [ -f "eas.json" ] || ( [ -f "package.json" ] && grep -q '"expo"' package.json ); then
              STACK="expo"
            elif [ -f "package.json" ] && grep -q '"react-native"' package.json; then
              STACK="react-native"
            elif [ -f "capacitor.config.ts" ] || [ -f "capacitor.config.json" ] || [ -f "capacitor.config.js" ] || ( [ -f "package.json" ] && grep -q '"@capacitor/core"' package.json ); then
              STACK="capacitor"
            elif [ -f "config.xml" ] && [ -d "www" ]; then
              STACK="cordova-ionic"
            elif [ -f "build.gradle" ] || [ -f "build.gradle.kts" ] || [ -f "settings.gradle" ] || [ -f "settings.gradle.kts" ]; then
              if [ -f "CMakeLists.txt" ] || [ -f "Android.mk" ]; then
                STACK="cpp-ndk"
              else
                STACK="android-gradle"
              fi
            elif [ -f "package.json" ]; then
              STACK="web-spa"
            elif [ -f "main.py" ] && ( [ -f "requirements.txt" ] || [ -f "pyproject.toml" ] ); then
              STACK="python-kivy"
            elif [ -f "CMakeLists.txt" ] || [ -f "Android.mk" ]; then
              STACK="cpp-ndk"
            elif [ -f "index.html" ] || ls *.html >/dev/null 2>&1; then
              STACK="web-static"
            else
              STACK="android-gradle"
            fi
          fi

          echo "stack=$STACK" >> "$GITHUB_OUTPUT"
          echo "Detected stack: $STACK"

      - name: Set up Java & Android SDK
        if: steps.detect.outputs.stack != 'unity'
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: \${{ env.JAVA_VERSION }}

      - name: Setup Android SDK & accept licenses
        if: steps.detect.outputs.stack != 'unity'
        uses: android-actions/setup-android@v3
        with:
          packages: "platform-tools platforms;android-35 build-tools;35.0.0"

      - name: Setup fast Gradle cache
        if: ${opts.enableFastCache ? 'true' : 'false'} && steps.detect.outputs.stack != 'python-kivy' && steps.detect.outputs.stack != 'unity' && steps.detect.outputs.stack != 'godot'
        uses: gradle/actions/setup-gradle@v4
        with:
          cache-read-only: false

      - name: Decode optional Release Keystore (Play Store signing)
        id: signing
        shell: bash
        env:
          KEYSTORE_BASE64: \${{ secrets.KEYSTORE_BASE64 }}
          KEYSTORE_PASSWORD: \${{ secrets.KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.KEY_PASSWORD }}
        run: |
          set -euo pipefail
          if [ -n "$KEYSTORE_BASE64" ] && [ -n "$KEYSTORE_PASSWORD" ] && [ -n "$KEY_ALIAS" ]; then
            KEY_PATH="$RUNNER_TEMP/release-upload.keystore"
            echo "$KEYSTORE_BASE64" | base64 -d > "$KEY_PATH"
            echo "signed=true" >> "$GITHUB_OUTPUT"
            echo "keystore_path=$KEY_PATH" >> "$GITHUB_OUTPUT"
            echo "Release keystore configured from GitHub Secrets."
          else
            echo "signed=false" >> "$GITHUB_OUTPUT"
            echo "No release keystore secrets found — building with debug fallback signing if required."
          fi

      # ---------- 1. FLUTTER (DART) ----------
      - name: Setup Flutter SDK
        if: steps.detect.outputs.stack == 'flutter'
        uses: subosito/flutter-action@v2
        with:
          channel: stable
          cache: ${opts.enableFastCache ? 'true' : 'false'}

      - name: Build Flutter APK / AAB
        if: steps.detect.outputs.stack == 'flutter'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          FORMAT: \${{ inputs.output_format || '${opts.outputFormat}' }}
          MODE: \${{ inputs.build_mode || '${opts.buildMode}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          if [ ! -d "android" ]; then
            flutter create . --platforms=android
          fi
          flutter pub get
          if [ "$FORMAT" = "apk" ] || [ "$FORMAT" = "both" ]; then
            flutter build apk --\${MODE} --no-tree-shake-icons || flutter build apk --debug
          fi
          if [ "$FORMAT" = "aab" ] || [ "$FORMAT" = "both" ]; then
            flutter build appbundle --release || true
          fi

      # ---------- 2. NODE / RN / EXPO / CAPACITOR / WEB ----------
      - name: Setup Node.js 20
        if: contains(fromJSON('["expo","react-native","capacitor","cordova-ionic","web-spa","web-static","rust-tauri"]'), steps.detect.outputs.stack)
        uses: actions/setup-node@v4
        with:
          node-version: "20"

      - name: Build Expo / React Native / Capacitor / Web
        if: contains(fromJSON('["expo","react-native","capacitor","cordova-ionic","web-spa","web-static"]'), steps.detect.outputs.stack)
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          STACK: \${{ steps.detect.outputs.stack }}
          FORMAT: \${{ inputs.output_format || '${opts.outputFormat}' }}
          MODE: \${{ inputs.build_mode || '${opts.buildMode}' }}
          APP_NAME: \${{ inputs.app_name || '${safeAppName}' }}
          PKG_ID: \${{ inputs.package_id || '${safePkg}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"

          install_deps() {
            if [ -f "yarn.lock" ]; then
              corepack enable || true
              yarn install --frozen-lockfile || yarn install
            elif [ -f "pnpm-lock.yaml" ]; then
              corepack enable || true
              pnpm install --frozen-lockfile || pnpm install
            elif [ -f "package-lock.json" ]; then
              npm ci --legacy-peer-deps || npm install --legacy-peer-deps
            elif [ -f "package.json" ]; then
              npm install --legacy-peer-deps
            fi
          }

          run_gradle() {
            cd "$WORKDIR/android"
            if [ ! -f "./gradlew" ]; then
              gradle wrapper --gradle-version 8.7 || true
            fi
            chmod +x ./gradlew
            TASK_MODE="$(echo "$MODE" | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"
            if [ "$FORMAT" = "apk" ] || [ "$FORMAT" = "both" ]; then
              ./gradlew "assemble\${TASK_MODE}" --no-daemon --stacktrace || ./gradlew assembleDebug --no-daemon
            fi
            if [ "$FORMAT" = "aab" ] || [ "$FORMAT" = "both" ]; then
              ./gradlew "bundle\${TASK_MODE}" --no-daemon --stacktrace || ./gradlew bundleRelease --no-daemon || true
            fi
          }

          if [ "$STACK" = "expo" ]; then
            install_deps
            npx expo prebuild --platform android --non-interactive --no-install || npx expo prebuild --platform android --non-interactive
            run_gradle
          elif [ "$STACK" = "react-native" ]; then
            install_deps
            run_gradle
          elif [ "$STACK" = "capacitor" ]; then
            install_deps
            if [ -f "package.json" ] && grep -q '"build"' package.json; then
              npm run build
            fi
            if [ ! -d "android" ]; then
              npx cap add android
            fi
            npx cap sync android
            run_gradle
          elif [ "$STACK" = "cordova-ionic" ]; then
            install_deps
            npm install -g cordova
            if [ ! -d "platforms/android" ]; then
              cordova platform add android
            fi
            cordova build android --$MODE
          elif [ "$STACK" = "web-spa" ]; then
            install_deps
            npm run build || true
            WEB_DIR="dist"
            for cand in dist build out www public; do
              if [ -d "$cand" ] && [ -f "$cand/index.html" ]; then
                WEB_DIR="$cand"
                break
              fi
            done
            npm install --no-save --legacy-peer-deps @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
            if [ ! -f "capacitor.config.json" ] && [ ! -f "capacitor.config.ts" ]; then
              npx cap init "$APP_NAME" "$PKG_ID" --web-dir "$WEB_DIR"
            fi
            [ -d "android" ] || npx cap add android
            npx cap sync android
            run_gradle
          elif [ "$STACK" = "web-static" ]; then
            if [ ! -f "package.json" ]; then
              npm init -y
            fi
            mkdir -p www_dist
            cp -a . www_dist/ 2>/dev/null || true
            rm -rf www_dist/node_modules www_dist/www_dist www_dist/android www_dist/.git
            npm install --no-save --legacy-peer-deps @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
            npx cap init "$APP_NAME" "$PKG_ID" --web-dir "www_dist"
            npx cap add android
            npx cap sync android
            run_gradle
          fi

      # ---------- 3. NATIVE ANDROID (KOTLIN / JAVA / C++ NDK) ----------
      - name: Build Native Android Gradle / NDK
        if: steps.detect.outputs.stack == 'android-gradle' || steps.detect.outputs.stack == 'cpp-ndk'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          FORMAT: \${{ inputs.output_format || '${opts.outputFormat}' }}
          MODE: \${{ inputs.build_mode || '${opts.buildMode}' }}
          STACK: \${{ steps.detect.outputs.stack }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          if [ "$STACK" = "cpp-ndk" ]; then
            yes | sdkmanager "ndk;26.3.11579264" "cmake;3.22.1" || true
          fi
          if [ ! -f "./gradlew" ]; then
            echo "Generating missing Gradle wrapper..."
            gradle wrapper --gradle-version 8.7 || true
          fi
          chmod +x ./gradlew
          TASK_MODE="$(echo "$MODE" | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"
          if [ "$FORMAT" = "apk" ] || [ "$FORMAT" = "both" ]; then
            ./gradlew "assemble\${TASK_MODE}" --no-daemon --stacktrace || ./gradlew assembleDebug --no-daemon
          fi
          if [ "$FORMAT" = "aab" ] || [ "$FORMAT" = "both" ]; then
            ./gradlew "bundle\${TASK_MODE}" --no-daemon --stacktrace || ./gradlew bundleRelease --no-daemon || true
          fi

      # ---------- 4. PYTHON (KIVY / BUILDOZER) ----------
      - name: Build Python Android APK / AAB
        if: steps.detect.outputs.stack == 'python-kivy'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          MODE: \${{ inputs.build_mode || '${opts.buildMode}' }}
          APP_NAME: \${{ inputs.app_name || '${safeAppName}' }}
          PKG_ID: \${{ inputs.package_id || '${safePkg}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          sudo apt-get update -y
          sudo apt-get install -y python3-pip zip unzip openjdk-17-jdk autoconf libtool pkg-config zlib1g-dev libncurses5-dev cmake libffi-dev libssl-dev
          python3 -m pip install --upgrade pip buildozer cython==0.29.36
          if [ ! -f "buildozer.spec" ]; then
            buildozer init
            sed -i "s/^title = .*/title = $APP_NAME/" buildozer.spec
            PKG_SHORT="\${PKG_ID##*.}"
            PKG_DOM="\${PKG_ID%.*}"
            sed -i "s/^package.name = .*/package.name = $PKG_SHORT/" buildozer.spec
            sed -i "s/^package.domain = .*/package.domain = $PKG_DOM/" buildozer.spec
          fi
          yes | buildozer -v android "$MODE" || yes | buildozer -v android debug

      # ---------- 5. .NET MAUI (C#) ----------
      - name: Build .NET MAUI Android
        if: steps.detect.outputs.stack == 'dotnet-maui'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          FORMAT: \${{ inputs.output_format || '${opts.outputFormat}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          dotnet workload install android maui-android
          FMT="aab"
          [ "$FORMAT" = "apk" ] && FMT="apk"
          dotnet publish -f net8.0-android -c Release -p:AndroidPackageFormat=$FMT

      # ---------- 6. GODOT ENGINE (GDSCRIPT) ----------
      - name: Build Godot Android Export
        if: steps.detect.outputs.stack == 'godot'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          MODE: \${{ inputs.build_mode || '${opts.buildMode}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          mkdir -p build/android
          GODOT_VER="4.3-stable"
          wget -q "https://github.com/godotengine/godot/releases/download/\${GODOT_VER}/Godot_v\${GODOT_VER}_linux.x86_64.zip" -O /tmp/godot.zip
          unzip -q /tmp/godot.zip -d /tmp/godot
          mv /tmp/godot/Godot_v* /usr/local/bin/godot
          chmod +x /usr/local/bin/godot
          wget -q "https://github.com/godotengine/godot/releases/download/\${GODOT_VER}/Godot_v\${GODOT_VER}_export_templates.tpz" -O /tmp/templates.zip
          mkdir -p "$HOME/.local/share/godot/export_templates/4.3.stable"
          unzip -q /tmp/templates.zip -d /tmp/templates
          mv /tmp/templates/templates/* "$HOME/.local/share/godot/export_templates/4.3.stable/"
          if [ "$MODE" = "release" ]; then
            godot --headless --export-release "Android" build/android/app-release.apk
          else
            godot --headless --export-debug "Android" build/android/app-debug.apk
          fi

      # ---------- 7. RUST / TAURI MOBILE ----------
      - name: Build Rust / Tauri Android
        if: steps.detect.outputs.stack == 'rust-tauri'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          FORMAT: \${{ inputs.output_format || '${opts.outputFormat}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
          if [ -f "package.json" ]; then npm install --legacy-peer-deps; fi
          npx @tauri-apps/cli android init --ci || true
          if [ "$FORMAT" = "apk" ]; then
            npx @tauri-apps/cli android build --apk
          elif [ "$FORMAT" = "aab" ]; then
            npx @tauri-apps/cli android build --aab
          else
            npx @tauri-apps/cli android build
          fi

      # ---------- 8. UNITY (GAMECI) ----------
      - name: Build Unity Android via GameCI
        if: steps.detect.outputs.stack == 'unity'
        uses: game-ci/unity-builder@v4
        env:
          UNITY_LICENSE: \${{ secrets.UNITY_LICENSE }}
        with:
          targetPlatform: Android
          androidAppBundle: \${{ inputs.output_format == 'aab' || inputs.output_format == 'both' }}

      # ---------- COLLECT & PUBLISH ARTIFACTS ----------
      - name: Collect built APK & AAB outputs
        id: collect
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
        run: |
          set -euo pipefail
          OUT="$GITHUB_WORKSPACE/haseeb_outputs"
          rm -rf "$OUT" && mkdir -p "$OUT"

          find "$WORKDIR" -type f \\( -name "*.apk" -o -name "*.aab" \\) ! -path "*/intermediates/*" -exec cp {} "$OUT/" \\;

          COUNT=$(ls -1 "$OUT" 2>/dev/null | wc -l)
          echo "Collected $COUNT Android package(s):"
          ls -lh "$OUT" || true

          if [ "$COUNT" -eq 0 ]; then
            echo "::error::No .apk or .aab artifact was produced. Inspect the build step logs above."
            exit 1
          fi
          echo "output_dir=$OUT" >> "$GITHUB_OUTPUT"
          echo "file_count=$COUNT" >> "$GITHUB_OUTPUT"

      - name: Upload APK / AAB Artifacts
        uses: actions/upload-artifact@v4
        with:
          name: haseeb-\${{ inputs.package_id || '${safePkg}' }}-v\${{ inputs.version_name || '1.0.0' }}
          path: \${{ steps.collect.outputs.output_dir }}/*
          retention-days: 90

      - name: Publish permanent GitHub Release (APK Library storage)
        if: inputs.publish_release == true || inputs.publish_release == 'true' || ${opts.publishToRelease ? 'github.event_name == \'push\'' : 'false'}
        uses: softprops/action-gh-release@v2
        with:
          tag_name: "build-v\${{ inputs.version_name || '1.0.0' }}-\${{ github.run_number }}"
          name: "\${{ inputs.app_name || '${safeAppName}' }} v\${{ inputs.version_name || '1.0.0' }} (Build #\${{ github.run_number }})"
          body: |
            Built automatically by HASEEB Universal Workflow.
            - Stack: \${{ steps.detect.outputs.stack }}
            - Package ID: \${{ inputs.package_id || '${safePkg}' }}
            - Format: \${{ inputs.output_format || '${opts.outputFormat}' }}
            - Mode: \${{ inputs.build_mode || '${opts.buildMode}' }}
            - Signed Release Keystore: \${{ steps.signing.outputs.signed }}
          files: \${{ steps.collect.outputs.output_dir }}/*
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
`;
}
