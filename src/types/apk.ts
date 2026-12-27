export type StackId =
  | 'auto'
  | 'android-gradle'
  | 'flutter'
  | 'react-native'
  | 'expo'
  | 'capacitor'
  | 'cordova-ionic'
  | 'web-static'
  | 'web-spa'
  | 'python-kivy'
  | 'dotnet-maui'
  | 'unity'
  | 'godot'
  | 'rust-tauri'
  | 'cpp-ndk';

export type OutputFormat = 'apk' | 'aab' | 'both';
export type BuildMode = 'debug' | 'release';
export type SourceType = 'link' | 'upload';
export type BuildStatus = 'draft' | 'queued' | 'building' | 'success' | 'failed';
export type NavView = 'build' | 'library' | 'workflow' | 'playstore' | 'github' | 'developers';

export interface StackDefinition {
  id: Exclude<StackId, 'auto'>;
  label: string;
  shortLabel: string;
  language: string;
  category: 'Native' | 'Cross-Platform' | 'Web-to-APK' | 'Game & Engine' | 'Systems';
  buildCommand: string;
  apkOutputGlob: string;
  aabOutputGlob: string;
  supportsAab: boolean;
  supportsFastCache: boolean;
  estimatedMinutes: string;
  signatureFiles: string[];
  description: string;
  notes: string;
}

export interface DetectionResult {
  stackId: Exclude<StackId, 'auto'>;
  stackLabel: string;
  language: string;
  confidence: 'High' | 'Medium' | 'Fallback';
  evidence: string[];
  projectRoot: string;
  suggestedAppName?: string;
  suggestedPackageId?: string;
  suggestedVersionName?: string;
  suggestedVersionCode?: number;
  hasGradleWrapper: boolean;
  hasAndroidFolder: boolean;
  hasExistingWorkflow: boolean;
  totalFilesScanned: number;
  warning?: string;
}

export interface ApkBuildRecord {
  id: string;
  ownerId: string;
  appName: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  sourceType: SourceType;
  sourceRef: string;
  branch: string;
  stackId: string;
  stackLabel: string;
  language: string;
  outputFormat: OutputFormat;
  buildMode: BuildMode;
  status: BuildStatus;
  builderRepo?: string;
  workflowRunId?: string;
  workflowRunUrl?: string;
  downloadUrl?: string;
  releaseUrl?: string;
  artifactSizeBytes?: number;
  playStoreReady: boolean;
  notes?: string;
  createdAtMs: number;
  updatedAtMs: number;
  isLocalOnly?: boolean;
}

export interface BuilderConfigRecord {
  ownerId: string;
  defaultBuilderRepo: string;
  defaultBranch: string;
  defaultOutputFormat: OutputFormat;
  defaultBuildMode: BuildMode;
  publishToReleases: boolean;
  targetSdk: number;
  updatedAtMs?: number;
}

export interface GitHubUserSummary {
  login: string;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
  publicRepos: number;
  scopes: string[];
}

export interface GitHubRepoSummary {
  id: number;
  fullName: string;
  name: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  description: string | null;
  language: string | null;
  htmlUrl: string;
  updatedAt: string;
}

export interface GitHubRunDetails {
  id: number;
  runNumber?: number;
  name: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  headBranch: string;
  createdAt: string;
  updatedAt: string;
  jobs: Array<{
    id: number;
    name: string;
    status: string;
    conclusion: string | null;
    steps: Array<{
      name: string;
      status: string;
      conclusion: string | null;
      number: number;
    }>;
  }>;
  artifacts: Array<{
    id: number;
    name: string;
    sizeInBytes: number;
    archiveDownloadUrl: string;
    expired: boolean;
  }>;
  releases: Array<{
    id: number;
    tagName: string;
    name: string;
    body?: string;
    htmlUrl: string;
    assets: Array<{
      id: number;
      name: string;
      size: number;
      browserDownloadUrl: string;
    }>;
  }>;
}

export interface WorkflowOptions {
  workflowName: string;
  stackId: StackId;
  outputFormat: OutputFormat;
  buildMode: BuildMode;
  javaVersion: '17' | '21';
  targetSdk: number;
  publishToRelease: boolean;
  enableFastCache: boolean;
  allowExternalRepoClone: boolean;
  minSdk: number;
  defaultPackageId: string;
  defaultAppName: string;
}
