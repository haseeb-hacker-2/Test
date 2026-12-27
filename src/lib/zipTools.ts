import JSZip from 'jszip';
import { detectProjectStack } from '../shared/stackCatalog';
import type { DetectionResult } from '../types/apk';

export interface InspectedArchive {
  sourceLabel: string;
  fileCount: number;
  skippedCount: number;
  totalBytes: number;
  detection: DetectionResult;
  zipBlob: Blob;
  samplePaths: string[];
}

const SKIP_SEGMENTS = [
  'node_modules/',
  '.git/',
  '.gradle/',
  '.dart_tool/',
  '__MACOSX/',
  'build/intermediates/',
  '.next/cache/',
];

const MANIFEST_NAMES = new Set([
  'package.json',
  'pubspec.yaml',
  'app.json',
  'capacitor.config.json',
  'build.gradle',
  'build.gradle.kts',
  'buildozer.spec',
  'config.xml',
  'project.godot',
  'tauri.conf.json',
]);

function shouldSkipPath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.includes('..')) return true;
  return SKIP_SEGMENTS.some((seg) => norm.startsWith(seg) || norm.includes(`/${seg}`));
}

function shouldReadManifest(relPath: string): boolean {
  const parts = relPath.replace(/\\/g, '/').split('/');
  const base = parts[parts.length - 1]?.toLowerCase() || '';
  return MANIFEST_NAMES.has(base) && parts.length <= 4;
}

function stripCommonRootPrefix(paths: string[]): string {
  if (paths.length === 0) return '';
  let prefix = '';
  for (let depth = 0; depth < 3; depth += 1) {
    const candidateParts = paths.map((p) => {
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf('/');
      return slash > 0 ? rest.slice(0, slash + 1) : '';
    });
    const first = candidateParts[0];
    if (!first || !candidateParts.every((seg) => seg === first)) {
      break;
    }
    prefix += first;
  }
  return prefix;
}

export async function inspectUploadedZip(file: File): Promise<InspectedArchive> {
  const loaded = await JSZip.loadAsync(file);
  const rawEntries: Array<{ norm: string; data: Uint8Array }> = [];
  let skippedCount = 0;

  const entries = Object.values(loaded.files);
  for (const entry of entries) {
    if (entry.dir) continue;
    const norm = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (shouldSkipPath(norm)) {
      skippedCount += 1;
      continue;
    }
    const data = await entry.async('uint8array');
    rawEntries.push({ norm, data });
  }

  const rootPrefix = stripCommonRootPrefix(rawEntries.map((e) => e.norm));
  const keptPaths: string[] = [];
  const manifestContents: Record<string, string> = {};
  const cleanZip = new JSZip();

  for (const { norm, data } of rawEntries) {
    const rel = rootPrefix ? norm.slice(rootPrefix.length) : norm;
    if (!rel) continue;
    keptPaths.push(rel);
    cleanZip.file(rel, data);

    if (shouldReadManifest(rel) && data.byteLength < 200_000) {
      try {
        manifestContents[rel] = new TextDecoder('utf-8').decode(data);
      } catch {
        // Ignore binary edge cases
      }
    }
  }

  const fallbackName = file.name.replace(/\.zip$/i, '').replace(/[-_]+/g, ' ') || 'Uploaded App';
  const detection = detectProjectStack(keptPaths, manifestContents, fallbackName);
  const zipBlob = await cleanZip.generateAsync({ type: 'blob', compression: 'DEFLATE' });

  return {
    sourceLabel: file.name,
    fileCount: keptPaths.length,
    skippedCount,
    totalBytes: zipBlob.size,
    detection,
    zipBlob,
    samplePaths: keptPaths.slice(0, 12),
  };
}

export async function inspectLocalFolder(fileList: FileList): Promise<InspectedArchive> {
  const files = Array.from(fileList);
  const rawEntries: Array<{ norm: string; buffer: ArrayBuffer }> = [];
  let skippedCount = 0;

  let folderName = 'Local Project';
  if (files[0]) {
    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || files[0].name;
    const seg = firstRel.split('/')[0];
    if (seg) folderName = seg;
  }

  for (const file of files) {
    const rel = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (shouldSkipPath(rel)) {
      skippedCount += 1;
      continue;
    }
    const buffer = await file.arrayBuffer();
    rawEntries.push({ norm: rel, buffer });
  }

  const rootPrefix = stripCommonRootPrefix(rawEntries.map((e) => e.norm));
  const keptPaths: string[] = [];
  const manifestContents: Record<string, string> = {};
  const cleanZip = new JSZip();

  for (const { norm, buffer } of rawEntries) {
    const rel = rootPrefix ? norm.slice(rootPrefix.length) : norm;
    if (!rel) continue;
    keptPaths.push(rel);
    cleanZip.file(rel, buffer);

    if (shouldReadManifest(rel) && buffer.byteLength < 200_000) {
      try {
        manifestContents[rel] = new TextDecoder('utf-8').decode(buffer);
      } catch {
        // Ignore decode issues
      }
    }
  }

  const detection = detectProjectStack(keptPaths, manifestContents, folderName.replace(/[-_]+/g, ' '));
  const zipBlob = await cleanZip.generateAsync({ type: 'blob', compression: 'DEFLATE' });

  return {
    sourceLabel: folderName,
    fileCount: keptPaths.length,
    skippedCount,
    totalBytes: zipBlob.size,
    detection,
    zipBlob,
    samplePaths: keptPaths.slice(0, 12),
  };
}

export async function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): Promise<void> {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function downloadBuildBundle(
  sourceZipBlob: Blob | null,
  workflowYaml: string,
  appName: string,
  stackLabel: string,
  packageId: string,
): Promise<void> {
  const bundle = sourceZipBlob ? await JSZip.loadAsync(sourceZipBlob) : new JSZip();
  bundle.file('.github/workflows/universal-android-build.yml', workflowYaml);
  bundle.file(
    'HASEEB-BUILD-GUIDE.md',
    `# ${appName} — HASEEB Build Guide\n\n` +
      `- Detected Stack: ${stackLabel}\n` +
      `- Package ID: ${packageId}\n` +
      `- Workflow Path: .github/workflows/universal-android-build.yml\n\n` +
      `## Quick Steps\n` +
      `1. Extract this archive or push its contents to a GitHub repository.\n` +
      `2. (Optional for Play Store Release Signing) Add these Repository Secrets under Settings -> Secrets and variables -> Actions:\n` +
      `   - KEYSTORE_BASE64\n` +
      `   - KEYSTORE_PASSWORD\n` +
      `   - KEY_ALIAS\n` +
      `   - KEY_PASSWORD\n` +
      `3. Open the Actions tab in GitHub, select "HASEEB Universal Android Build", and click "Run workflow".\n` +
      `4. Your signed APK and Play Store AAB will appear under Artifacts and GitHub Releases.\n`,
  );

  const outBlob = await bundle.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const safeSlug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'haseeb-studio-project';
  const url = URL.createObjectURL(outBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeSlug}-haseeb-bundle.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
