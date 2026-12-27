import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  FolderOpen,
  Link2,
  Loader2,
  Play,
  ScanSearch,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  detectGitHubRepo,
  dispatchRepoBuild,
  formatBytes,
  uploadZipAndBuild,
} from '../lib/githubClient';
import {
  downloadBuildBundle,
  inspectLocalFolder,
  inspectUploadedZip,
  type InspectedArchive,
} from '../lib/zipTools';
import { getStackById, parseGitHubRepoUrl, sanitizePackageId, STACK_CATALOG } from '../shared/stackCatalog';
import { DEFAULT_WORKFLOW_OPTIONS, generateUniversalWorkflowYaml } from '../shared/workflowGenerator';
import type {
  ApkBuildRecord,
  BuilderConfigRecord,
  BuildMode,
  DetectionResult,
  GitHubRepoSummary,
  NavView,
  OutputFormat,
  SourceType,
  StackId,
} from '../types/apk';

interface NewBuildViewProps {
  githubToken: string;
  githubRepos: GitHubRepoSummary[];
  config: BuilderConfigRecord;
  rebuildSeed: ApkBuildRecord | null;
  onClearRebuildSeed: () => void;
  onBuildCreated: (
    record: Omit<ApkBuildRecord, 'id' | 'ownerId' | 'createdAtMs' | 'updatedAtMs'>,
  ) => Promise<ApkBuildRecord>;
  onNavigate: (view: NavView) => void;
}

export function NewBuildView({
  githubToken,
  githubRepos,
  config,
  rebuildSeed,
  onClearRebuildSeed,
  onBuildCreated,
  onNavigate,
}: NewBuildViewProps) {
  const [sourceType, setSourceType] = useState<SourceType>('link');
  const [repoUrl, setRepoUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [selectedStack, setSelectedStack] = useState<StackId>('auto');
  const [outputFormat, setOutputFormat] = useState<OutputFormat>(config.defaultOutputFormat || 'both');
  const [buildMode, setBuildMode] = useState<BuildMode>(config.defaultBuildMode || 'release');
  const [appName, setAppName] = useState('');
  const [packageId, setPackageId] = useState('com.haseeb.studio');
  const [versionName, setVersionName] = useState('1.0.0');
  const [versionCode, setVersionCode] = useState(1);
  const [publishRelease, setPublishRelease] = useState(config.publishToReleases);
  const [builderRepo, setBuilderRepo] = useState(config.defaultBuilderRepo);
  const [notes, setNotes] = useState('');

  const [detection, setDetection] = useState<DetectionResult | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [archive, setArchive] = useState<InspectedArchive | null>(null);
  const [inspectingLocal, setInspectingLocal] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [downloadingBundle, setDownloadingBundle] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success' | 'info'; message: string } | null>(null);

  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (config.defaultBuilderRepo && !builderRepo) {
      setBuilderRepo(config.defaultBuilderRepo);
    }
  }, [config.defaultBuilderRepo, builderRepo]);

  // Populate fields when user clicks "Rebuild in Studio" from APK Library
  useEffect(() => {
    if (!rebuildSeed) return;
    setSourceType(rebuildSeed.sourceType);
    if (rebuildSeed.sourceType === 'link') {
      setRepoUrl(rebuildSeed.sourceRef);
    }
    setBranch(rebuildSeed.branch || 'main');
    setSelectedStack((rebuildSeed.stackId as StackId) || 'auto');
    setOutputFormat(rebuildSeed.outputFormat);
    setBuildMode(rebuildSeed.buildMode);
    setAppName(rebuildSeed.appName);
    setPackageId(rebuildSeed.packageId);
    setVersionName(rebuildSeed.versionName);
    setVersionCode(rebuildSeed.versionCode + 1);
    if (rebuildSeed.builderRepo) setBuilderRepo(rebuildSeed.builderRepo);
    setNotes(`Rebuild of v${rebuildSeed.versionName} (${rebuildSeed.versionCode})`);
    setFeedback({
      type: 'info',
      message: `Loaded settings for ${rebuildSeed.appName} with versionCode bumped to ${rebuildSeed.versionCode + 1}.`,
    });
    onClearRebuildSeed();
  }, [rebuildSeed, onClearRebuildSeed]);

  const effectiveStackId =
    selectedStack === 'auto'
      ? detection?.stackId || 'android-gradle'
      : selectedStack;
  const effectiveStack = getStackById(effectiveStackId);

  const applyDetection = (result: DetectionResult) => {
    setDetection(result);
    if (!appName && result.suggestedAppName) setAppName(result.suggestedAppName);
    if (result.suggestedPackageId) setPackageId(result.suggestedPackageId);
    if (result.suggestedVersionName) setVersionName(result.suggestedVersionName);
    if (result.suggestedVersionCode) setVersionCode(result.suggestedVersionCode);
  };

  const handleAutoDetectLink = async () => {
    const trimmed = repoUrl.trim();
    if (!trimmed) {
      setFeedback({ type: 'error', message: 'Paste a GitHub repository URL or owner/repo first.' });
      return;
    }
    const parsed = parseGitHubRepoUrl(trimmed);
    if (!parsed) {
      setFeedback({
        type: 'error',
        message: 'Enter a valid GitHub link (e.g. https://github.com/owner/repo or owner/repo).',
      });
      return;
    }

    setDetecting(true);
    setFeedback(null);
    try {
      const targetBranch = parsed.branch || branch;
      const res = await detectGitHubRepo(trimmed, targetBranch, githubToken);
      setBranch(res.repo.branch);
      setSelectedStack('auto');
      applyDetection(res.detection);
      if (!appName) setAppName(res.detection.suggestedAppName || res.repo.repo);
      setFeedback({
        type: 'success',
        message: `Detected ${res.detection.stackLabel} (${res.detection.language}) across ${res.detection.totalFilesScanned} files.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Auto-detection failed.',
      });
    } finally {
      setDetecting(false);
    }
  };

  const handleZipFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setFeedback({ type: 'error', message: 'Please select a .zip archive (or use Select Folder).' });
      return;
    }
    setInspectingLocal(true);
    setFeedback(null);
    try {
      const result = await inspectUploadedZip(file);
      setArchive(result);
      setSelectedStack('auto');
      applyDetection(result.detection);
      if (!appName) setAppName(result.detection.suggestedAppName || file.name.replace(/\.zip$/i, ''));
      setFeedback({
        type: 'success',
        message: `Inspected ${result.fileCount} source files and detected ${result.detection.stackLabel}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not inspect this ZIP file.',
      });
    } finally {
      setInspectingLocal(false);
    }
  };

  const handleFolderFiles = async (fileList: FileList) => {
    if (fileList.length === 0) return;
    setInspectingLocal(true);
    setFeedback(null);
    try {
      const result = await inspectLocalFolder(fileList);
      setArchive(result);
      setSelectedStack('auto');
      applyDetection(result.detection);
      if (!appName) setAppName(result.detection.suggestedAppName || result.sourceLabel);
      setFeedback({
        type: 'success',
        message: `Scanned folder (${result.fileCount} source files kept, ${result.skippedCount} heavy/cache files skipped). Detected ${result.detection.stackLabel}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Could not read the selected folder.',
      });
    } finally {
      setInspectingLocal(false);
    }
  };

  const handleDownloadBundle = async () => {
    const finalName = appName.trim() || detection?.suggestedAppName || 'ForgeApp';
    const finalPkg = sanitizePackageId(packageId || finalName);
    setDownloadingBundle(true);
    setFeedback(null);
    try {
      const yaml = generateUniversalWorkflowYaml({
        ...DEFAULT_WORKFLOW_OPTIONS,
        stackId: selectedStack,
        outputFormat,
        buildMode,
        targetSdk: config.targetSdk || 35,
        publishToRelease: publishRelease,
        defaultAppName: finalName,
        defaultPackageId: finalPkg,
      });

      await downloadBuildBundle(
        sourceType === 'upload' ? archive?.zipBlob || null : null,
        yaml,
        finalName,
        effectiveStack.label,
        finalPkg,
      );

      await onBuildCreated({
        appName: finalName,
        packageId: finalPkg,
        versionName: versionName.trim() || '1.0.0',
        versionCode: Math.max(1, Number(versionCode) || 1),
        sourceType,
        sourceRef:
          sourceType === 'link'
            ? repoUrl.trim() || 'workflow-bundle'
            : archive?.sourceLabel || 'local-bundle',
        branch: branch.trim() || 'main',
        stackId: effectiveStack.id,
        stackLabel: effectiveStack.label,
        language: effectiveStack.language,
        outputFormat,
        buildMode,
        status: 'draft',
        builderRepo: builderRepo.trim() || undefined,
        playStoreReady: (outputFormat === 'aab' || outputFormat === 'both') && buildMode === 'release',
        notes: notes.trim() || 'Ready-to-build GitHub Actions bundle downloaded.',
      });

      setFeedback({
        type: 'success',
        message: 'Bundle downloaded with universal workflow and saved to your APK Library.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to package build bundle.',
      });
    } finally {
      setDownloadingBundle(false);
    }
  };

  const handleStartGitHubBuild = async () => {
    setFeedback(null);
    if (!githubToken.trim()) {
      setFeedback({
        type: 'error',
        message: 'Connect your GitHub token in GitHub Setup to trigger live cloud builds, or use Download Build Bundle.',
      });
      return;
    }

    const targetBuilder = builderRepo.trim() || config.defaultBuilderRepo.trim();
    if (!targetBuilder || !parseGitHubRepoUrl(targetBuilder)) {
      setFeedback({
        type: 'error',
        message: 'Set a valid Builder Repository (owner/repo) in GitHub Setup or in the field below.',
      });
      return;
    }

    const finalName = appName.trim() || detection?.suggestedAppName || 'ForgeApp';
    const finalPkg = sanitizePackageId(packageId || finalName);

    if (sourceType === 'link' && !parseGitHubRepoUrl(repoUrl.trim())) {
      setFeedback({ type: 'error', message: 'Paste a valid GitHub repository link first.' });
      return;
    }
    if (sourceType === 'upload' && !archive) {
      setFeedback({ type: 'error', message: 'Select a ZIP archive or project folder from your storage first.' });
      return;
    }

    setSubmitting(true);
    try {
      let workflowRunId: string | undefined;
      let workflowRunUrl: string;
      let finalBranch = branch.trim() || 'main';
      let initialStatus: 'queued' | 'building' = 'queued';
      let resolvedBuilderRepo = targetBuilder;

      if (sourceType === 'link') {
        const res = await dispatchRepoBuild(
          {
            builderRepo: targetBuilder,
            builderBranch: config.defaultBranch || 'main',
            sourceRepoUrl: repoUrl.trim(),
            sourceBranch: finalBranch,
            stackId: selectedStack,
            outputFormat,
            buildMode,
            appName: finalName,
            packageId: finalPkg,
            versionName: versionName.trim() || '1.0.0',
            versionCode: Math.max(1, Number(versionCode) || 1),
            publishRelease,
            autoDeployWorkflow: true,
          },
          githubToken,
        );
        workflowRunId = res.workflowRunId;
        workflowRunUrl = res.workflowRunUrl;
        initialStatus = res.status;
        resolvedBuilderRepo = res.builderRepo;
      } else {
        const res = await uploadZipAndBuild(
          archive!.zipBlob,
          archive!.sourceLabel.endsWith('.zip') ? archive!.sourceLabel : `${archive!.sourceLabel}.zip`,
          {
            builderRepo: targetBuilder,
            builderBranch: config.defaultBranch || 'main',
            appName: finalName,
            packageId: finalPkg,
            versionName: versionName.trim() || '1.0.0',
            versionCode: Math.max(1, Number(versionCode) || 1),
            stackId: selectedStack,
            outputFormat,
            buildMode,
            publishRelease,
          },
          githubToken,
        );
        workflowRunId = res.workflowRunId;
        workflowRunUrl = res.workflowRunUrl;
        finalBranch = res.branch;
        initialStatus = res.status;
        resolvedBuilderRepo = res.builderRepo;
      }

      await onBuildCreated({
        appName: finalName,
        packageId: finalPkg,
        versionName: versionName.trim() || '1.0.0',
        versionCode: Math.max(1, Number(versionCode) || 1),
        sourceType,
        sourceRef: sourceType === 'link' ? repoUrl.trim() : archive!.sourceLabel,
        branch: finalBranch,
        stackId: effectiveStack.id,
        stackLabel: effectiveStack.label,
        language: effectiveStack.language,
        outputFormat,
        buildMode,
        status: initialStatus,
        builderRepo: resolvedBuilderRepo,
        workflowRunId,
        workflowRunUrl,
        playStoreReady: (outputFormat === 'aab' || outputFormat === 'both') && buildMode === 'release',
        notes: notes.trim() || undefined,
      });

      setFeedback({
        type: 'success',
        message: 'GitHub Actions build triggered and logged in your APK Library.',
      });
      onNavigate('library');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to start GitHub Actions build.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Intro heading + quick stats row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Build Android APK or Play Store AAB
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Paste any GitHub link or pick source files from your phone or PC. HASEEB detects the coding language automatically and runs a fast universal GitHub Actions workflow.
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
          <span>14 frameworks supported</span>
          <span className="mx-2 text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span>Target API {config.targetSdk || 35}</span>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-lg border text-sm flex items-start gap-2.5 ${
            feedback.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
              : feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Main left column */}
        <div className="xl:col-span-8 space-y-6">
          {/* Step 1: Source Input Card */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  1. Choose Source Code
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Select a repository link or upload directly from device storage.
                </p>
              </div>

              {/* Segmented interactive source control */}
              <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setSourceType('link')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    sourceType === 'link'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Paste Repo Link
                </button>
                <button
                  type="button"
                  onClick={() => setSourceType('upload')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    sourceType === 'upload'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload ZIP / Folder
                </button>
              </div>
            </div>

            {sourceType === 'link' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-9">
                    <label
                      htmlFor="repo-url-input"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      GitHub Repository URL or owner/repo
                    </label>
                    <input
                      id="repo-url-input"
                      type="text"
                      value={repoUrl}
                      onChange={(e) => setRepoUrl(e.target.value)}
                      placeholder="https://github.com/username/my-app"
                      className="w-full h-11 px-3.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="repo-branch-input"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Branch
                    </label>
                    <input
                      id="repo-branch-input"
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="main"
                      className="w-full h-11 px-3.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleAutoDetectLink}
                    disabled={detecting}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {detecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />}
                    {detecting ? 'Scanning repository...' : 'Auto Detect Code'}
                  </button>

                  {githubRepos.length > 0 && (
                    <select
                      aria-label="Pick from your GitHub repositories"
                      defaultValue=""
                      onChange={(e) => {
                        const found = githubRepos.find((r) => r.fullName === e.target.value);
                        if (found) {
                          setRepoUrl(found.htmlUrl);
                          setBranch(found.defaultBranch);
                        }
                      }}
                      className="h-10 px-3 text-xs font-medium bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg max-w-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      <option value="">Or pick from your GitHub repos...</option>
                      {githubRepos.map((r) => (
                        <option key={r.id} value={r.fullName}>
                          {r.fullName} {r.private ? '(private)' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleZipFile(file);
                  }}
                  className={`border-2 border-dashed rounded-xl p-6 sm:p-8 text-center transition-colors ${
                    dragActive
                      ? 'border-teal-600 bg-teal-50/60 dark:bg-teal-950/30'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/50'
                  }`}
                >
                  <input
                    ref={zipInputRef}
                    type="file"
                    accept=".zip,application/zip"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleZipFile(file);
                    }}
                  />
                  <input
                    ref={folderInputRef}
                    type="file"
                    multiple
                    webkitdirectory=""
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) void handleFolderFiles(e.target.files);
                    }}
                  />

                  <div className="w-11 h-11 mx-auto mb-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-teal-700 dark:text-teal-400">
                    {inspectingLocal ? <Loader2 className="w-5 h-5 animate-spin" /> : <Archive className="w-5 h-5" />}
                  </div>

                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {archive ? archive.sourceLabel : 'Drop a project ZIP or choose source files'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                    {archive
                      ? `${archive.fileCount} source files · ${formatBytes(archive.totalBytes)} clean archive (${archive.skippedCount} cache/build files skipped)`
                      : 'Works on both Mobile (.zip) and PC (folder or .zip). Heavy folders like node_modules, .gradle, and .git are skipped automatically for fast uploads.'}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => zipInputRef.current?.click()}
                      disabled={inspectingLocal}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Upload className="w-4 h-4" />
                      Select ZIP Archive
                    </button>
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      disabled={inspectingLocal}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <FolderOpen className="w-4 h-4" />
                      Select Project Folder
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Detection Summary */}
            {detection && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Detected: {detection.stackLabel}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{detection.language}</span>
                    <span className="mx-1.5 text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span>{detection.confidence} confidence</span>
                    <span className="mx-1.5 text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span>{detection.totalFilesScanned} files scanned</span>
                  </div>
                </div>
                {detection.evidence.length > 0 && (
                  <p className="text-xs font-mono text-slate-600 dark:text-slate-400 break-words">
                    Matched files: {detection.evidence.join(' · ')}
                  </p>
                )}
                {detection.warning && (
                  <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg px-3 py-2">
                    {detection.warning}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Step 2: Language / Stack Type Selection (Auto + All 14 Stacks) */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  2. Project Type & Coding Language
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Keep Auto selected so GitHub Actions detects any language automatically, or pick a specific stack.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStack('auto')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 border ${
                  selectedStack === 'auto'
                    ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Auto Detect (All Languages)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {STACK_CATALOG.map((stack) => {
                const isSelected = selectedStack === stack.id;
                const isAutoMatched = selectedStack === 'auto' && detection?.stackId === stack.id;
                return (
                  <button
                    key={stack.id}
                    type="button"
                    onClick={() => setSelectedStack(stack.id)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      isSelected
                        ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 dark:border-teal-500'
                        : isAutoMatched
                          ? 'border-teal-400/70 bg-teal-50/30 dark:bg-teal-950/20 dark:border-teal-700'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {stack.shortLabel}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                        {isAutoMatched ? 'Detected' : stack.estimatedMinutes}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {stack.language} · {stack.category}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right column: Play Store Identity, Output Format & Action Panel */}
        <aside className="xl:col-span-4 space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                3. Output & Play Store Identity
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                AAB is required for Google Play Store uploads. APK installs directly on Android devices.
              </p>
            </div>

            {/* Output format segmented buttons */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Output Package Format
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    { id: 'apk', label: 'APK' },
                    { id: 'aab', label: 'AAB' },
                    { id: 'both', label: 'Both' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setOutputFormat(item.id)}
                    className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      outputFormat === item.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Build mode */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Build Mode
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setBuildMode('debug')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    buildMode === 'debug'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Debug (Fast Test)
                </button>
                <button
                  type="button"
                  onClick={() => setBuildMode('release')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    buildMode === 'release'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Release (Play Store)
                </button>
              </div>
            </div>

            <div className="space-y-3.5">
              <div>
                <label htmlFor="app-name-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  App Name
                </label>
                <input
                  id="app-name-input"
                  type="text"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="My Android App"
                  className="w-full h-10 px-3 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label htmlFor="package-id-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Package ID (applicationId)
                </label>
                <input
                  id="package-id-input"
                  type="text"
                  value={packageId}
                  onChange={(e) => setPackageId(e.target.value)}
                  placeholder="com.yourname.myapp"
                  className="w-full h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="version-name-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Version Name
                  </label>
                  <input
                    id="version-name-input"
                    type="text"
                    value={versionName}
                    onChange={(e) => setVersionName(e.target.value)}
                    placeholder="1.0.0"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label htmlFor="version-code-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Version Code
                  </label>
                  <input
                    id="version-code-input"
                    type="number"
                    min={1}
                    value={versionCode}
                    onChange={(e) => setVersionCode(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="builder-repo-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Builder Repository (for GitHub Actions)
                </label>
                <input
                  id="builder-repo-input"
                  type="text"
                  value={builderRepo}
                  onChange={(e) => setBuilderRepo(e.target.value)}
                  placeholder="username/haseeb-studio-builder"
                  className="w-full h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={publishRelease}
                  onChange={(e) => setPublishRelease(e.target.checked)}
                  className="mt-0.5 accent-teal-700"
                />
                <span>
                  Publish to GitHub Releases for permanent APK Library download links (no 90-day expiry).
                </span>
              </label>

              <div>
                <label htmlFor="build-notes-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes (optional)
                </label>
                <textarea
                  id="build-notes-input"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Release notes for this build..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none"
                />
              </div>
            </div>

            <div className="pt-2 space-y-2.5 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleStartGitHubBuild}
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                {submitting ? 'Starting GitHub Build...' : 'Build via GitHub Actions'}
              </button>

              <button
                type="button"
                onClick={handleDownloadBundle}
                disabled={downloadingBundle}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors disabled:opacity-60"
              >
                {downloadingBundle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Download Ready-to-Build Bundle ZIP
              </button>

              {!githubToken && (
                <button
                  type="button"
                  onClick={() => onNavigate('github')}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Connect GitHub token for one-click cloud builds
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </section>

          <div className="px-1 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div className="font-medium text-slate-700 dark:text-slate-300">
              Active pipeline: {effectiveStack.label}
            </div>
            <p className="font-mono text-[11px] break-words">{effectiveStack.buildCommand}</p>
            <p>{effectiveStack.notes}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
