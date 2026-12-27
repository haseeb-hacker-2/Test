import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderArchive,
  GitBranch,
  KeyRound,
  Loader2,
  Plus,
  Shield,
  X,
} from 'lucide-react';
import {
  createBuilderRepo,
  deployUniversalWorkflow,
  fetchGitHubRepos,
  getTransportLabel,
  verifyGitHubToken,
} from '../lib/githubClient';
import { parseGitHubRepoUrl } from '../shared/stackCatalog';
import { DEFAULT_WORKFLOW_OPTIONS, generateUniversalWorkflowYaml } from '../shared/workflowGenerator';
import type {
  BuilderConfigRecord,
  BuildMode,
  GitHubRepoSummary,
  GitHubUserSummary,
  OutputFormat,
} from '../types/apk';

interface SetupGateViewProps {
  githubToken: string;
  githubUser: GitHubUserSummary | null;
  githubRepos: GitHubRepoSummary[];
  config: BuilderConfigRecord;
  onConnect: (token: string, user: GitHubUserSummary, repos: GitHubRepoSummary[]) => void;
  onSaveConfig: (cfg: BuilderConfigRecord) => Promise<void>;
  onComplete: () => void;
  onClose: () => void;
}

type SetupMode = 'github' | 'offline';

export function SetupGateView({
  githubToken,
  githubUser,
  githubRepos,
  config,
  onConnect,
  onSaveConfig,
  onComplete,
  onClose,
}: SetupGateViewProps) {
  const [setupMode, setSetupMode] = useState<SetupMode>('github');
  const [tokenInput, setTokenInput] = useState(githubToken);
  const [showToken, setShowToken] = useState(false);
  const [builderRepo, setBuilderRepo] = useState(config.defaultBuilderRepo);
  const [branch, setBranch] = useState(config.defaultBranch || 'main');
  const [outputFormat, setOutputFormat] = useState<OutputFormat>(config.defaultOutputFormat || 'both');
  const [buildMode, setBuildMode] = useState<BuildMode>(config.defaultBuildMode || 'release');
  const [publishToReleases, setPublishToReleases] = useState<boolean>(config.publishToReleases);
  const [newRepoName, setNewRepoName] = useState('haseeb-studio-builder');

  const [verifying, setVerifying] = useState(false);
  const [creatingRepo, setCreatingRepo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorDetail, setErrorDetail] = useState<{ title: string; message: string; hint?: string } | null>(null);
  const [successMsg, setSuccessMsg] = useState<string>('');

  const showError = (title: string, err: unknown, hint?: string) => {
    const message = err instanceof Error ? err.message : String(err || 'Unknown error occurred.');
    setSuccessMsg('');
    setErrorDetail({ title, message, hint });
  };

  const handleVerifyToken = async (): Promise<GitHubUserSummary | null> => {
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      showError(
        'Token missing',
        'Please paste your GitHub Personal Access Token (starts with ghp_ or github_pat_).',
        'If you do not want to use a token right now, switch to "Offline ZIP Mode" above or tap × to close.',
      );
      return null;
    }

    setVerifying(true);
    setErrorDetail(null);
    setSuccessMsg('');
    try {
      const user = await verifyGitHubToken(trimmed);
      const repos = await fetchGitHubRepos(trimmed);
      onConnect(trimmed, user, repos);
      if (!builderRepo && repos.length > 0) {
        const suggested = repos.find((r) => r.name.toLowerCase().includes('builder')) || repos[0];
        setBuilderRepo(suggested.fullName);
        setBranch(suggested.defaultBranch || 'main');
      }
      setSuccessMsg(`Connected to @${user.login} (${repos.length} repositories ready).`);
      return user;
    } catch (err) {
      showError(
        'GitHub connection failed',
        err,
        'Use a Classic token with both "repo" and "workflow" checkboxes enabled. Transport: ' + getTransportLabel(),
      );
      return null;
    } finally {
      setVerifying(false);
    }
  };

  const handleQuickCreateRepo = async () => {
    setErrorDetail(null);
    setSuccessMsg('');
    let activeToken = githubToken;
    let activeUser = githubUser;

    if (!activeToken) {
      const verified = await handleVerifyToken();
      if (!verified) return;
      activeToken = tokenInput.trim();
      activeUser = verified;
    }

    setCreatingRepo(true);
    try {
      const created = await createBuilderRepo(newRepoName.trim() || 'haseeb-studio-builder', true, activeToken);
      const yaml = generateUniversalWorkflowYaml({
        ...DEFAULT_WORKFLOW_OPTIONS,
        outputFormat,
        buildMode,
        publishToRelease: publishToReleases,
      });
      await deployUniversalWorkflow(created.fullName, created.defaultBranch || 'main', yaml, activeToken);
      setBuilderRepo(created.fullName);
      setBranch(created.defaultBranch || 'main');

      const refreshedRepos = await fetchGitHubRepos(activeToken);
      if (activeUser) onConnect(activeToken, activeUser, refreshedRepos);
      setSuccessMsg(`Created ${created.fullName} and installed the universal APK/AAB workflow.`);
    } catch (err) {
      showError(
        'Could not create builder repo',
        err,
        'Try entering a different repo name (e.g. haseeb-apk-runner) or pick an existing repo from your list.',
      );
    } finally {
      setCreatingRepo(false);
    }
  };

  const handleFinishSetup = async () => {
    setErrorDetail(null);
    setSuccessMsg('');
    setSaving(true);

    try {
      // If user is in GitHub mode and pasted a token without pressing Verify first, verify it automatically!
      if (setupMode === 'github' && tokenInput.trim() && !githubUser) {
        const verified = await handleVerifyToken();
        if (!verified) {
          setSaving(false);
          return;
        }
      }

      const trimmedRepo = builderRepo.trim();
      if (setupMode === 'github' && trimmedRepo && !parseGitHubRepoUrl(trimmedRepo)) {
        showError(
          'Invalid Builder Repository',
          `"${trimmedRepo}" is not a valid GitHub repository format.`,
          'Use owner/repo format, for example: haseeb-hacker-2/Test',
        );
        setSaving(false);
        return;
      }

      await onSaveConfig({
        ...config,
        defaultBuilderRepo: setupMode === 'github' ? trimmedRepo : '',
        defaultBranch: branch.trim() || 'main',
        defaultOutputFormat: outputFormat,
        defaultBuildMode: buildMode,
        publishToReleases,
      });

      onComplete();
    } catch (err) {
      showError('Could not save setup', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-transparent text-zinc-900 dark:text-zinc-100 flex flex-col">
      {/* Clean top bar with prominent Close (X) button */}
      <header className="h-14 sm:h-16 px-4 sm:px-8 flex items-center justify-between border-b border-zinc-200/80 dark:border-cyan-500/20 surface-header shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-black border border-cyan-400/50">
            <img
              src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
              alt="HASEEB logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-base font-bold tracking-wider text-zinc-900 dark:text-white whitespace-nowrap">
            HASEEB
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close setup and continue"
          title="Close setup"
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-zinc-100/80 dark:bg-zinc-900/80 text-zinc-900 dark:text-white hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Centered Studio Setup Card */}
      <main className="flex-1 flex items-center justify-center p-3 sm:p-8 w-full min-w-0">
        <div className="w-full max-w-2xl surface-glass border border-zinc-200/80 dark:border-cyan-500/25 rounded-2xl overflow-hidden shadow-lg min-w-0">
          {/* Emblem Hero Header */}
          <div className="px-5 sm:px-8 pt-7 pb-6 bg-zinc-950/75 text-white border-b border-cyan-500/20 relative overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(34,211,238,0.22),_rgba(99,102,241,0.12)_50%,_transparent_75%)] pointer-events-none" />
            <div className="relative z-10 flex items-center gap-4 sm:gap-5">
              <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border border-cyan-400/50 bg-black shrink-0 shadow-lg">
                <img
                  src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
                  alt="HASEEB Studio emblem"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
                  HASEEB Setup
                </h1>
                <p className="text-xs sm:text-sm text-zinc-300 mt-1">
                  Connect GitHub for direct cloud APK/AAB builds, or choose Offline ZIP Mode with zero token required.
                </p>
                <p className="text-[11px] font-mono text-cyan-300 mt-1.5">
                  com.haseeb.studio · Android API 35
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-8 space-y-6">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1 surface-input border border-zinc-300/80 dark:border-zinc-700/80 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setSetupMode('github');
                  setErrorDetail(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors min-w-0 ${
                  setupMode === 'github'
                    ? 'bg-cyan-400 border-cyan-400 text-zinc-950 shadow-xs'
                    : 'border-transparent text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Connect GitHub</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupMode('offline');
                  setErrorDetail(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors min-w-0 ${
                  setupMode === 'offline'
                    ? 'bg-cyan-400 border-cyan-400 text-zinc-950 shadow-xs'
                    : 'border-transparent text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70'
                }`}
              >
                <FolderArchive className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Offline ZIP</span>
              </button>
            </div>

            {/* Crystal-Clear Visible Error Panel */}
            {errorDetail && (
              <div
                role="alert"
                className="w-full min-w-0 overflow-hidden p-4 rounded-xl border border-red-300 dark:border-red-900/80 bg-red-50/90 dark:bg-red-950/70 space-y-1.5"
              >
                <div className="flex items-start gap-2.5 text-red-800 dark:text-red-200 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-semibold">{errorDetail.title}</div>
                    <p className="text-xs leading-relaxed break-words [overflow-wrap:anywhere]">{errorDetail.message}</p>
                    {errorDetail.hint && (
                      <p className="text-xs text-red-700/90 dark:text-red-200/85 pt-1 break-words [overflow-wrap:anywhere]">
                        Fix: {errorDetail.hint}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Success Banner */}
            {successMsg && (
              <div
                role="status"
                className="w-full min-w-0 overflow-hidden p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-900/80 bg-emerald-50/90 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5 text-xs"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{successMsg}</span>
              </div>
            )}

            {setupMode === 'github' ? (
              <div className="space-y-5">
                {/* 01 Token */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="setup-token"
                      className="text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                    >
                      01. GitHub Personal Access Token
                    </label>
                    <a
                      href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=HASEEB"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-cyan-700 dark:text-cyan-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      Get Token
                    </a>
                  </div>

                  {githubUser ? (
                    <div className="flex items-center justify-between gap-3 px-4 py-3 surface-input border border-zinc-200 dark:border-zinc-700 rounded-xl">
                      <div className="flex items-center gap-3 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span className="text-sm font-medium text-zinc-900 dark:text-white truncate">
                          @{githubUser.login}
                        </span>
                      </div>
                      <span className="text-xs font-mono text-zinc-500 dark:text-zinc-300 whitespace-nowrap">
                        {githubRepos.length} repos
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <div className="relative flex-1 min-w-0">
                        <input
                          id="setup-token"
                          type={showToken ? 'text' : 'password'}
                          value={tokenInput}
                          onChange={(e) => setTokenInput(e.target.value)}
                          placeholder="ghp_... or github_pat_..."
                          autoComplete="off"
                          className="w-full h-11 pl-3.5 pr-10 text-sm font-mono surface-input text-zinc-900 dark:text-white border border-zinc-300 dark:border-zinc-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowToken((v) => !v)}
                          aria-label={showToken ? 'Hide token' : 'Show token'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white"
                        >
                          {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleVerifyToken()}
                        disabled={verifying}
                        className="inline-flex items-center justify-center gap-2 px-5 h-11 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                      >
                        {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                        Test Token
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-300">
                    <Shield className="w-3.5 h-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
                    <span>Encrypted on this device only · Never synced to the cloud · No sign-in needed</span>
                  </div>
                </div>

                {/* 02 Builder Repo */}
                <div className="space-y-2.5">
                  <label
                    htmlFor="setup-builder-repo"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                  >
                    <GitBranch className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                    02. Builder Repository (owner/repo)
                  </label>

                  {githubRepos.length > 0 && (
                    <select
                      aria-label="Select an existing repository"
                      value={githubRepos.some((r) => r.fullName === builderRepo) ? builderRepo : ''}
                      onChange={(e) => {
                        const found = githubRepos.find((r) => r.fullName === e.target.value);
                        if (found) {
                          setBuilderRepo(found.fullName);
                          setBranch(found.defaultBranch || 'main');
                        }
                      }}
                      className="w-full h-10 px-3 text-xs font-mono surface-input text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-400"
                    >
                      <option value="">Pick from your repositories...</option>
                      {githubRepos.map((r) => (
                        <option key={r.id} value={r.fullName}>
                          {r.fullName} {r.private ? '(private)' : '(public)'}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      id="setup-builder-repo"
                      type="text"
                      value={builderRepo}
                      onChange={(e) => setBuilderRepo(e.target.value)}
                      placeholder="haseeb-hacker-2/Test"
                      className="sm:col-span-8 h-11 px-3.5 text-sm font-mono surface-input text-zinc-900 dark:text-white border border-zinc-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-400"
                    />
                    <input
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="main"
                      aria-label="Default branch"
                      className="sm:col-span-4 h-11 px-3.5 text-sm font-mono surface-input text-zinc-900 dark:text-white border border-zinc-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-400"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <input
                      type="text"
                      value={newRepoName}
                      onChange={(e) => setNewRepoName(e.target.value)}
                      placeholder="haseeb-studio-builder"
                      aria-label="New builder repository name"
                      className="flex-1 min-w-[160px] max-w-full sm:flex-none sm:w-48 h-9 px-3 text-xs font-mono surface-input text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => void handleQuickCreateRepo()}
                      disabled={creatingRepo}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-300 border border-cyan-400/45 hover:bg-accent-soft rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      {creatingRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                      Auto-Create & Install Workflow
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 sm:p-5 rounded-xl surface-input border border-zinc-200 dark:border-zinc-800 space-y-2.5 text-sm">
                <h3 className="font-semibold text-zinc-900 dark:text-white">
                  Build without a GitHub Token
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  You can use HASEEB right away without entering any token. Inspect any project link or ZIP/folder, auto-detect all 14 coding languages, customize the universal workflow YAML, and download a Ready-to-Build Bundle ZIP to upload on GitHub manually.
                </p>
                <p className="text-xs text-cyan-700 dark:text-cyan-400">
                  You can connect your GitHub token anytime later from GitHub Setup.
                </p>
              </div>
            )}

            {/* 03 Default Output Preferences */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Default Output Package
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 surface-input border border-zinc-200 dark:border-zinc-800 rounded-lg">
                  {(
                    [
                      { id: 'apk', label: 'APK' },
                      { id: 'aab', label: 'AAB' },
                      { id: 'both', label: 'Both' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOutputFormat(opt.id)}
                      className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        outputFormat === opt.id
                          ? 'bg-cyan-400 text-zinc-950 shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200 mb-1.5">
                  Build Configuration
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 surface-input border border-zinc-200 dark:border-zinc-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setBuildMode('debug')}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      buildMode === 'debug'
                        ? 'bg-cyan-400 text-zinc-950 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    Debug
                  </button>
                  <button
                    type="button"
                    onClick={() => setBuildMode('release')}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      buildMode === 'release'
                        ? 'bg-cyan-400 text-zinc-950 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    Release
                  </button>
                </div>
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={publishToReleases}
                onChange={(e) => setPublishToReleases(e.target.checked)}
                className="mt-0.5 accent-cyan-400 shrink-0"
              />
              <span>Publish APKs & AABs to GitHub Releases for permanent download links.</span>
            </label>

            {/* Primary Actions */}
            <div className="pt-5 border-t border-zinc-200/80 dark:border-zinc-800/80 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 surface-input border border-zinc-300 dark:border-zinc-600 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl transition-colors whitespace-nowrap"
              >
                Skip setup for now
              </button>
              <button
                type="button"
                onClick={() => void handleFinishSetup()}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-bold text-zinc-950 bg-cyan-400 hover:bg-cyan-300 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60 shadow-sm"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {setupMode === 'offline' ? 'Continue in Offline Mode' : 'Save Setup & Continue'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
