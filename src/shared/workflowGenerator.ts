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
          ref: \${{ github.event_name == 'push' && github.ref || (inputs.source_repo == '' && inputs.source_branch != '' && inputs.source_branch) || github.ref }}
          fetch-depth: 1

      - name: Resolve source workspace (in-repo or external clone)
        id: source
        shell: bash
        env:
          GIT_TERMINAL_PROMPT: "0"
          SOURCE_TOKEN: \${{ secrets.SOURCE_REPO_TOKEN || secrets.GH_PAT || '' }}
          INPUT_REPO: \${{ inputs.source_repo }}
          INPUT_BRANCH: \${{ inputs.source_branch }}
          INPUT_STACK: \${{ inputs.stack_type }}
          INPUT_FORMAT: \${{ inputs.output_format }}
          INPUT_MODE: \${{ inputs.build_mode }}
          INPUT_APP_NAME: \${{ inputs.app_name }}
          INPUT_PKG_ID: \${{ inputs.package_id }}
          INPUT_VER_NAME: \${{ inputs.version_name }}
          INPUT_VER_CODE: \${{ inputs.version_code }}
          INPUT_PUBLISH: \${{ inputs.publish_release }}
        run: |
          set -euo pipefail
          WORKDIR="$GITHUB_WORKSPACE/src_app"
          mkdir -p "$WORKDIR"

          EFF_REPO="$INPUT_REPO"
          EFF_BRANCH="$INPUT_BRANCH"
          EFF_STACK="$INPUT_STACK"
          EFF_FORMAT="$INPUT_FORMAT"
          EFF_MODE="$INPUT_MODE"
          EFF_APP_NAME="$INPUT_APP_NAME"
          EFF_PKG_ID="$INPUT_PKG_ID"
          EFF_VER_NAME="$INPUT_VER_NAME"
          EFF_VER_CODE="$INPUT_VER_CODE"
          EFF_PUBLISH="$INPUT_PUBLISH"

          if [ -f "$GITHUB_WORKSPACE/.haseeb-build.json" ]; then
            echo "Found .haseeb-build.json trigger metadata..."
            read_cfg() {
              python3 -c "import json,sys; d=json.load(open('$GITHUB_WORKSPACE/.haseeb-build.json')); v=d.get(sys.argv[1],''); print('true' if v is True else ('false' if v is False else str(v)))" "$1" 2>/dev/null || echo ""
            }
            [ -z "$EFF_REPO" ] && EFF_REPO="$(read_cfg source_repo)"
            [ -z "$EFF_BRANCH" ] && EFF_BRANCH="$(read_cfg source_branch)"
            [ -z "$EFF_STACK" ] && EFF_STACK="$(read_cfg stack_type)"
            [ -z "$EFF_FORMAT" ] && EFF_FORMAT="$(read_cfg output_format)"
            [ -z "$EFF_MODE" ] && EFF_MODE="$(read_cfg build_mode)"
            [ -z "$EFF_APP_NAME" ] && EFF_APP_NAME="$(read_cfg app_name)"
            [ -z "$EFF_PKG_ID" ] && EFF_PKG_ID="$(read_cfg package_id)"
            [ -z "$EFF_VER_NAME" ] && EFF_VER_NAME="$(read_cfg version_name)"
            [ -z "$EFF_VER_CODE" ] && EFF_VER_CODE="$(read_cfg version_code)"
            [ -z "$EFF_PUBLISH" ] && EFF_PUBLISH="$(read_cfg publish_release)"
          fi

          EFF_STACK="\${EFF_STACK:-${opts.stackId}}"
          EFF_FORMAT="\${EFF_FORMAT:-${opts.outputFormat}}"
          EFF_MODE="\${EFF_MODE:-${opts.buildMode}}"
          EFF_APP_NAME="\${EFF_APP_NAME:-${safeAppName}}"
          EFF_PKG_ID="\${EFF_PKG_ID:-${safePkg}}"
          EFF_VER_NAME="\${EFF_VER_NAME:-1.0.0}"
          EFF_VER_CODE="\${EFF_VER_CODE:-1}"
          EFF_PUBLISH="\${EFF_PUBLISH:-${opts.publishToRelease ? 'true' : 'false'}}"

          {
            echo "stack_type=$EFF_STACK"
            echo "output_format=$EFF_FORMAT"
            echo "build_mode=$EFF_MODE"
            echo "app_name=$EFF_APP_NAME"
            echo "package_id=$EFF_PKG_ID"
            echo "version_name=$EFF_VER_NAME"
            echo "version_code=$EFF_VER_CODE"
            echo "publish_release=$EFF_PUBLISH"
          } >> "$GITHUB_OUTPUT"

          if [ -n "$EFF_REPO" ]; then
            echo "Cloning external source: $EFF_REPO"
            REPO_URL="$EFF_REPO"
            if [[ "$REPO_URL" =~ ^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$ ]]; then
              REPO_URL="https://github.com/\${REPO_URL}.git"
            fi
            if [[ ! "$REPO_URL" =~ ^https://github\\.com/[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+(\\.git)?$ ]]; then
              echo "::error::Only valid https://github.com/owner/repo URLs are allowed."
              exit 1
            fi

            do_clone() {
              if [ -n "$SOURCE_TOKEN" ]; then
                AUTH_B64="$(printf 'x-access-token:%s' "$SOURCE_TOKEN" | base64 | tr -d '\\n')"
                git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic \${AUTH_B64}" clone "$@"
              else
                git clone "$@"
              fi
            }

            BRANCH="\${EFF_BRANCH:-main}"
            CLONE_LOG="$RUNNER_TEMP/haseeb-clone.log"
            rm -f "$CLONE_LOG"
            if ! do_clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$WORKDIR" 2>"$CLONE_LOG"; then
              if grep -qiE "could not read Username|Authentication failed|Repository not found|403|404" "$CLONE_LOG"; then
                cat "$CLONE_LOG" || true
                echo "::error::Cannot access '$EFF_REPO'. Either the repository name is misspelled (case-sensitive) or it is PRIVATE. Fix: (1) verify repo name, (2) make it Public, (3) add a SOURCE_REPO_TOKEN secret in this builder repo, (4) set Builder Repo to the same repo, or (5) upload via ZIP."
                exit 1
              fi
              echo "Branch '$BRANCH' not found, cloning default branch..."
              rm -rf "$WORKDIR" && mkdir -p "$WORKDIR"
              if ! do_clone --depth 1 "$REPO_URL" "$WORKDIR" 2>"$CLONE_LOG"; then
                cat "$CLONE_LOG" || true
                echo "::error::Failed to clone '$EFF_REPO'. Check the repository URL/name and ensure it is public (or configure SOURCE_REPO_TOKEN secret)."
                exit 1
              fi
            fi
          else
            echo "Using repository files in current checkout..."
            shopt -s dotglob
            cp -a "$GITHUB_WORKSPACE"/* "$WORKDIR"/ 2>/dev/null || true
            shopt -u dotglob
            rm -rf "$WORKDIR/src_app" "$WORKDIR/.git" "$WORKDIR/.github" "$WORKDIR/.haseeb-build.json"
          fi

          # Always turn off dotglob so hidden files never block single-folder unwrapping
          shopt -u dotglob
          shopt -s nullglob

          has_root_marker() {
            local dir="$1"
            [ -f "$dir/pubspec.yaml" ] || \
            [ -f "$dir/package.json" ] || \
            [ -f "$dir/build.gradle" ] || \
            [ -f "$dir/build.gradle.kts" ] || \
            [ -f "$dir/settings.gradle" ] || \
            [ -f "$dir/settings.gradle.kts" ] || \
            [ -f "$dir/buildozer.spec" ] || \
            [ -f "$dir/project.godot" ] || \
            [ -f "$dir/index.html" ] || \
            [ -f "$dir/config.xml" ] || \
            [ -f "$dir/CMakeLists.txt" ] || \
            [ -f "$dir/Android.mk" ] || \
            [ -f "$dir/main.py" ]
          }

          # Auto-unwrap nested single top-level directories (up to 3 levels, common in ZIP exports)
          for _depth in 1 2 3; do
            if has_root_marker "$WORKDIR"; then
              break
            fi
            ENTRIES=("$WORKDIR"/*)
            if [ "\${#ENTRIES[@]}" -eq 1 ] && [ -d "\${ENTRIES[0]}" ]; then
              echo "Unwrapping single nested folder: \${ENTRIES[0]}"
              WORKDIR="\${ENTRIES[0]}"
            else
              break
            fi
          done

          # If still no project marker at root, search up to depth 3 for the real project directory
          if ! has_root_marker "$WORKDIR"; then
            FOUND_ROOT=""
            for marker in pubspec.yaml settings.gradle settings.gradle.kts build.gradle build.gradle.kts package.json buildozer.spec project.godot index.html main.py; do
              CAND="$(find "$WORKDIR" -maxdepth 3 -type f -name "$marker" ! -path "*/node_modules/*" ! -path "*/.git/*" ! -path "*/.github/*" ! -path "*/build/*" ! -path "*/dist/*" 2>/dev/null | head -n 1 || true)"
              if [ -n "$CAND" ]; then
                FOUND_ROOT="$(dirname "$CAND")"
                break
              fi
            done
            if [ -n "$FOUND_ROOT" ]; then
              echo "Located nested project root: $FOUND_ROOT"
              WORKDIR="$FOUND_ROOT"
            fi
          fi

          echo "workdir=$WORKDIR" >> "$GITHUB_OUTPUT"
          echo "Resolved workspace: $WORKDIR"
          echo "Top-level files in workspace:"
          ls -la "$WORKDIR" | head -n 25 || true

      - name: Auto-detect coding language & framework
        id: detect
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          REQUESTED: \${{ steps.source.outputs.stack_type || '${opts.stackId}' }}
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
            elif find . -maxdepth 3 -type f -name "*.py" ! -path "*/.git/*" 2>/dev/null | grep -q .; then
              STACK="python-kivy"
            elif find . -maxdepth 3 -type f -name "*.html" ! -path "*/.git/*" 2>/dev/null | grep -q .; then
              STACK="web-static"
            else
              echo "::error::Could not detect a supported Android, Web, Flutter, Python, or Game project in '$WORKDIR'. Ensure your ZIP/repo contains build.gradle, package.json, pubspec.yaml, main.py, project.godot, or index.html."
              ls -la "$WORKDIR" || true
              exit 1
            fi
          fi

          # Safety check: if android-gradle was requested/detected, make sure a Gradle project actually exists
          if [ "$STACK" = "android-gradle" ] && [ ! -f "build.gradle" ] && [ ! -f "build.gradle.kts" ] && [ ! -f "settings.gradle" ] && [ ! -f "settings.gradle.kts" ]; then
            if [ -f "package.json" ]; then
              echo "No Gradle files at root — switching to web-spa auto-wrap."
              STACK="web-spa"
            elif [ -f "pubspec.yaml" ]; then
              STACK="flutter"
            elif [ -f "index.html" ] || ls *.html >/dev/null 2>&1; then
              echo "No Gradle files at root — switching to web-static auto-wrap."
              STACK="web-static"
            elif [ -f "main.py" ] || [ -f "buildozer.spec" ] || ls *.py >/dev/null 2>&1; then
              echo "No Gradle files at root — switching to python-kivy."
              STACK="python-kivy"
            else
              echo "::error::Directory '$WORKDIR' does not contain a Gradle build (no build.gradle or settings.gradle). Files found:"
              ls -la "$WORKDIR" || true
              exit 1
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
          packages: "platform-tools platforms;android-35 build-tools;35.0.0 platforms;android-34 build-tools;34.0.0"

      - name: Setup Gradle 8.11.1 & cache
        if: steps.detect.outputs.stack != 'python-kivy' && steps.detect.outputs.stack != 'unity' && steps.detect.outputs.stack != 'godot'
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: "8.11.1"
          cache-disabled: ${opts.enableFastCache ? 'false' : 'true'}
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
          FORMAT: \${{ steps.source.outputs.output_format || '${opts.outputFormat}' }}
          MODE: \${{ steps.source.outputs.build_mode || '${opts.buildMode}' }}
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
      - name: Setup Node.js 22
        if: contains(fromJSON('["expo","react-native","capacitor","cordova-ionic","web-spa","web-static","rust-tauri"]'), steps.detect.outputs.stack)
        uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Build Expo / React Native / Capacitor / Web
        if: contains(fromJSON('["expo","react-native","capacitor","cordova-ionic","web-spa","web-static"]'), steps.detect.outputs.stack)
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          STACK: \${{ steps.detect.outputs.stack }}
          FORMAT: \${{ steps.source.outputs.output_format || '${opts.outputFormat}' }}
          MODE: \${{ steps.source.outputs.build_mode || '${opts.buildMode}' }}
          APP_NAME: \${{ steps.source.outputs.app_name || '${safeAppName}' }}
          PKG_ID: \${{ steps.source.outputs.package_id || '${safePkg}' }}
          VER_NAME: \${{ steps.source.outputs.version_name || '1.0.0' }}
          VER_CODE: \${{ steps.source.outputs.version_code || '1' }}
          KEYSTORE_PATH: \${{ steps.signing.outputs.keystore_path }}
          KEYSTORE_PASSWORD: \${{ secrets.KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.KEY_PASSWORD }}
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

          ensure_capacitor() {
            if [ ! -x "./node_modules/.bin/cap" ] || [ ! -d "./node_modules/@capacitor/android" ] || [ ! -d "./node_modules/@capacitor/core" ]; then
              echo "Installing Capacitor 7 Android packages..."
              npm install --no-save --legacy-peer-deps @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
            fi
            if [ ! -x "./node_modules/.bin/cap" ]; then
              echo "::error::Capacitor CLI binary missing even after install."
              exit 1
            fi
          }

          configure_android_branding() {
            if [ ! -d "$WORKDIR/android/app" ]; then
              return 0
            fi

            # Ensure INTERNET permission
            MANIFEST="$WORKDIR/android/app/src/main/AndroidManifest.xml"
            if [ -f "$MANIFEST" ] && ! grep -q "android.permission.INTERNET" "$MANIFEST"; then
              sed -i 's|<application|<uses-permission android:name="android.permission.INTERNET" />\\n    <application|' "$MANIFEST"
            fi

            # Configure app name & package id
            STRINGS="$WORKDIR/android/app/src/main/res/values/strings.xml"
            mkdir -p "$(dirname "$STRINGS")"
            cat > "$STRINGS" <<EOF
          <?xml version='1.0' encoding='utf-8'?>
          <resources>
              <string name="app_name">\${APP_NAME}</string>
              <string name="title_activity_main">\${APP_NAME}</string>
              <string name="package_name">\${PKG_ID}</string>
              <string name="custom_url_scheme">\${PKG_ID}</string>
          </resources>
          EOF

            # Patch version & package id
            APP_GRADLE="$WORKDIR/android/app/build.gradle"
            if [ -f "$APP_GRADLE" ]; then
              sed -i -E "s/(applicationId[[:space:]]+)\\"[^\\"]+\\"/\\1\\"\${PKG_ID}\\"/" "$APP_GRADLE"
              sed -i -E "s/(versionCode[[:space:]]+)[0-9]+/\\1\${VER_CODE}/" "$APP_GRADLE"
              sed -i -E "s/(versionName[[:space:]]+)\\"[^\\"]+\\"/\\1\\"\${VER_NAME}\\"/" "$APP_GRADLE"
            fi

            VARS_GRADLE="$WORKDIR/android/variables.gradle"
            if [ -f "$VARS_GRADLE" ]; then
              sed -i -E "s/compileSdkVersion = [0-9]+/compileSdkVersion = \${ANDROID_TARGET_SDK}/" "$VARS_GRADLE"
              sed -i -E "s/targetSdkVersion = [0-9]+/targetSdkVersion = \${ANDROID_TARGET_SDK}/" "$VARS_GRADLE"
              sed -i -E "s/minSdkVersion = [0-9]+/minSdkVersion = \${ANDROID_MIN_SDK}/" "$VARS_GRADLE"
            fi

            # Apply custom HASEEB icon & replace ALL default Capacitor splash screens when icon exists
            ICON_SRC=""
            for cand in "$WORKDIR/public/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg" "$WORKDIR/public/icon.png" "$WORKDIR/public/logo.png" "$WORKDIR/assets/icon.png"; do
              if [ -f "$cand" ]; then
                ICON_SRC="$cand"
                break
              fi
            done

            if [ -n "$ICON_SRC" ]; then
              python3 -m pip install --quiet --break-system-packages Pillow || pip3 install --quiet Pillow || true
              ICON_PATH="$ICON_SRC" RES_ROOT="$WORKDIR/android/app/src/main/res" python3 - <<'PYEOF' || echo "Warning: icon resize skipped."
          import glob
          import os
          from PIL import Image, ImageDraw

          src_path = os.environ["ICON_PATH"]
          res_root = os.environ["RES_ROOT"]
          img = Image.open(src_path).convert("RGBA")
          w, h = img.size
          side = min(w, h)
          left = (w - side) // 2
          top = (h - side) // 2
          square = img.crop((left, top, left + side, top + side))

          for folder, size in {"mipmap-mdpi": 48, "mipmap-hdpi": 72, "mipmap-xhdpi": 96, "mipmap-xxhdpi": 144, "mipmap-xxxhdpi": 192}.items():
              out_dir = os.path.join(res_root, folder)
              os.makedirs(out_dir, exist_ok=True)
              resized = square.resize((size, size), Image.Resampling.LANCZOS)
              bg = Image.new("RGBA", (size, size), (0, 0, 0, 255))
              bg.paste(resized, (0, 0), resized)
              bg.convert("RGB").save(os.path.join(out_dir, "ic_launcher.png"))
              mask = Image.new("L", (size, size), 0)
              ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
              rounded = Image.new("RGBA", (size, size), (0, 0, 0, 0))
              rounded.paste(bg, (0, 0), mask=mask)
              rounded.save(os.path.join(out_dir, "ic_launcher_round.png"))

          for folder, size in {"mipmap-mdpi": 108, "mipmap-hdpi": 162, "mipmap-xhdpi": 216, "mipmap-xxhdpi": 324, "mipmap-xxxhdpi": 432}.items():
              out_dir = os.path.join(res_root, folder)
              os.makedirs(out_dir, exist_ok=True)
              canvas = Image.new("RGBA", (size, size), (0, 0, 0, 255))
              inner = int(size * 0.68)
              fg_logo = square.resize((inner, inner), Image.Resampling.LANCZOS)
              offset = (size - inner) // 2
              canvas.paste(fg_logo, (offset, offset), fg_logo)
              canvas.save(os.path.join(out_dir, "ic_launcher_foreground.png"))

          os.makedirs(os.path.join(res_root, "values"), exist_ok=True)
          with open(os.path.join(res_root, "values", "ic_launcher_background.xml"), "w", encoding="utf-8") as f:
              f.write('<?xml version="1.0" encoding="utf-8"?>\\n<resources>\\n    <color name="ic_launcher_background">#000000</color>\\n</resources>\\n')

          anydpi_dir = os.path.join(res_root, "mipmap-anydpi-v26")
          os.makedirs(anydpi_dir, exist_ok=True)
          adaptive_xml = '<?xml version="1.0" encoding="utf-8"?>\\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\\n    <background android:drawable="@color/ic_launcher_background"/>\\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\\n</adaptive-icon>\\n'
          for fname in ("ic_launcher.xml", "ic_launcher_round.xml"):
              with open(os.path.join(anydpi_dir, fname), "w", encoding="utf-8") as f:
                  f.write(adaptive_xml)

          for sp_path in glob.glob(os.path.join(res_root, "drawable*", "splash.png")):
              try:
                  with Image.open(sp_path) as existing:
                      sw, sh = existing.size
              except Exception:
                  sw, sh = (1080, 1920)
              splash_canvas = Image.new("RGB", (sw, sh), (0, 0, 0))
              logo_size = max(120, int(min(sw, sh) * 0.42))
              sp_logo = square.resize((logo_size, logo_size), Image.Resampling.LANCZOS)
              splash_canvas.paste(sp_logo, ((sw - logo_size) // 2, (sh - logo_size) // 2), sp_logo)
              splash_canvas.save(sp_path)

          v31_dir = os.path.join(res_root, "values-v31")
          os.makedirs(v31_dir, exist_ok=True)
          with open(os.path.join(v31_dir, "styles.xml"), "w", encoding="utf-8") as f:
              f.write('<?xml version="1.0" encoding="utf-8"?>\\n<resources>\\n    <style name="AppTheme.NoActionBarLaunch" parent="Theme.AppCompat.DayNight.NoActionBar">\\n        <item name="android:windowSplashScreenBackground">#000000</item>\\n        <item name="android:windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>\\n        <item name="android:background">@drawable/splash</item>\\n    </style>\\n</resources>\\n')
          print("Applied custom launcher icons and black splash screen.")
          PYEOF
            fi

            # Optional Play Store signing
            if [ -n "\${KEYSTORE_PATH:-}" ] && [ -f "\${KEYSTORE_PATH:-}" ] && [ -n "\${KEYSTORE_PASSWORD:-}" ] && [ -n "\${KEY_ALIAS:-}" ]; then
              cat > "$WORKDIR/android/app/signing-env.gradle" <<EOF
          android {
              signingConfigs {
                  release {
                      storeFile file("\${KEYSTORE_PATH}")
                      storePassword "\${KEYSTORE_PASSWORD}"
                      keyAlias "\${KEY_ALIAS}"
                      keyPassword "\${KEY_PASSWORD:-\$KEYSTORE_PASSWORD}"
                  }
              }
              buildTypes {
                  release {
                      signingConfig signingConfigs.release
                      minifyEnabled false
                  }
              }
          }
          EOF
              if ! grep -q "signing-env.gradle" "$APP_GRADLE"; then
                echo "apply from: 'signing-env.gradle'" >> "$APP_GRADLE"
              fi
            fi
          }

          run_gradle() {
            cd "$WORKDIR/android"
            if [ ! -f "./gradlew" ]; then
              gradle wrapper --gradle-version 8.11.1 || true
            fi
            chmod +x ./gradlew
            if [ "$FORMAT" = "apk" ] || [ "$FORMAT" = "both" ]; then
              if [ "$MODE" = "release" ]; then
                ./gradlew assembleRelease --no-daemon --stacktrace || ./gradlew assembleDebug --no-daemon --stacktrace
              else
                ./gradlew assembleDebug --no-daemon --stacktrace
              fi
            fi
            if [ "$FORMAT" = "aab" ] || [ "$FORMAT" = "both" ]; then
              ./gradlew bundleRelease --no-daemon --stacktrace || true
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
            ensure_capacitor
            CAP_BIN="./node_modules/.bin/cap"
            if [ ! -d "android" ]; then
              "$CAP_BIN" add android
            fi
            "$CAP_BIN" sync android
            configure_android_branding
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
            ensure_capacitor
            CAP_BIN="./node_modules/.bin/cap"
            if [ ! -f "capacitor.config.json" ] && [ ! -f "capacitor.config.ts" ]; then
              "$CAP_BIN" init "$APP_NAME" "$PKG_ID" --web-dir "$WEB_DIR"
            fi
            [ -d "android" ] || "$CAP_BIN" add android
            "$CAP_BIN" sync android
            configure_android_branding
            run_gradle
          elif [ "$STACK" = "web-static" ]; then
            if [ ! -f "package.json" ]; then
              npm init -y
            fi
            mkdir -p www_dist
            cp -a . www_dist/ 2>/dev/null || true
            rm -rf www_dist/node_modules www_dist/www_dist www_dist/android www_dist/.git
            ensure_capacitor
            CAP_BIN="./node_modules/.bin/cap"
            "$CAP_BIN" init "$APP_NAME" "$PKG_ID" --web-dir "www_dist"
            "$CAP_BIN" add android
            "$CAP_BIN" sync android
            configure_android_branding
            run_gradle
          fi

      # ---------- 3. NATIVE ANDROID (KOTLIN / JAVA / C++ NDK) ----------
      - name: Build Native Android Gradle / NDK
        if: steps.detect.outputs.stack == 'android-gradle' || steps.detect.outputs.stack == 'cpp-ndk'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          FORMAT: \${{ steps.source.outputs.output_format || '${opts.outputFormat}' }}
          MODE: \${{ steps.source.outputs.build_mode || '${opts.buildMode}' }}
          STACK: \${{ steps.detect.outputs.stack }}
          PKG_ID: \${{ steps.source.outputs.package_id || '${safePkg}' }}
        run: |
          set -euo pipefail
          cd "$WORKDIR"
          BUILD_DIR="$WORKDIR"

          echo "=== Gradle Root Entries ==="
          ls -la "$BUILD_DIR" | head -n 40 || true
          echo "=== Gradle Workspace Layout ==="
          find . -maxdepth 3 ! -path "*/.git/*" ! -path "*/node_modules/*" ! -path "*/res/mipmap-*" | sort | head -n 60 || true

          if [ "$STACK" = "cpp-ndk" ]; then
            yes | sdkmanager "ndk;26.3.11579264" "cmake;3.22.1" || true
          fi

          write_settings_gradle() {
            local target="$1"
            local include_app="$2"
            cat > "$target/settings.gradle" <<'EOF'
          pluginManagement {
              repositories {
                  google()
                  mavenCentral()
                  gradlePluginPortal()
              }
          }
          dependencyResolutionManagement {
              repositoriesMode.set(RepositoriesMode.PREFER_PROJECT)
              repositories {
                  google()
                  mavenCentral()
                  maven { url "https://jitpack.io" }
              }
          }
          rootProject.name = "HaseebApp"
          EOF
            if [ "$include_app" = "true" ]; then
              echo "include ':app'" >> "$target/settings.gradle"
            fi
          }

          write_root_build_gradle() {
            local target="$1"
            local app_dir="$2"
            local uses_kotlin="false"
            if grep -rqE "kotlin|org\\.jetbrains\\.kotlin" "$app_dir"/build.gradle* 2>/dev/null || find "$app_dir" -name "*.kt" 2>/dev/null | grep -q .; then
              uses_kotlin="true"
            fi
            if [ "$uses_kotlin" = "true" ]; then
              cat > "$target/build.gradle" <<'EOF'
          plugins {
              id 'com.android.application' version '8.7.3' apply false
              id 'com.android.library' version '8.7.3' apply false
              id 'org.jetbrains.kotlin.android' version '2.0.21' apply false
          }
          EOF
            else
              cat > "$target/build.gradle" <<'EOF'
          plugins {
              id 'com.android.application' version '8.7.3' apply false
              id 'com.android.library' version '8.7.3' apply false
          }
          EOF
            fi
          }

          ensure_gradle_props() {
            local target="$1"
            if [ ! -f "$target/gradle.properties" ]; then
              printf "org.gradle.jvmargs=-Xmx4096m -Dfile.encoding=UTF-8\\nandroid.useAndroidX=true\\nandroid.enableJetifier=true\\nandroid.suppressUnsupportedCompileSdk=35,34,33,32,31\\n" > "$target/gradle.properties"
            else
              grep -q "android.useAndroidX" "$target/gradle.properties" || printf "\\nandroid.useAndroidX=true\\n" >> "$target/gradle.properties"
              grep -q "android.suppressUnsupportedCompileSdk" "$target/gradle.properties" || printf "\\nandroid.suppressUnsupportedCompileSdk=35,34,33,32,31\\n" >> "$target/gradle.properties"
            fi
          }

          # Auto-heal ZIPs missing root settings.gradle / Gradle wrapper
          if [ ! -f "settings.gradle" ] && [ ! -f "settings.gradle.kts" ]; then
            if [ -f "app/build.gradle" ] || [ -f "app/build.gradle.kts" ]; then
              echo "Missing root settings.gradle with app/ module — generating Gradle root config..."
              write_settings_gradle "$PWD" "true"
              if [ ! -f "build.gradle" ] && [ ! -f "build.gradle.kts" ]; then
                write_root_build_gradle "$PWD" "app"
              fi
              ensure_gradle_props "$PWD"
            elif ( [ -f "build.gradle" ] || [ -f "build.gradle.kts" ] ) && grep -qE "com\\.android\\.application|com\\.android\\.library" build.gradle* 2>/dev/null; then
              if [ -d "src/main" ]; then
                echo "Detected standalone Android module ZIP — wrapping into :app Gradle root project..."
                BUILD_DIR="$RUNNER_TEMP/haseeb_gradle_root"
                rm -rf "$BUILD_DIR" && mkdir -p "$BUILD_DIR/app"
                shopt -s dotglob
                cp -a "$WORKDIR"/* "$BUILD_DIR/app/" 2>/dev/null || true
                shopt -u dotglob
                cd "$BUILD_DIR"
                write_settings_gradle "$BUILD_DIR" "true"
                write_root_build_gradle "$BUILD_DIR" "$BUILD_DIR/app"
                ensure_gradle_props "$BUILD_DIR"
              else
                echo "Missing settings.gradle with pluginManagement — generating settings.gradle & patching plugins..."
                write_settings_gradle "$PWD" "false"
                ensure_gradle_props "$PWD"
                if [ -f "build.gradle" ]; then
                  if grep -qE "apply[[:space:]]+plugin:[[:space:]]*['\\"]com\\.android\\.application['\\"]" build.gradle && ! grep -q "buildscript" build.gradle; then
                    cat > "$RUNNER_TEMP/bs.gradle" <<'EOF'
          buildscript {
              repositories {
                  google()
                  mavenCentral()
              }
              dependencies {
                  classpath 'com.android.tools.build:gradle:8.7.3'
              }
          }
          EOF
                    cat "$RUNNER_TEMP/bs.gradle" build.gradle > "$RUNNER_TEMP/merged.gradle" && mv "$RUNNER_TEMP/merged.gradle" build.gradle
                  fi
                  python3 - <<'PYPATCH' || true
          import re
          p = "build.gradle"
          s = open(p, encoding="utf-8").read()
          for pid, ver in [
              ("com.android.application", "8.7.3"),
              ("com.android.library", "8.7.3"),
              ("org.jetbrains.kotlin.android", "2.0.21"),
          ]:
              epid = re.escape(pid)
              pat = rf"""(id[ \\t]*(?:\\([ \\t]*['"]{epid}['"][ \\t]*\\)|['"]{epid}['"]))(?![ \\t]*version\\b)"""
              s = re.sub(pat, rf"\\1 version '{ver}'", s)
          # Upgrade legacy AGP (<8.x) when settings.gradle / wrapper was missing and we run Gradle 8.11.1 + Java 21
          s = re.sub(
              r"""(com\\.android\\.tools\\.build:gradle:)[0-7]\\.[0-9]+\\.[0-9]+""",
              r"\\g<1>8.7.3",
              s,
          )
          s = re.sub(
              r"""(id[ \\t]*(?:\\([ \\t]*['"]com\\.android\\.(?:application|library)['"][ \\t]*\\)|['"]com\\.android\\.(?:application|library)['"])[ \\t]*version[ \\t]*['"])[0-7]\\.[0-9]+\\.[0-9]+(['"])""",
              r"\\g<1>8.7.3\\g<2>",
              s,
          )
          open(p, "w", encoding="utf-8").write(s)
          PYPATCH
                elif [ -f "build.gradle.kts" ]; then
                  python3 - <<'PYPATCH' || true
          import re
          p = "build.gradle.kts"
          s = open(p, encoding="utf-8").read()
          for pid, ver in [
              ("com.android.application", "8.7.3"),
              ("com.android.library", "8.7.3"),
              ("org.jetbrains.kotlin.android", "2.0.21"),
          ]:
              epid = re.escape(pid)
              pat = rf"""(id[ \\t]*\\([ \\t]*"{epid}"[ \\t]*\\))(?![ \\t]*version\\b)"""
              s = re.sub(pat, rf'\\1 version "{ver}"', s)
          s = re.sub(
              r"""(id[ \\t]*\\([ \\t]*"com\\.android\\.(?:application|library)"[ \\t]*\\)[ \\t]*version[ \\t]*")[0-7]\\.[0-9]+\\.[0-9]+(")""",
              r"\\g<1>8.7.3\\g<2>",
              s,
          )
          open(p, "w", encoding="utf-8").write(s)
          PYPATCH
                fi
              fi
            fi
          fi

          # Ensure AGP 8 compatibility (namespace, compileSdk, suppressUnsupportedCompileSdk, manifest package cleanup)
          ensure_gradle_props "$BUILD_DIR"
          python3 - "$BUILD_DIR" "$PKG_ID" <<'PYHEAL' || true
          import os, re, sys

          root = sys.argv[1]
          fallback_pkg = re.sub(r"[^a-zA-Z0-9._]", "", (sys.argv[2] or "").strip()) or "com.haseeb.app"
          if "." not in fallback_pkg:
              fallback_pkg = "com.haseeb." + fallback_pkg

          candidates = []
          for rel in ("app/build.gradle", "app/build.gradle.kts", "build.gradle", "build.gradle.kts"):
              fp = os.path.join(root, rel)
              if os.path.isfile(fp):
                  candidates.append(fp)

          for fp in candidates:
              with open(fp, encoding="utf-8", errors="ignore") as f:
                  txt = f.read()
              if not re.search(r"com\\.android\\.(?:application|library)", txt):
                  continue
              if not re.search(r"(?m)^[ \\t]*android[ \\t]*\\{", txt):
                  continue

              is_kts = fp.endswith(".kts")
              mod_dir = os.path.dirname(fp)
              manifest_paths = [
                  os.path.join(mod_dir, "src", "main", "AndroidManifest.xml"),
                  os.path.join(mod_dir, "AndroidManifest.xml"),
              ]
              manifest_path = next((p for p in manifest_paths if os.path.isfile(p)), None)
              manifest_pkg = None
              manifest_txt = None
              if manifest_path:
                  with open(manifest_path, encoding="utf-8", errors="ignore") as mf:
                      manifest_txt = mf.read()
                  mm = re.search(r'<manifest\\b[^>]*?\\bpackage\\s*=\\s*"([^"]+)"', manifest_txt, re.S)
                  if not mm:
                      mm = re.search(r"<manifest\\b[^>]*?\\bpackage\\s*=\\s*'([^']+)'", manifest_txt, re.S)
                  if mm:
                      manifest_pkg = mm.group(1).strip()

              app_id = None
              am = re.search(r"""applicationId\\s*(?:=\\s*)?["']([^"']+)["']""", txt)
              if am:
                  app_id = am.group(1).strip()

              changed = False
              has_ns = bool(re.search(r"""(?m)^[ \\t]*namespace\\s*(?:=|["'])""", txt))
              if not has_ns:
                  ns = manifest_pkg or app_id or fallback_pkg
                  line = f'    namespace = "{ns}"\\n' if is_kts else f"    namespace '{ns}'\\n"
                  txt = re.sub(r"(?m)^([ \\t]*android[ \\t]*\\{[ \\t]*\\r?\\n)", r"\\1" + line, txt, count=1)
                  print(f"[auto-heal] Added namespace '{ns}' to {os.path.relpath(fp, root)}")
                  changed = True
                  has_ns = True

              has_sdk = bool(re.search(r"(?m)^[ \\t]*compileSdk(?:Version)?\\b", txt))
              if not has_sdk:
                  line = "    compileSdk = 35\\n" if is_kts else "    compileSdk 35\\n"
                  txt = re.sub(r"(?m)^([ \\t]*android[ \\t]*\\{[ \\t]*\\r?\\n)", r"\\1" + line, txt, count=1)
                  print(f"[auto-heal] Added compileSdk 35 to {os.path.relpath(fp, root)}")
                  changed = True

              # Auto-map flat-root Eclipse/AIDE layouts (AndroidManifest.xml + res/ + src/ at module root)
              is_flat_root = (
                  manifest_path == os.path.join(mod_dir, "AndroidManifest.xml")
                  and not os.path.isdir(os.path.join(mod_dir, "src", "main"))
              )
              if is_flat_root and not re.search(r"\\bsourceSets\\b", txt):
                  java_dirs = [d for d in ("src", "java", "kotlin") if os.path.isdir(os.path.join(mod_dir, d))]
                  res_dirs = [d for d in ("res",) if os.path.isdir(os.path.join(mod_dir, d))]
                  asset_dirs = [d for d in ("assets",) if os.path.isdir(os.path.join(mod_dir, d))]
                  jnilib_dirs = [d for d in ("jniLibs", "libs") if os.path.isdir(os.path.join(mod_dir, d))]
                  if is_kts:
                      block = ['    sourceSets {', '        getByName("main") {', '            manifest.srcFile("AndroidManifest.xml")']
                      if java_dirs:
                          block.append('            java.setSrcDirs(listOf(' + ", ".join(f'"{d}"' for d in java_dirs) + '))')
                      if res_dirs:
                          block.append('            res.setSrcDirs(listOf(' + ", ".join(f'"{d}"' for d in res_dirs) + '))')
                      if asset_dirs:
                          block.append('            assets.setSrcDirs(listOf(' + ", ".join(f'"{d}"' for d in asset_dirs) + '))')
                      if jnilib_dirs:
                          block.append('            jniLibs.setSrcDirs(listOf(' + ", ".join(f'"{d}"' for d in jnilib_dirs) + '))')
                      block.extend(['        }', '    }', ''])
                  else:
                      block = ['    sourceSets {', '        main {', "            manifest.srcFile 'AndroidManifest.xml'"]
                      if java_dirs:
                          block.append('            java.srcDirs = [' + ", ".join(f"'{d}'" for d in java_dirs) + ']')
                      if res_dirs:
                          block.append('            res.srcDirs = [' + ", ".join(f"'{d}'" for d in res_dirs) + ']')
                      if asset_dirs:
                          block.append('            assets.srcDirs = [' + ", ".join(f"'{d}'" for d in asset_dirs) + ']')
                      if jnilib_dirs:
                          block.append('            jniLibs.srcDirs = [' + ", ".join(f"'{d}'" for d in jnilib_dirs) + ']')
                      block.extend(['        }', '    }', ''])
                  txt = re.sub(r"(?m)^([ \\t]*android[ \\t]*\\{[ \\t]*\\r?\\n)", r"\\1" + "\\n".join(block), txt, count=1)
                  print(f"[auto-heal] Added flat-root sourceSets mapping to {os.path.relpath(fp, root)}")
                  changed = True

              # Upgrade legacy Java 6/7 compatibility (unsupported on JDK 21) to Java 8, or inject compileOptions when omitted
              orig_java_txt = txt
              txt = re.sub(r"\\bJavaVersion\\.VERSION_1_[67]\\b", "JavaVersion.VERSION_1_8", txt)
              txt = re.sub(r"\\bJavaLanguageVersion\\.of\\(\\s*[67]\\s*\\)", "JavaLanguageVersion.of(8)", txt)
              if is_kts:
                  txt = re.sub(
                      r"""\\b(sourceCompatibility|targetCompatibility)\\s*=\\s*["']?(?:1\\.)?[67]["']?(?=\\s|$|;)""",
                      r"\\1 = JavaVersion.VERSION_1_8",
                      txt,
                  )
              else:
                  txt = re.sub(
                      r"""\\b(sourceCompatibility|targetCompatibility)(?:\\s*=\\s*|\\s+)["']?(?:1\\.)?[67]["']?(?=\\s|$|;)""",
                      r"\\1 JavaVersion.VERSION_1_8",
                      txt,
                  )
              txt = re.sub(
                  r"""(\\bjvmTarget\\s*=\\s*["'])(?:1\\.)?[67](["'])""",
                  r"\\g<1>1.8\\g<2>",
                  txt,
              )
              if txt != orig_java_txt:
                  print(f"[auto-heal] Upgraded Java 6/7 compatibility to Java 8 in {os.path.relpath(fp, root)}")
                  changed = True

              if not re.search(r"\\bcompileOptions\\b", txt) and not re.search(r"(?m)^[ \\t]*sourceCompatibility\\b", txt):
                  km = re.search(r"""\\bjvmTarget\\s*=\\s*["']?(1\\.8|8|11|17|21)["']?""", txt)
                  jvm_map = {"8": "VERSION_1_8", "1.8": "VERSION_1_8", "11": "VERSION_11", "17": "VERSION_17", "21": "VERSION_21"}
                  jv = jvm_map.get(km.group(1), "VERSION_1_8") if km else "VERSION_1_8"
                  if is_kts:
                      co_block = (
                          "    compileOptions {\\n"
                          f"        sourceCompatibility = JavaVersion.{jv}\\n"
                          f"        targetCompatibility = JavaVersion.{jv}\\n"
                          "    }\\n"
                      )
                  else:
                      co_block = (
                          "    compileOptions {\\n"
                          f"        sourceCompatibility JavaVersion.{jv}\\n"
                          f"        targetCompatibility JavaVersion.{jv}\\n"
                          "    }\\n"
                      )
                  txt = re.sub(r"(?m)^([ \\t]*android[ \\t]*\\{[ \\t]*\\r?\\n)", r"\\1" + co_block, txt, count=1)
                  print(f"[auto-heal] Added compileOptions (JavaVersion.{jv}) to {os.path.relpath(fp, root)}")
                  changed = True

              if changed:
                  with open(fp, "w", encoding="utf-8") as f:
                      f.write(txt)

              if has_ns and manifest_path and manifest_txt and manifest_pkg:
                  new_m = re.sub(
                      r"""(<manifest\\b[^>]*?)\\s+package\\s*=\\s*(?:"[^"]*"|'[^']*')""",
                      r"\\1",
                      manifest_txt,
                      count=1,
                      flags=re.S,
                  )
                  if new_m != manifest_txt:
                      with open(manifest_path, "w", encoding="utf-8") as mf:
                          mf.write(new_m)
                      print(f"[auto-heal] Removed deprecated package attribute from {os.path.relpath(manifest_path, root)}")
          PYHEAL

          if [ -n "\${ANDROID_HOME:-}" ] && [ ! -f "$BUILD_DIR/local.properties" ]; then
            echo "sdk.dir=$ANDROID_HOME" > "$BUILD_DIR/local.properties"
          fi

          # Generate missing Gradle 8.11.1 wrapper inside an EMPTY temp dir so project evaluation never blocks wrapper creation
          if [ ! -f "./gradlew" ]; then
            echo "Generating clean Gradle 8.11.1 wrapper..."
            TMP_GW="$(mktemp -d)"
            (cd "$TMP_GW" && echo 'rootProject.name = "gw"' > settings.gradle && gradle wrapper --gradle-version 8.11.1 --no-daemon >/dev/null 2>&1) || true
            if [ -f "$TMP_GW/gradlew" ]; then
              cp "$TMP_GW/gradlew" "$BUILD_DIR/gradlew"
              [ -f "$TMP_GW/gradlew.bat" ] && cp "$TMP_GW/gradlew.bat" "$BUILD_DIR/gradlew.bat" || true
              [ -d "$TMP_GW/gradle" ] && cp -r "$TMP_GW/gradle" "$BUILD_DIR/" || true
            fi
            rm -rf "$TMP_GW"
          fi

          if [ -f "./gradlew" ]; then
            chmod +x ./gradlew
            GRADLE_CMD="./gradlew"
          else
            GRADLE_CMD="gradle"
          fi
          echo "Using Gradle command: $GRADLE_CMD"
          "$GRADLE_CMD" --version || true

          print_gradle_error() {
            local log_file="$1"
            python3 - "$log_file" "$BUILD_DIR" <<'PYERR' || true
          import os, re, sys

          path = sys.argv[1]
          build_dir = sys.argv[2]
          with open(path, encoding="utf-8", errors="ignore") as f:
              text = f.read()
          lines = text.splitlines()

          report = ["=== GRADLE FAILURE SUMMARY ==="]
          summary = []
          in_what = False
          for ln in lines:
              s = ln.strip()
              if s.startswith("* What went wrong:"):
                  in_what = True
                  summary.append(ln)
                  continue
              if in_what:
                  if s.startswith("* Try:") or s.startswith("* Exception is:") or s.startswith("BUILD FAILED"):
                      in_what = False
                  else:
                      summary.append(ln)
          if summary:
              report.extend(summary[:25])

          caused = [ln.strip() for ln in lines if ln.strip().startswith("Caused by:")]
          if caused:
              report.append("--- Caused by ---")
              report.extend(caused[:10])

          comp_errs = [ln.strip() for ln in lines if re.match(r"^(e:|ERROR:|error:|\\s*>\\s+Could not|\\s*>\\s+A failure|\\s*>\\s+Namespace|\\s*>\\s+Plugin|\\s*>\\s+Failed)", ln)]
          if comp_errs:
              report.append("--- Key Error Lines ---")
              report.extend(comp_errs[:20])

          for ln in report:
              print(ln)

          annotation = " | ".join(
              [re.sub(r"\\s+", " ", x).strip() for x in (summary + caused)[:6] if x.strip() and not x.strip().startswith("* What went wrong")]
          )
          if not annotation and comp_errs:
              annotation = " | ".join(comp_errs[:4])
          if annotation:
              annotation = annotation.replace("%", "%25").replace("\\r", "").replace("\\n", " ")[:700]
              print(f"::error::Gradle failed: {annotation}")

          # Also publish concise report + redacted build.gradle preview to GitHub Step Summary
          summary_file = os.environ.get("GITHUB_STEP_SUMMARY")
          if summary_file:
              md = ["## Gradle Build Failure Summary", "", "\`\`\`text", *report[:45], "\`\`\`", ""]
              for rel in ("build.gradle", "build.gradle.kts", "app/build.gradle", "app/build.gradle.kts"):
                  fp = os.path.join(build_dir, rel)
                  if os.path.isfile(fp):
                      with open(fp, encoding="utf-8", errors="ignore") as bf:
                          raw = bf.read().splitlines()[:60]
                      safe_lines = [
                          re.sub(r"""((?:store|key)?[Pp]assword\\s*[=:]?\\s*["']?)[^"',\\s]+""", r"\\g<1>***", gl)
                          for gl in raw
                      ]
                      md.extend([f"### {rel} (first 60 lines)", "\`\`\`gradle", *safe_lines, "\`\`\`", ""])
                      break
              with open(summary_file, "a", encoding="utf-8") as sf:
                  sf.write("\\n".join(md) + "\\n")
          PYERR
          }

          run_gradle_logged() {
            local cmd="$1"
            local task="$2"
            local log_file="$RUNNER_TEMP/gradle_build.log"
            rm -f "$log_file"
            set +e
            "$cmd" "$task" --no-daemon --warning-mode=summary 2>&1 | tee "$log_file"
            local rc=\${PIPESTATUS[0]}
            set -e
            if [ "$rc" -ne 0 ]; then
              print_gradle_error "$log_file"
            fi
            return "$rc"
          }

          TASK_MODE="$(echo "$MODE" | awk '{print toupper(substr($0,1,1)) substr($0,2)}')"
          if [ "$FORMAT" = "apk" ] || [ "$FORMAT" = "both" ]; then
            if ! run_gradle_logged "$GRADLE_CMD" "assemble\${TASK_MODE}"; then
              if [ "$TASK_MODE" != "Debug" ]; then
                echo "Primary assemble\${TASK_MODE} failed — retrying assembleDebug..."
                run_gradle_logged "$GRADLE_CMD" "assembleDebug" || run_gradle_logged "gradle" "assembleDebug"
              else
                echo "assembleDebug failed with $GRADLE_CMD — retrying once with system gradle 8.11.1..."
                run_gradle_logged "gradle" "assembleDebug"
              fi
            fi
          fi
          if [ "$FORMAT" = "aab" ] || [ "$FORMAT" = "both" ]; then
            run_gradle_logged "$GRADLE_CMD" "bundle\${TASK_MODE}" || run_gradle_logged "$GRADLE_CMD" "bundleRelease" || true
          fi

          # Copy outputs back into WORKDIR if we built inside a wrapped temp root
          if [ "$BUILD_DIR" != "$WORKDIR" ]; then
            mkdir -p "$WORKDIR/haseeb_wrapped_outputs"
            find "$BUILD_DIR" -type f \\( -name "*.apk" -o -name "*.aab" \\) ! -path "*/intermediates/*" -exec cp {} "$WORKDIR/haseeb_wrapped_outputs/" \\;
          fi

      # ---------- 4. PYTHON (KIVY / BUILDOZER) ----------
      - name: Build Python Android APK / AAB
        if: steps.detect.outputs.stack == 'python-kivy'
        shell: bash
        env:
          WORKDIR: \${{ steps.source.outputs.workdir }}
          MODE: \${{ steps.source.outputs.build_mode || '${opts.buildMode}' }}
          APP_NAME: \${{ steps.source.outputs.app_name || '${safeAppName}' }}
          PKG_ID: \${{ steps.source.outputs.package_id || '${safePkg}' }}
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
          FORMAT: \${{ steps.source.outputs.output_format || '${opts.outputFormat}' }}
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
          MODE: \${{ steps.source.outputs.build_mode || '${opts.buildMode}' }}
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
          FORMAT: \${{ steps.source.outputs.output_format || '${opts.outputFormat}' }}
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
          androidAppBundle: \${{ steps.source.outputs.output_format == 'aab' || steps.source.outputs.output_format == 'both' }}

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
          name: haseeb-\${{ steps.source.outputs.package_id || '${safePkg}' }}-v\${{ steps.source.outputs.version_name || '1.0.0' }}
          path: \${{ steps.collect.outputs.output_dir }}/*
          retention-days: 90

      - name: Publish permanent GitHub Release (APK Library storage)
        if: steps.source.outputs.publish_release == 'true'
        uses: softprops/action-gh-release@v2
        with:
          tag_name: "build-v\${{ steps.source.outputs.version_name || '1.0.0' }}-\${{ github.run_number }}"
          name: "\${{ steps.source.outputs.app_name || '${safeAppName}' }} v\${{ steps.source.outputs.version_name || '1.0.0' }} (Build #\${{ github.run_number }})"
          body: |
            Built automatically by HASEEB Universal Workflow.
            - Stack: \${{ steps.detect.outputs.stack }}
            - Package ID: \${{ steps.source.outputs.package_id || '${safePkg}' }}
            - Format: \${{ steps.source.outputs.output_format || '${opts.outputFormat}' }}
            - Mode: \${{ steps.source.outputs.build_mode || '${opts.buildMode}' }}
            - Signed Release Keystore: \${{ steps.signing.outputs.signed }}
          files: \${{ steps.collect.outputs.output_dir }}/*
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
`;
}
