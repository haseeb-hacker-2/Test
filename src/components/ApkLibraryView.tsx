import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatBytes, isSafeHttpsLink } from '../lib/githubClient';
import type { ApkBuildRecord, BuildStatus, NavView } from '../types/apk';

interface ApkLibraryViewProps {
  builds: ApkBuildRecord[];
  loading: boolean;
  isSynced: boolean;
  onSelectBuild: (build: ApkBuildRecord) => void;
  onDeleteBuild: (id: string) => Promise<void>;
  onRefreshActive: () => Promise<void>;
  refreshingAll: boolean;
  onGoToNewBuild: () => void;
  onNavigate: (view: NavView) => void;
}

const STATUS_TABS: Array<{ id: 'all' | BuildStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'success', label: 'Ready' },
  { id: 'building', label: 'Building' },
  { id: 'queued', label: 'Queued' },
  { id: 'draft', label: 'Bundles' },
  { id: 'failed', label: 'Failed' },
];

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ApkLibraryView({
  builds,
  loading,
  isSynced,
  onSelectBuild,
  onDeleteBuild,
  onRefreshActive,
  refreshingAll,
  onGoToNewBuild,
}: ApkLibraryViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | BuildStatus>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | 'apk' | 'aab'>('all');
  const [searchText, setSearchText] = useState('');

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return builds.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (formatFilter === 'apk' && b.outputFormat === 'aab') return false;
      if (formatFilter === 'aab' && b.outputFormat === 'apk') return false;
      if (!q) return true;
      return (
        b.appName.toLowerCase().includes(q) ||
        b.packageId.toLowerCase().includes(q) ||
        b.stackLabel.toLowerCase().includes(q) ||
        b.language.toLowerCase().includes(q) ||
        b.sourceRef.toLowerCase().includes(q)
      );
    });
  }, [builds, statusFilter, formatFilter, searchText]);

  const counts = useMemo(() => {
    const ready = builds.filter((b) => b.status === 'success').length;
    const active = builds.filter((b) => b.status === 'building' || b.status === 'queued').length;
    const playStore = builds.filter((b) => b.playStoreReady).length;
    return { total: builds.length, ready, active, playStore };
  }, [builds]);

  const renderStatus = (status: BuildStatus) => {
    switch (status) {
      case 'success':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Ready
          </span>
        );
      case 'building':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
            <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
            Building
          </span>
        );
      case 'queued':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            Queued
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            Failed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            Bundle
          </span>
        );
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            APK Library
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isSynced
              ? 'Synced to your cloud library across all devices.'
              : 'Saved locally in this browser. Sign in to sync builds permanently to the cloud.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {counts.active > 0 && (
            <button
              type="button"
              onClick={onRefreshActive}
              disabled={refreshingAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
              Sync Active Runs
            </button>
          )}
        </div>
      </div>

      {/* Flat horizontal summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        {[
          { label: 'Total Builds', value: counts.total },
          { label: 'Ready to Download', value: counts.ready },
          { label: 'In Progress', value: counts.active },
          { label: 'Play Store AAB', value: counts.playStore },
        ].map((stat) => (
          <div key={stat.label} className="px-5 py-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search app, package, language..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <select
            aria-label="Filter by output format"
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as 'all' | 'apk' | 'aab')}
            className="h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="all">All formats</option>
            <option value="apk">APK</option>
            <option value="aab">AAB (Play Store)</option>
          </select>
        </div>
      </div>

      {/* Table or Empty / Loading state */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="px-5 py-4 flex items-center justify-between animate-pulse">
              <div className="space-y-2 w-1/2">
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
                <div className="h-3 bg-slate-100 dark:bg-slate-800/60 rounded w-1/2" />
              </div>
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-20" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="h-40 w-full overflow-hidden bg-slate-100 dark:bg-slate-800 relative">
            <img
              src="/src/assets/images/builder_studio_banner_1798337373878.jpg"
              alt="HASEEB build library backdrop"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-90 dark:opacity-55"
            />
          </div>
          <div className="p-8 text-center">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {builds.length === 0 ? 'Your APK Library is empty' : 'No matching builds found'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-md mx-auto">
              {builds.length === 0
                ? 'Paste a GitHub repo link or upload a ZIP/folder from your device to create your first APK or Play Store AAB build.'
                : 'Try adjusting your search query or clearing the status and format filters.'}
            </p>
            {builds.length === 0 && (
              <button
                type="button"
                onClick={onGoToNewBuild}
                className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors"
              >
                Create First Build
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                  <th className="py-3 px-5">Application</th>
                  <th className="py-3 px-4">Stack / Language</th>
                  <th className="py-3 px-4">Format</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4 text-right">Created</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => onSelectBuild(item)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-5 max-w-[240px]">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.appName}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.packageId} · v{item.versionName} ({item.versionCode})
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                        {item.stackLabel}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.language} · {item.sourceType === 'link' ? 'Link' : 'Storage'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs font-mono text-slate-800 dark:text-slate-200 uppercase">
                        {item.outputFormat === 'both' ? 'APK + AAB' : item.outputFormat}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.playStoreReady ? 'Play Store' : item.buildMode}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">{renderStatus(item.status)}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatBytes(item.artifactSizeBytes)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDate(item.createdAtMs)}
                    </td>
                    <td
                      className="py-3.5 px-5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        {isSafeHttpsLink(item.downloadUrl) && (
                          <a
                            href={item.downloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Download APK/AAB"
                            className="p-1.5 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 rounded-md transition-colors"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        )}
                        {isSafeHttpsLink(item.workflowRunUrl) && (
                          <a
                            href={item.workflowRunUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open GitHub Actions run"
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteBuild(item.id)}
                          title="Delete build"
                          className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
