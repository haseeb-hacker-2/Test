import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { ApkBuildRecord, BuilderConfigRecord, BuildStatus } from '../types/apk';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const LOCAL_LIBRARY_KEY = 'haseeb_studio_library_v1';
const LOCAL_CONFIG_KEY = 'haseeb_studio_config_v1';

const BUILDS_COLLECTION = 'apkBuilds';
const CONFIGS_COLLECTION = 'builderConfigs';

function clampString(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

function safeHttpsUrl(url?: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'https:') return parsed.toString().slice(0, 600);
    return '';
  } catch {
    return '';
  }
}

function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return Date.now();
}

export function loadLocalLibrary(): ApkBuildRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_LIBRARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalLibrary(items: ApkBuildRecord[]): void {
  try {
    localStorage.setItem(LOCAL_LIBRARY_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalConfig(): BuilderConfigRecord {
  try {
    const raw = localStorage.getItem(LOCAL_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BuilderConfigRecord>;
      return {
        ownerId: 'local',
        defaultBuilderRepo: parsed.defaultBuilderRepo || '',
        defaultBranch: parsed.defaultBranch || 'main',
        defaultOutputFormat: parsed.defaultOutputFormat || 'both',
        defaultBuildMode: parsed.defaultBuildMode || 'release',
        publishToReleases: parsed.publishToReleases ?? true,
        targetSdk: parsed.targetSdk || 35,
      };
    }
  } catch {
    // Ignore parse error
  }
  return {
    ownerId: 'local',
    defaultBuilderRepo: '',
    defaultBranch: 'main',
    defaultOutputFormat: 'both',
    defaultBuildMode: 'release',
    publishToReleases: true,
    targetSdk: 35,
  };
}

export function saveLocalConfig(cfg: BuilderConfigRecord): void {
  try {
    localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage error
  }
}

export function subscribeUserBuilds(
  uid: string,
  onData: (builds: ApkBuildRecord[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(collection(db, BUILDS_COLLECTION), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ApkBuildRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          appName: String(data.appName || 'Untitled App'),
          packageId: String(data.packageId || 'com.haseeb.studio'),
          versionName: String(data.versionName || '1.0.0'),
          versionCode: Number(data.versionCode || 1),
          sourceType: data.sourceType === 'upload' ? 'upload' : 'link',
          sourceRef: String(data.sourceRef || ''),
          branch: String(data.branch || 'main'),
          stackId: String(data.stackId || 'android-gradle'),
          stackLabel: String(data.stackLabel || 'Android Native'),
          language: String(data.language || 'Kotlin / Java'),
          outputFormat:
            data.outputFormat === 'apk' || data.outputFormat === 'aab' || data.outputFormat === 'both'
              ? data.outputFormat
              : 'both',
          buildMode: data.buildMode === 'debug' ? 'debug' : 'release',
          status:
            data.status === 'draft' ||
            data.status === 'queued' ||
            data.status === 'building' ||
            data.status === 'success' ||
            data.status === 'failed'
              ? data.status
              : 'draft',
          builderRepo: typeof data.builderRepo === 'string' ? data.builderRepo : undefined,
          workflowRunId: typeof data.workflowRunId === 'string' ? data.workflowRunId : undefined,
          workflowRunUrl: typeof data.workflowRunUrl === 'string' ? data.workflowRunUrl : undefined,
          downloadUrl: typeof data.downloadUrl === 'string' ? data.downloadUrl : undefined,
          releaseUrl: typeof data.releaseUrl === 'string' ? data.releaseUrl : undefined,
          artifactSizeBytes: typeof data.artifactSizeBytes === 'number' ? data.artifactSizeBytes : undefined,
          playStoreReady: Boolean(data.playStoreReady),
          notes: typeof data.notes === 'string' ? data.notes : undefined,
          createdAtMs: timestampToMs(data.createdAt),
          updatedAtMs: timestampToMs(data.updatedAt),
        };
      });
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, BUILDS_COLLECTION);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) onError(wrapped);
      }
    },
  );
}

export async function createBuildRecord(
  input: Omit<ApkBuildRecord, 'id' | 'ownerId' | 'createdAtMs' | 'updatedAtMs'>,
): Promise<ApkBuildRecord> {
  const uid = auth.currentUser?.uid;
  const id = `bld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  if (!uid) {
    const localRecord: ApkBuildRecord = {
      ...input,
      id,
      ownerId: 'local',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      isLocalOnly: true,
    };
    const existing = loadLocalLibrary();
    saveLocalLibrary([localRecord, ...existing]);
    return localRecord;
  }

  const pkgPattern = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)*$/;
  const validPkg = pkgPattern.test(input.packageId) ? input.packageId.slice(0, 160) : 'com.haseeb.studio';

  const payload = {
    ownerId: uid,
    appName: clampString(input.appName, 100) || 'Untitled App',
    packageId: validPkg,
    versionName: clampString(input.versionName, 40) || '1.0.0',
    versionCode: Math.max(1, Math.min(999999, Math.trunc(input.versionCode || 1))),
    sourceType: input.sourceType,
    sourceRef: clampString(input.sourceRef, 500) || 'local-source',
    branch: clampString(input.branch, 120) || 'main',
    stackId: clampString(input.stackId, 60) || 'android-gradle',
    stackLabel: clampString(input.stackLabel, 80) || 'Android Native',
    language: clampString(input.language, 60) || 'Kotlin / Java',
    outputFormat: input.outputFormat,
    buildMode: input.buildMode,
    status: input.status,
    builderRepo: clampString(input.builderRepo, 200),
    workflowRunId: clampString(input.workflowRunId, 40),
    workflowRunUrl: safeHttpsUrl(input.workflowRunUrl),
    downloadUrl: safeHttpsUrl(input.downloadUrl),
    releaseUrl: safeHttpsUrl(input.releaseUrl),
    artifactSizeBytes: Math.max(0, Math.trunc(input.artifactSizeBytes || 0)),
    playStoreReady: Boolean(input.playStoreReady),
    notes: clampString(input.notes, 1000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, BUILDS_COLLECTION, id), payload);
    return {
      ...input,
      id,
      ownerId: uid,
      packageId: validPkg,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${BUILDS_COLLECTION}/${id}`);
  }
}

export async function updateBuildStatus(
  id: string,
  patch: {
    status: BuildStatus;
    workflowRunId?: string;
    downloadUrl?: string;
    releaseUrl?: string;
    workflowRunUrl?: string;
    artifactSizeBytes?: number;
    notes?: string;
  },
): Promise<void> {
  const uid = auth.currentUser?.uid;
  const localItems = loadLocalLibrary();
  const matchedLocal = localItems.find((item) => item.id === id);

  if (!uid || matchedLocal?.isLocalOnly) {
    const items = localItems.map((item) =>
      item.id === id ? { ...item, ...patch, updatedAtMs: Date.now() } : item,
    );
    saveLocalLibrary(items);
    return;
  }

  const updatePayload: Record<string, unknown> = {
    status: patch.status,
    updatedAt: serverTimestamp(),
  };
  if (patch.workflowRunId !== undefined) updatePayload.workflowRunId = clampString(patch.workflowRunId, 40);
  if (patch.downloadUrl !== undefined) updatePayload.downloadUrl = safeHttpsUrl(patch.downloadUrl);
  if (patch.releaseUrl !== undefined) updatePayload.releaseUrl = safeHttpsUrl(patch.releaseUrl);
  if (patch.workflowRunUrl !== undefined) updatePayload.workflowRunUrl = safeHttpsUrl(patch.workflowRunUrl);
  if (patch.artifactSizeBytes !== undefined) {
    updatePayload.artifactSizeBytes = Math.max(0, Math.trunc(patch.artifactSizeBytes));
  }
  if (patch.notes !== undefined) updatePayload.notes = clampString(patch.notes, 1000);

  try {
    await updateDoc(doc(db, BUILDS_COLLECTION, id), updatePayload);
  } catch (error) {
    // Also update local cache cleanly if record only existed locally
    if (matchedLocal) {
      saveLocalLibrary(
        localItems.map((item) => (item.id === id ? { ...item, ...patch, updatedAtMs: Date.now() } : item)),
      );
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, `${BUILDS_COLLECTION}/${id}`);
  }
}

export async function deleteBuildRecord(id: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  const localItems = loadLocalLibrary();
  const matchedLocal = localItems.find((item) => item.id === id);

  if (!uid || matchedLocal?.isLocalOnly) {
    saveLocalLibrary(localItems.filter((item) => item.id !== id));
    return;
  }
  try {
    await deleteDoc(doc(db, BUILDS_COLLECTION, id));
  } catch (error) {
    if (matchedLocal) {
      saveLocalLibrary(localItems.filter((item) => item.id !== id));
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, `${BUILDS_COLLECTION}/${id}`);
  }
}

export async function fetchBuilderConfig(uid: string): Promise<BuilderConfigRecord> {
  const localCfg = loadLocalConfig();
  try {
    const snap = await getDoc(doc(db, CONFIGS_COLLECTION, uid));
    if (!snap.exists()) {
      const merged: BuilderConfigRecord = {
        ...localCfg,
        ownerId: uid,
      };
      // Preserve locally saved builder repo/settings into Firestore on first sign-in
      if (localCfg.defaultBuilderRepo) {
        void saveBuilderConfig(merged).catch(() => {});
      }
      saveLocalConfig(merged);
      return merged;
    }
    const data = snap.data();
    const resolved: BuilderConfigRecord = {
      ownerId: uid,
      defaultBuilderRepo:
        (typeof data.defaultBuilderRepo === 'string' && data.defaultBuilderRepo.trim()) ||
        localCfg.defaultBuilderRepo ||
        '',
      defaultBranch: typeof data.defaultBranch === 'string' && data.defaultBranch ? data.defaultBranch : localCfg.defaultBranch || 'main',
      defaultOutputFormat:
        data.defaultOutputFormat === 'apk' || data.defaultOutputFormat === 'aab' || data.defaultOutputFormat === 'both'
          ? data.defaultOutputFormat
          : localCfg.defaultOutputFormat || 'both',
      defaultBuildMode: data.defaultBuildMode === 'debug' ? 'debug' : data.defaultBuildMode === 'release' ? 'release' : localCfg.defaultBuildMode || 'release',
      publishToReleases: typeof data.publishToReleases === 'boolean' ? data.publishToReleases : localCfg.publishToReleases,
      targetSdk: Number(data.targetSdk || localCfg.targetSdk || 35),
      updatedAtMs: timestampToMs(data.updatedAt),
    };
    saveLocalConfig(resolved);
    return resolved;
  } catch (error) {
    // Fallback cleanly to locally saved config instead of losing settings
    console.warn('Cloud config fallback to local:', error);
    return { ...localCfg, ownerId: uid };
  }
}

export async function saveBuilderConfig(cfg: BuilderConfigRecord): Promise<void> {
  // Always mirror config locally so data persists even without sign-in or offline
  saveLocalConfig({ ...cfg, ownerId: auth.currentUser?.uid || 'local' });

  const uid = auth.currentUser?.uid;
  if (!uid) return;

  const payload = {
    ownerId: uid,
    defaultBuilderRepo: clampString(cfg.defaultBuilderRepo, 200),
    defaultBranch: clampString(cfg.defaultBranch, 120) || 'main',
    defaultOutputFormat: cfg.defaultOutputFormat,
    defaultBuildMode: cfg.defaultBuildMode,
    publishToReleases: Boolean(cfg.publishToReleases),
    targetSdk: Math.max(24, Math.min(36, Math.trunc(cfg.targetSdk || 35))),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, CONFIGS_COLLECTION, uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${CONFIGS_COLLECTION}/${uid}`);
  }
}

// Automatically migrate any local-only builds saved before signing in into Firestore
export async function syncLocalDataToCloud(uid: string): Promise<number> {
  const localItems = loadLocalLibrary();
  const pending = localItems.filter((item) => item.isLocalOnly || item.ownerId === 'local');
  if (pending.length === 0) return 0;

  let syncedCount = 0;
  const remaining: ApkBuildRecord[] = [];
  const pkgPattern = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)*$/;

  for (const item of pending) {
    try {
      const validPkg = pkgPattern.test(item.packageId) ? item.packageId.slice(0, 160) : 'com.haseeb.studio';
      await setDoc(doc(db, BUILDS_COLLECTION, item.id), {
        ownerId: uid,
        appName: clampString(item.appName, 100) || 'Untitled App',
        packageId: validPkg,
        versionName: clampString(item.versionName, 40) || '1.0.0',
        versionCode: Math.max(1, Math.min(999999, Math.trunc(item.versionCode || 1))),
        sourceType: item.sourceType,
        sourceRef: clampString(item.sourceRef, 500) || 'local-source',
        branch: clampString(item.branch, 120) || 'main',
        stackId: clampString(item.stackId, 60) || 'android-gradle',
        stackLabel: clampString(item.stackLabel, 80) || 'Android Native',
        language: clampString(item.language, 60) || 'Kotlin / Java',
        outputFormat: item.outputFormat,
        buildMode: item.buildMode,
        status: item.status,
        builderRepo: clampString(item.builderRepo, 200),
        workflowRunId: clampString(item.workflowRunId, 40),
        workflowRunUrl: safeHttpsUrl(item.workflowRunUrl),
        downloadUrl: safeHttpsUrl(item.downloadUrl),
        releaseUrl: safeHttpsUrl(item.releaseUrl),
        artifactSizeBytes: Math.max(0, Math.trunc(item.artifactSizeBytes || 0)),
        playStoreReady: Boolean(item.playStoreReady),
        notes: clampString(item.notes, 1000),
        createdAt: Timestamp.fromMillis(item.createdAtMs || Date.now()),
        updatedAt: serverTimestamp(),
      });
      syncedCount += 1;
    } catch {
      remaining.push(item);
    }
  }

  saveLocalLibrary(remaining);
  return syncedCount;
}
