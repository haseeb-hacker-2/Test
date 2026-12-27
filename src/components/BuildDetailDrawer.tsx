import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { fetchJobLogs, fetchRunDetails, findRunForBranch, formatBytes, isSafeHttpsLink, pickMatchingReleaseForRun } from '../lib/githubClient';
import type { ApkBuildRecord, GitHubRunDetails } from '../types/apk';

interface BuildDetailDrawerProps {
  build: ApkBuildRecord | null;
  githubToken: string;
  onClose: () => void;
  onSyncUpdate: (
    buildId: string,
    patch: {
      status: ApkBuildRecord['status'];
      workflowRunId?: string;
      downloadUrl?: string;
      releaseUrl?: string;
      workflowRunUrl?: string;
      artifactSizeBytes?: number;
      notes?: string;
    },
  ) => Promise<void>;
  onDelete: (buildId: string) => Promise<void>;
  onRebuild: (build: ApkBuildRecord) => void;
}

export function BuildDetailDrawer({
  build,
  githubToken,
  onClose,
  onSyncUpdate,
  onDelete,
  onRebuild,
}: BuildDetailDrawerProps) {
  const [syncing, setSyncing] = useState(false);
  const [runDetails, setRunDetails] = useState<GitHubRunDetails | null>(null);
  const [logs, setLogs] = useState<string>('');
  const [logsLoading, setLogsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    setRunDetails(null);
    setLogs('');
    setErrorMsg('');
  }, [build?.id]);

  if (!build) return null;

  const canSync = Boolean(build.builderRepo && build.builderRepo.includes('/') && build.status !== 'draft');

  const handleSync = async () => {
    if (!build.builderRepo) return;
    setSyncing(true);
    setErrorMsg('');
    try {
      let resolvedRunId = build.workflowRunId;
      if (!resolvedRunId) {
        const found = await findRunForBranch(build.builderRepo, build.branch, githubToken);
        resolvedRunId = found.runId;
        if (!resolvedRunId) {
          setErrorMsg(
            `No GitHub Actions run found yet for branch "${build.branch}" in ${build.builderRepo}. Wait a few seconds and tap Sync GitHub Run again.`,
          );
          return;
        }
      }

      const details = await fetchRunDetails(build.builderRepo, resolvedRunId, githubToken);
      setRunDetails(details);

      // Match strictly to THIS run's permanent release asset first, otherwise THIS run's scoped artifact
      let downloadUrl: string | undefined;
      let releaseUrl: string | undefined;
      let artifactSizeBytes: number | undefined;

      const matchingRelease = pickMatchingReleaseForRun(details);
      if (matchingRelease) {
        const primaryAsset =
          matchingRelease.assets.find((a) => a.name.endsWith('.aab') && build.outputFormat === 'aab') ||
          matchingRelease.assets.find((a) => a.name.endsWith('.apk')) ||
          matchingRelease.assets[0];
        if (primaryAsset) {
          downloadUrl = primaryAsset.browserDownloadUrl;
          artifactSizeBytes = primaryAsset.size;
        }
        releaseUrl = matchingRelease.htmlUrl;
      } else if (details.artifacts.length > 0) {
        const art = details.artifacts.find((a) => !a.expired) || details.artifacts[0];
        if (!art.expired) {
          downloadUrl = art.archiveDownloadUrl;
          artifactSizeBytes = art.sizeInBytes;
        }
      }

      await onSyncUpdate(build.id, {
        status: details.mappedStatus,
        workflowRunId: resolvedRunId,
        workflowRunUrl: details.htmlUrl,
        downloadUrl,
        releaseUrl,
        artifactSizeBytes,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sync build run status.');
    } finally {
      setSyncing(false);
    }
  };

  const handleLoadLogs = async (jobId: number) => {
    if (!build.builderRepo) return;
    setLogsLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchJobLogs(build.builderRepo, jobId, githubToken);
      setLogs(res.logs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not fetch logs.');
    } finally {
      setLogsLoading(false);
    }
  };

  const statusMeta = {
    draft: { label: 'Bundle Ready', icon: Clock, cls: 'text-zinc-600 dark:text-zinc-300' },
    queued: { label: 'Queued', icon: Clock, cls: 'text-indigo-700 dark:text-indigo-400' },
    building: { label: 'Building', icon: Loader2, cls: 'text-cyan-700 dark:text-cyan-400' },
    success: { label: 'Ready', icon: CheckCircle2, cls: 'text-emerald-700 dark:text-emerald-400' },
    failed: { label: 'Failed', icon: XCircle, cls: 'text-red-700 dark:text-red-400' },
  }[build.status];

  const StatusIcon = statusMeta.icon;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-zinc-950/60" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-xl bg-white dark:bg-zinc-900 border-l border-zinc-200 dark:border-cyan-500/25 h-full flex flex-col shadow-2xl min-w-0">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 truncate">{build.appName}</h2>
            <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{build.packageId}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close build details"
            className="p-2 -mr-2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto forge-scroll px-6 py-5 space-y-6">
          {/* Status line */}
          <div className="flex items-center justify-between gap-4 pb-5 border-b border-zinc-200 dark:border-zinc-800">
            <div className={`inline-flex items-center gap-2 text-sm font-medium ${statusMeta.cls}`}>
              <StatusIcon className={`w-4 h-4 ${build.status === 'building' ? 'animate-spin' : ''}`} />
              <span>{statusMeta.label}</span>
              <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                v{build.versionName} ({build.versionCode})
              </span>
            </div>

            {canSync && (
              <button
                type="button"
                onClick={handleSync}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Sync GitHub Run
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 text-xs text-red-700 dark:text-red-200 bg-red-50/90 dark:bg-red-950/70 border border-red-200 dark:border-red-900 rounded-lg break-words [overflow-wrap:anywhere]">
              {errorMsg}
            </div>
          )}

          {/* Metadata grid */}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Framework / Stack</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">{build.stackLabel}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Language</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">{build.language}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Output Format</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">
                {build.outputFormat === 'both' ? 'APK + AAB' : build.outputFormat.toUpperCase()} · {build.buildMode}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Artifact Size</dt>
              <dd className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
                {formatBytes(build.artifactSizeBytes)}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Source ({build.sourceType === 'link' ? 'GitHub Link' : 'Local Storage'})</dt>
              <dd className="font-mono text-xs text-zinc-800 dark:text-zinc-200 mt-0.5 break-all">
                {build.sourceRef} · branch {build.branch}
              </dd>
            </div>
            {build.builderRepo && (
              <div className="col-span-2">
                <dt className="text-xs text-zinc-500 dark:text-zinc-400">Builder Repository</dt>
                <dd className="font-mono text-xs text-zinc-800 dark:text-zinc-200 mt-0.5">{build.builderRepo}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Play Store Ready</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">
                {build.playStoreReady ? 'Yes (AAB + Release)' : 'Testing build (APK / Debug)'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">Storage Mode</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">
                {build.isLocalOnly ? 'Browser draft' : 'Synced to Cloud'}
              </dd>
            </div>
          </dl>

          {build.notes && (
            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">Notes</h3>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">{build.notes}</p>
            </div>
          )}

          {/* Downloads & Links */}
          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap gap-2.5">
            {isSafeHttpsLink(build.downloadUrl) && (
              <a
                href={build.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-zinc-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download Artifact
              </a>
            )}
            {isSafeHttpsLink(build.releaseUrl) && (
              <a
                href={build.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                GitHub Release
              </a>
            )}
            {isSafeHttpsLink(build.workflowRunUrl) && (
              <a
                href={build.workflowRunUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                View Actions Run
              </a>
            )}
          </div>

          {/* Workflow steps & logs */}
          {runDetails && runDetails.jobs.length > 0 && (
            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
              {runDetails.jobs.map((job) => (
                <div key={job.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">{job.name}</h3>
                    <button
                      type="button"
                      onClick={() => handleLoadLogs(job.id)}
                      disabled={logsLoading}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-cyan-700 dark:text-cyan-400 hover:bg-accent-soft rounded-md transition-colors"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      {logsLoading ? 'Loading...' : 'Load Logs'}
                    </button>
                  </div>
                  <ol className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                    {job.steps.map((step) => (
                      <li key={step.number} className="px-3 py-2 flex items-center justify-between text-xs">
                        <span className="text-zinc-700 dark:text-zinc-300 truncate pr-3">
                          {step.number}. {step.name}
                        </span>
                        <span className="font-mono text-zinc-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
                          {step.conclusion || step.status}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}

          {logs && (
            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800">
              <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Recent Build Log Output</h3>
              <pre className="p-3.5 bg-zinc-950 text-zinc-200 text-xs font-mono rounded-lg overflow-x-auto max-h-72 forge-scroll leading-relaxed">
                {logs}
              </pre>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onDelete(build.id)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove from Library
          </button>
          <button
            type="button"
            onClick={() => {
              onRebuild(build);
              onClose();
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white rounded-lg transition-colors whitespace-nowrap"
          >
            Rebuild in Studio
          </button>
        </div>
      </div>
    </div>
  );
}
