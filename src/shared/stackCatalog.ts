import type { DetectionResult, StackDefinition, StackId } from '../types/apk';

export const STACK_CATALOG: StackDefinition[] = [
  {
    id: 'android-gradle',
    label: 'Android Native (Kotlin / Java)',
    shortLabel: 'Android',
    language: 'Kotlin / Java',
    category: 'Native',
    buildCommand: './gradlew assembleDebug / bundleRelease',
    apkOutputGlob: '**/build/outputs/apk/**/*.apk',
    aabOutputGlob: '**/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '2–4 min',
    signatureFiles: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'AndroidManifest.xml'],
    description: 'Native Android projects using Gradle, XML Views, or Jetpack Compose.',
    notes: 'Automatically chmods gradlew, detects Java 17/21, and regenerates the wrapper if missing.',
  },
  {
    id: 'flutter',
    label: 'Flutter (Dart)',
    shortLabel: 'Flutter',
    language: 'Dart',
    category: 'Cross-Platform',
    buildCommand: 'flutter build apk / appbundle --release',
    apkOutputGlob: '**/build/app/outputs/flutter-apk/*.apk',
    aabOutputGlob: '**/build/app/outputs/bundle/release/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '3–6 min',
    signatureFiles: ['pubspec.yaml', 'lib/main.dart'],
    description: 'Cross-platform mobile apps written in Dart with Flutter SDK.',
    notes: 'Runs flutter pub get with cached pub & Gradle directories and handles missing android/ scaffolding.',
  },
  {
    id: 'expo',
    label: 'Expo / React Native (Managed)',
    shortLabel: 'Expo',
    language: 'TypeScript / JavaScript',
    category: 'Cross-Platform',
    buildCommand: 'npx expo prebuild --platform android && ./gradlew',
    apkOutputGlob: 'android/app/build/outputs/apk/**/*.apk',
    aabOutputGlob: 'android/app/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '4–7 min',
    signatureFiles: ['app.json', 'app.config.js', 'eas.json', 'package.json'],
    description: 'Expo-managed React Native apps compiled cleanly via local prebuild on GitHub runners.',
    notes: 'Runs non-interactive expo prebuild --no-install so no paid EAS cloud queue is needed.',
  },
  {
    id: 'react-native',
    label: 'React Native (Bare CLI)',
    shortLabel: 'React Native',
    language: 'TypeScript / JavaScript',
    category: 'Cross-Platform',
    buildCommand: 'npm ci && cd android && ./gradlew assemble / bundle',
    apkOutputGlob: 'android/app/build/outputs/apk/**/*.apk',
    aabOutputGlob: 'android/app/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '4–7 min',
    signatureFiles: ['package.json', 'metro.config.js', 'android/build.gradle'],
    description: 'Bare React Native apps with custom native Android modules and Gradle.',
    notes: 'Auto-detects npm, yarn, or pnpm lockfile and caches node_modules + Gradle.',
  },
  {
    id: 'capacitor',
    label: 'Capacitor / Ionic',
    shortLabel: 'Capacitor',
    language: 'TypeScript / JavaScript',
    category: 'Web-to-APK',
    buildCommand: 'npm run build && npx cap sync android && ./gradlew',
    apkOutputGlob: 'android/app/build/outputs/apk/**/*.apk',
    aabOutputGlob: 'android/app/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '2–5 min',
    signatureFiles: ['capacitor.config.ts', 'capacitor.config.json', 'ionic.config.json'],
    description: 'Hybrid web apps packaged as native Android APK/AAB with Capacitor.',
    notes: 'Adds android platform automatically if omitted from the repo.',
  },
  {
    id: 'cordova-ionic',
    label: 'Apache Cordova',
    shortLabel: 'Cordova',
    language: 'JavaScript / HTML',
    category: 'Web-to-APK',
    buildCommand: 'npx cordova build android',
    apkOutputGlob: 'platforms/android/app/build/outputs/apk/**/*.apk',
    aabOutputGlob: 'platforms/android/app/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '3–5 min',
    signatureFiles: ['config.xml', 'www/index.html'],
    description: 'Legacy Cordova or PhoneGap HTML/JS mobile repositories.',
    notes: 'Automatically installs the android platform if platforms/android is missing.',
  },
  {
    id: 'web-spa',
    label: 'React / Vue / Vite / Next.js Web App',
    shortLabel: 'Web SPA',
    language: 'TypeScript / JavaScript',
    category: 'Web-to-APK',
    buildCommand: 'npm run build -> Auto Capacitor Wrapper -> Gradle',
    apkOutputGlob: 'android/app/build/outputs/apk/**/*.apk',
    aabOutputGlob: 'android/app/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '3–5 min',
    signatureFiles: ['package.json', 'vite.config.ts', 'next.config.js', 'nuxt.config.ts'],
    description: 'Modern web apps automatically built and wrapped into a native Android APK/AAB via Capacitor.',
    notes: 'Detects dist/, build/, out/, or www/ output automatically with zero manual config.',
  },
  {
    id: 'web-static',
    label: 'HTML / CSS / JS Static Site',
    shortLabel: 'HTML/JS',
    language: 'HTML / CSS / JS',
    category: 'Web-to-APK',
    buildCommand: 'Auto Capacitor Wrapper -> Gradle assemble / bundle',
    apkOutputGlob: 'android/app/build/outputs/apk/**/*.apk',
    aabOutputGlob: 'android/app/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '2–4 min',
    signatureFiles: ['index.html'],
    description: 'Pure HTML, CSS, and JavaScript web projects converted straight to installable APK/AAB.',
    notes: 'Generates package.json, capacitor.config.json, and Android project automatically in CI.',
  },
  {
    id: 'python-kivy',
    label: 'Python (Kivy / Buildozer / Flet)',
    shortLabel: 'Python',
    language: 'Python',
    category: 'Cross-Platform',
    buildCommand: 'buildozer android debug / release',
    apkOutputGlob: 'bin/*.apk',
    aabOutputGlob: 'bin/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '6–12 min',
    signatureFiles: ['buildozer.spec', 'main.py', 'requirements.txt', 'pyproject.toml'],
    description: 'Python Android applications powered by Kivy, Buildozer, or Flet.',
    notes: 'Auto-creates a baseline buildozer.spec when only main.py is present and caches .buildozer.',
  },
  {
    id: 'dotnet-maui',
    label: '.NET MAUI / Xamarin',
    shortLabel: '.NET MAUI',
    language: 'C#',
    category: 'Cross-Platform',
    buildCommand: 'dotnet publish -f net8.0-android',
    apkOutputGlob: 'bin/Release/**/publish/*-Signed.apk',
    aabOutputGlob: 'bin/Release/**/publish/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '4–8 min',
    signatureFiles: ['.csproj', 'MauiProgram.cs'],
    description: 'C# cross-platform Android applications built with .NET MAUI.',
    notes: 'Installs the android workload and supports both APK and Play Store AAB outputs.',
  },
  {
    id: 'unity',
    label: 'Unity Android Game',
    shortLabel: 'Unity',
    language: 'C#',
    category: 'Game & Engine',
    buildCommand: 'game-ci/unity-builder (Android APK / AAB)',
    apkOutputGlob: 'build/Android/*.apk',
    aabOutputGlob: 'build/Android/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '10–20 min',
    signatureFiles: ['ProjectSettings/ProjectVersion.txt', 'Assets/'],
    description: 'Unity 2D/3D Android games built via GameCI runner actions.',
    notes: 'Requires UNITY_LICENSE secret in GitHub repo settings for headless builds.',
  },
  {
    id: 'godot',
    label: 'Godot Engine Android Game',
    shortLabel: 'Godot',
    language: 'GDScript / C#',
    category: 'Game & Engine',
    buildCommand: 'godot --headless --export-release Android',
    apkOutputGlob: 'build/android/*.apk',
    aabOutputGlob: 'build/android/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '3–6 min',
    signatureFiles: ['project.godot', 'export_presets.cfg'],
    description: 'Godot 4 games exported headlessly with official Android export templates.',
    notes: 'Auto-downloads matching Godot export templates for fast repeatable builds.',
  },
  {
    id: 'rust-tauri',
    label: 'Rust / Tauri Mobile',
    shortLabel: 'Rust / Tauri',
    language: 'Rust',
    category: 'Systems',
    buildCommand: 'cargo tauri android build',
    apkOutputGlob: 'src-tauri/gen/android/app/build/outputs/apk/**/*.apk',
    aabOutputGlob: 'src-tauri/gen/android/app/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '6–12 min',
    signatureFiles: ['src-tauri/tauri.conf.json', 'Cargo.toml'],
    description: 'Tauri v2 mobile and Rust Android libraries compiled with cargo-ndk.',
    notes: 'Installs Android Rust targets (aarch64, armv7, x86_64) and caches Cargo registry.',
  },
  {
    id: 'cpp-ndk',
    label: 'C / C++ (Android NDK / CMake)',
    shortLabel: 'C / C++',
    language: 'C / C++',
    category: 'Systems',
    buildCommand: 'CMake + Gradle NDK assemble / bundle',
    apkOutputGlob: '**/build/outputs/apk/**/*.apk',
    aabOutputGlob: '**/build/outputs/bundle/**/*.aab',
    supportsAab: true,
    supportsFastCache: true,
    estimatedMinutes: '4–8 min',
    signatureFiles: ['CMakeLists.txt', 'Android.mk', 'jni/'],
    description: 'Native C/C++ game engines or NDK Android apps with Gradle & CMake.',
    notes: 'Provisions NDK and CMake automatically via Android SDK manager.',
  },
];

export const STACK_MAP: Record<Exclude<StackId, 'auto'>, StackDefinition> = STACK_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<Exclude<StackId, 'auto'>, StackDefinition>,
);

export function getStackById(id: string): StackDefinition {
  if (id in STACK_MAP) {
    return STACK_MAP[id as Exclude<StackId, 'auto'>];
  }
  return STACK_MAP['android-gradle'];
}

export function sanitizePackageId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .split('.')
    .filter(Boolean)
    .map((part) => (/^[a-z]/.test(part) ? part : `app_${part}`))
    .join('.');
  if (!cleaned) return 'com.haseeb.studio';
  if (!cleaned.includes('.')) return `com.haseeb.studio.${cleaned}`;
  return cleaned.slice(0, 120);
}

export function parseGitHubRepoUrl(input: string): { owner: string; repo: string; branch?: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Support shorthand owner/repo
  const shorthand = trimmed.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(\.git)?$/);
  if (shorthand) {
    return { owner: shorthand[1], repo: shorthand[2] };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.hostname.toLowerCase() !== 'github.com' && parsed.hostname.toLowerCase() !== 'www.github.com') {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!/^[a-zA-Z0-9_.-]+$/.test(owner) || !/^[a-zA-Z0-9_.-]+$/.test(repo)) {
    return null;
  }

  let branch: string | undefined;
  if (segments[2] === 'tree' && segments[3]) {
    branch = segments.slice(3).join('/');
  }

  return { owner, repo, branch };
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '');
}

function extractRootPrefix(paths: string[]): string {
  const clean = paths.map(normalizePath).filter((p) => p && !p.startsWith('__MACOSX/'));
  if (clean.length === 0) return '';
  const firstSegments = new Set(clean.map((p) => p.split('/')[0]));
  // If every file shares a single top-level wrapper folder (common in ZIP exports)
  if (firstSegments.size === 1) {
    const only = Array.from(firstSegments)[0];
    const allNested = clean.every((p) => p.includes('/'));
    if (allNested) return `${only}/`;
  }
  return '';
}

function parseJsonSafe(raw?: string): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface FileContentMap {
  [relativePath: string]: string | undefined;
}

export function detectProjectStack(
  rawPaths: string[],
  contents: FileContentMap = {},
  fallbackName = 'My Android App',
): DetectionResult {
  const normalizedAll = rawPaths
    .map(normalizePath)
    .filter((p) => p && !p.startsWith('__MACOSX/') && !p.includes('/node_modules/') && !p.includes('/.git/'));

  const stripPrefix = extractRootPrefix(normalizedAll);
  const files = normalizedAll.map((p) => (stripPrefix && p.startsWith(stripPrefix) ? p.slice(stripPrefix.length) : p));
  const lowerMap = new Map<string, string>();
  for (const f of files) {
    lowerMap.set(f.toLowerCase(), f);
  }

  const getContent = (relPath: string): string | undefined => {
    const direct = contents[relPath];
    if (direct !== undefined) return direct;
    if (stripPrefix && contents[`${stripPrefix}${relPath}`] !== undefined) {
      return contents[`${stripPrefix}${relPath}`];
    }
    const lowerTarget = relPath.toLowerCase();
    for (const [key, val] of Object.entries(contents)) {
      const normalizedKey = normalizePath(key);
      const strippedKey =
        stripPrefix && normalizedKey.startsWith(stripPrefix)
          ? normalizedKey.slice(stripPrefix.length)
          : normalizedKey;
      if (strippedKey.toLowerCase() === lowerTarget) return val;
    }
    return undefined;
  };

  const hasExact = (rel: string) => lowerMap.has(rel.toLowerCase());
  const findSuffix = (suffix: string) => files.filter((f) => f.toLowerCase().endsWith(suffix.toLowerCase()));
  const findExactName = (name: string) =>
    files.filter((f) => {
      const base = f.split('/').pop() || f;
      return base.toLowerCase() === name.toLowerCase();
    });

  const hasGradleWrapper = findExactName('gradlew').length > 0;
  const hasAndroidFolder = files.some((f) => f.toLowerCase().startsWith('android/'));
  const hasExistingWorkflow = files.some(
    (f) => f.toLowerCase().startsWith('.github/workflows/') && (f.endsWith('.yml') || f.endsWith('.yaml')),
  );

  // Inspect package.json if available
  const pkgRaw = getContent('package.json');
  const pkg = parseJsonSafe(pkgRaw);
  const deps: Record<string, unknown> = {
    ...((pkg?.dependencies as Record<string, unknown>) || {}),
    ...((pkg?.devDependencies as Record<string, unknown>) || {}),
  };

  // Extract baseline metadata
  let suggestedAppName: string | undefined;
  let suggestedPackageId: string | undefined;
  let suggestedVersionName: string | undefined;
  let suggestedVersionCode: number | undefined;

  if (typeof pkg?.name === 'string' && pkg.name.trim()) {
    suggestedAppName = pkg.name
      .replace(/^@[^/]+\//, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    suggestedPackageId = sanitizePackageId(`com.app.${pkg.name.replace(/^@[^/]+\//, '')}`);
  }
  if (typeof pkg?.version === 'string' && pkg.version.trim()) {
    suggestedVersionName = pkg.version.trim();
  }

  // Parse pubspec.yaml metadata
  const pubspec = getContent('pubspec.yaml');
  if (pubspec) {
    const nameMatch = pubspec.match(/^name:\s*([a-zA-Z0-9_]+)/m);
    const versionMatch = pubspec.match(/^version:\s*([0-9]+\.[0-9]+\.[0-9]+)(?:\+([0-9]+))?/m);
    if (nameMatch) {
      suggestedAppName = nameMatch[1].replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      suggestedPackageId = sanitizePackageId(`com.app.${nameMatch[1]}`);
    }
    if (versionMatch) {
      suggestedVersionName = versionMatch[1];
      if (versionMatch[2]) suggestedVersionCode = Number(versionMatch[2]);
    }
  }

  // Parse app.json metadata (Expo / RN)
  const appJson = parseJsonSafe(getContent('app.json'));
  const expoObj = (appJson?.expo as Record<string, unknown>) || appJson;
  if (expoObj) {
    if (typeof expoObj.name === 'string') suggestedAppName = expoObj.name;
    if (typeof expoObj.version === 'string') suggestedVersionName = expoObj.version;
    const androidCfg = expoObj.android as Record<string, unknown> | undefined;
    if (typeof androidCfg?.package === 'string') suggestedPackageId = androidCfg.package;
    if (typeof androidCfg?.versionCode === 'number') suggestedVersionCode = androidCfg.versionCode;
  }

  // Parse build.gradle metadata
  const gradleText =
    getContent('app/build.gradle.kts') ||
    getContent('app/build.gradle') ||
    getContent('android/app/build.gradle.kts') ||
    getContent('android/app/build.gradle') ||
    '';
  if (gradleText) {
    const appIdMatch = gradleText.match(/applicationId\s*(?:=|\s)\s*["']([^"']+)["']/);
    const verNameMatch = gradleText.match(/versionName\s*(?:=|\s)\s*["']([^"']+)["']/);
    const verCodeMatch = gradleText.match(/versionCode\s*(?:=|\s)\s*(\d+)/);
    if (appIdMatch) suggestedPackageId = appIdMatch[1];
    if (verNameMatch) suggestedVersionName = verNameMatch[1];
    if (verCodeMatch) suggestedVersionCode = Number(verCodeMatch[1]);
  }

  // Parse capacitor.config.json / ts
  const capJson = parseJsonSafe(getContent('capacitor.config.json'));
  if (capJson) {
    if (typeof capJson.appId === 'string') suggestedPackageId = capJson.appId;
    if (typeof capJson.appName === 'string') suggestedAppName = capJson.appName;
  }

  // Parse buildozer.spec
  const buildozer = getContent('buildozer.spec');
  if (buildozer) {
    const titleMatch = buildozer.match(/^title\s*=\s*(.+)$/m);
    const pkgNameMatch = buildozer.match(/^package\.name\s*=\s*(.+)$/m);
    const pkgDomMatch = buildozer.match(/^package\.domain\s*=\s*(.+)$/m);
    const verMatch = buildozer.match(/^version\s*=\s*(.+)$/m);
    if (titleMatch) suggestedAppName = titleMatch[1].trim();
    if (pkgNameMatch && pkgDomMatch) {
      suggestedPackageId = sanitizePackageId(`${pkgDomMatch[1].trim()}.${pkgNameMatch[1].trim()}`);
    }
    if (verMatch) suggestedVersionName = verMatch[1].trim();
  }

  if (!suggestedAppName) suggestedAppName = fallbackName;
  if (!suggestedPackageId) suggestedPackageId = sanitizePackageId(`com.haseeb.studio.${fallbackName}`);

  const buildResult = (
    stackId: Exclude<StackId, 'auto'>,
    confidence: DetectionResult['confidence'],
    evidence: string[],
    warning?: string,
  ): DetectionResult => {
    const def = STACK_MAP[stackId];
    return {
      stackId,
      stackLabel: def.label,
      language: def.language,
      confidence,
      evidence: evidence.slice(0, 6),
      projectRoot: stripPrefix ? stripPrefix.slice(0, -1) : '/',
      suggestedAppName,
      suggestedPackageId,
      suggestedVersionName: suggestedVersionName || '1.0.0',
      suggestedVersionCode: suggestedVersionCode || 1,
      hasGradleWrapper,
      hasAndroidFolder,
      hasExistingWorkflow,
      totalFilesScanned: files.length,
      warning,
    };
  };

  // 1. Flutter (Dart)
  if (hasExact('pubspec.yaml')) {
    const evidence = ['pubspec.yaml'];
    if (hasExact('lib/main.dart')) evidence.push('lib/main.dart');
    if (hasAndroidFolder) evidence.push('android/');
    return buildResult(
      'flutter',
      'High',
      evidence,
      !hasAndroidFolder ? 'Missing android/ folder — workflow will run flutter create . --platforms=android automatically.' : undefined,
    );
  }

  // 2. Unity
  if (hasExact('ProjectSettings/ProjectVersion.txt') || (files.some((f) => f.startsWith('Assets/')) && files.some((f) => f.startsWith('ProjectSettings/')))) {
    return buildResult(
      'unity',
      'High',
      ['ProjectSettings/ProjectVersion.txt', 'Assets/'],
      'Add UNITY_LICENSE secret in GitHub repository settings for automated headless builds.',
    );
  }

  // 3. Godot
  if (hasExact('project.godot')) {
    const evidence = ['project.godot'];
    if (hasExact('export_presets.cfg')) evidence.push('export_presets.cfg');
    return buildResult(
      'godot',
      'High',
      evidence,
      !hasExact('export_presets.cfg') ? 'No export_presets.cfg found — add an Android export preset in Godot for Play Store signing.' : undefined,
    );
  }

  // 4. Rust / Tauri Mobile
  if (hasExact('src-tauri/tauri.conf.json') || (hasExact('Cargo.toml') && hasExact('src-tauri/Cargo.toml'))) {
    const evidence = ['Cargo.toml', 'src-tauri/tauri.conf.json'].filter(hasExact);
    return buildResult('rust-tauri', 'High', evidence);
  }

  // 5. .NET MAUI
  const csprojFiles = findSuffix('.csproj');
  if (csprojFiles.length > 0 && (hasExact('MauiProgram.cs') || files.some((f) => f.toLowerCase().includes('mauiprogram.cs')))) {
    return buildResult('dotnet-maui', 'High', [csprojFiles[0], 'MauiProgram.cs']);
  }

  // 6. Python (Kivy / Buildozer / Flet)
  if (hasExact('buildozer.spec')) {
    return buildResult('python-kivy', 'High', ['buildozer.spec', hasExact('main.py') ? 'main.py' : 'requirements.txt']);
  }

  // 7. Expo / React Native
  if (deps.expo || hasExact('eas.json')) {
    const evidence = ['package.json'];
    if (hasExact('app.json')) evidence.push('app.json');
    if (hasExact('app.config.js') || hasExact('app.config.ts')) evidence.push('app.config.*');
    if (hasExact('eas.json')) evidence.push('eas.json');
    return buildResult('expo', 'High', evidence);
  }

  if (deps['react-native'] || (hasExact('metro.config.js') && hasAndroidFolder)) {
    const evidence = ['package.json'];
    if (hasExact('metro.config.js')) evidence.push('metro.config.js');
    if (hasAndroidFolder) evidence.push('android/');
    return buildResult('react-native', 'High', evidence);
  }

  // 8. Capacitor / Ionic
  if (
    deps['@capacitor/core'] ||
    deps['@capacitor/android'] ||
    hasExact('capacitor.config.ts') ||
    hasExact('capacitor.config.js') ||
    hasExact('capacitor.config.json') ||
    hasExact('ionic.config.json')
  ) {
    const evidence = ['capacitor.config', 'ionic.config.json', 'package.json'].filter((f) =>
      files.some((p) => p.toLowerCase().includes(f.toLowerCase())),
    );
    return buildResult('capacitor', 'High', evidence.length ? evidence : ['package.json']);
  }

  // 9. Apache Cordova
  if (hasExact('config.xml') && (hasExact('www/index.html') || files.some((f) => f.toLowerCase().startsWith('www/')))) {
    return buildResult('cordova-ionic', 'High', ['config.xml', 'www/']);
  }

  // 10. Android Native (Kotlin / Java Gradle)
  const gradleFiles = files.filter((f) => {
    const b = f.split('/').pop()?.toLowerCase() || '';
    return b === 'build.gradle' || b === 'build.gradle.kts' || b === 'settings.gradle' || b === 'settings.gradle.kts';
  });
  const manifests = findExactName('AndroidManifest.xml');
  if (gradleFiles.length > 0 || manifests.length > 0) {
    const hasCpp = hasExact('CMakeLists.txt') || findSuffix('CMakeLists.txt').length > 0 || findSuffix('Android.mk').length > 0;
    const evidence = [...gradleFiles.slice(0, 3), ...manifests.slice(0, 2)];
    if (hasCpp && !hasExact('app/src/main/java') && files.some((f) => /\.(cpp|cc|c|h|hpp)$/i.test(f))) {
      evidence.push('CMakeLists.txt');
      return buildResult('cpp-ndk', 'Medium', evidence);
    }
    const langHint = files.some((f) => f.endsWith('.kt')) ? 'Kotlin' : files.some((f) => f.endsWith('.java')) ? 'Java' : undefined;
    const result = buildResult(
      'android-gradle',
      gradleFiles.length > 0 ? 'High' : 'Medium',
      evidence,
      !hasGradleWrapper ? 'No gradlew found — universal workflow will generate the Gradle wrapper automatically.' : undefined,
    );
    if (langHint) result.language = langHint;
    return result;
  }

  // 11. Web SPA (Vite / React / Vue / Next.js)
  if (pkg && (deps.react || deps.vue || deps.svelte || deps.next || deps.vite || deps['@angular/core'] || hasExact('vite.config.ts') || hasExact('vite.config.js'))) {
    const evidence = ['package.json'];
    if (hasExact('vite.config.ts')) evidence.push('vite.config.ts');
    if (hasExact('next.config.js') || hasExact('next.config.mjs')) evidence.push('next.config');
    if (hasExact('index.html')) evidence.push('index.html');
    return buildResult(
      'web-spa',
      'High',
      evidence,
      'Web project detected — workflow will build static bundle and auto-wrap it in Capacitor for Android APK/AAB.',
    );
  }

  // 12. Python script project without buildozer.spec
  if (hasExact('main.py') && (hasExact('requirements.txt') || hasExact('pyproject.toml'))) {
    return buildResult(
      'python-kivy',
      'Medium',
      ['main.py', hasExact('requirements.txt') ? 'requirements.txt' : 'pyproject.toml'],
      'No buildozer.spec found — workflow will auto-generate a baseline spec before building.',
    );
  }

  // 13. C / C++ CMake project
  if (hasExact('CMakeLists.txt') || findSuffix('Android.mk').length > 0) {
    return buildResult('cpp-ndk', 'Medium', ['CMakeLists.txt']);
  }

  // 14. Pure HTML/CSS/JS Static Site
  if (hasExact('index.html') || findSuffix('.html').length > 0) {
    const htmlEvidence = hasExact('index.html') ? ['index.html'] : [findSuffix('.html')[0]];
    return buildResult(
      'web-static',
      hasExact('index.html') ? 'High' : 'Medium',
      htmlEvidence,
      'Static HTML/JS detected — workflow will automatically wrap it with Capacitor to produce an installable APK/AAB.',
    );
  }

  // Fallback: generic android-gradle with clear notice
  return buildResult(
    'android-gradle',
    'Fallback',
    files.slice(0, 4),
    'Could not confirm a unique framework signature. Select the coding language/stack manually below before building.',
  );
}
