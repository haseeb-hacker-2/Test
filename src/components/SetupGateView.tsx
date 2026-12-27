import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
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
  verifyGitHubToken,
} from '../lib/githubClient';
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
  const [tokenInput, setTokenInput] = useState(githubToken);
  const [builderRepo, setBuilderRepo] = useState(config.defaultBuilderRepo);
  const [branch, setBranch] = useState(config.defaultBranch || 'main');
  const [outputFormat, setOutputFormat] = useState<OutputFormat>(config.defaultOutputFormat || 'both');
  const [buildMode, setBuildMode] = useState<BuildMode>(config.defaultBuildMode || 'release');
  const [publishToReleases, setPublishToReleases] = useState<boolean>(config.publishToReleases);
  const [newRepoName, setNewRepoName] = useState('haseeb-studio-builder');

  const [verifying, setVerifying] = useState(false);
  const [creatingRepo, setCreatingRepo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleVerifyToken = async () => {
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      setFeedback({ type: 'err', text: 'Enter your GitHub Personal Access Token to verify.' });
      return;
    }
    setVerifying(true);
    setFeedback(null);
    try {
      const user = await verifyGitHubToken(trimmed);
      const repos = await fetchGitHubRepos(trimmed);
      onConnect(trimmed, user, repos);
      setFeedback({
        type: 'ok',
        text: `Connected to @${user.login} (${repos.length} repositories loaded).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to verify token.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleQuickCreateRepo = async () => {
    if (!githubToken) {
      setFeedback({ type: 'err', text: 'Verify your GitHub token first before creating a builder repository.' });
      return;
    }
    setCreatingRepo(true);
    setFeedback(null);
    try {
      const created = await createBuilderRepo(newRepoName.trim() || 'haseeb-studio-builder', true, githubToken);
      const yaml = generateUniversalWorkflowYaml({
        ...DEFAULT_WORKFLOW_OPTIONS,
        outputFormat,
        buildMode,
        publishToRelease: publishToReleases,
      });
      await deployUniversalWorkflow(created.fullName, created.defaultBranch || 'main', yaml, githubToken);
      setBuilderRepo(created.fullName);
      setBranch(created.defaultBranch || 'main');

      const refreshedRepos = await fetchGitHubRepos(githubToken);
      if (githubUser) onConnect(githubToken, githubUser, refreshedRepos);

      setFeedback({
        type: 'ok',
        text: `Created ${created.fullName} and installed the universal APK/AAB workflow.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not create builder repository.',
      });
    } finally {
      setCreatingRepo(false);
    }
  };

  const handleFinishSetup = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveConfig({
        ...config,
        defaultBuilderRepo: builderRepo.trim(),
        defaultBranch: branch.trim() || 'main',
        defaultOutputFormat: outputFormat,
        defaultBuildMode: buildMode,
        publishToReleases,
      });
      onComplete();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save setup preferences.',
      });
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top bar with prominent Close (X) option */}
      <header className="h-16 px-5 sm:px-8 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0 bg-black border border-slate-200 dark:border-slate-700">
            <img
              src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
              alt="HASEEB logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            HASEEB
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close setup and continue"
          title="Close setup"
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Centered Split Setup Layout */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-xs">
          {/* Left architectural column */}
          <div className="lg:col-span-5 bg-slate-900 text-white relative flex flex-col justify-between p-7 sm:p-8 overflow-hidden">
            <img
              src="/src/assets/images/builder_studio_banner_1798337373878.jpg"
              alt="Modular build studio surface"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-20 mix-blend-luminosity pointer-events-none"
            />
            <div className="relative z-10 space-y-5">
              <div className="w-16 h-16 rounded-xl overflow-hidden border border-amber-500/30 bg-black">
                <img
                  src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
                  alt="HASEEB Studio logo mark"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-teal-300 tracking-wide">
                  Initial Workspace Setup
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-balance">
                  Configure once, build any Android app.
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed pt-1">
                  Connect your GitHub Actions runner to compile APKs and Play Store AAB bundles from any repository link or local ZIP/folder.
                </p>
              </div>
            </div>

            <div className="relative z-10 pt-8 mt-8 border-t border-white/10 space-y-3 text-xs text-slate-300">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                <span>Auto-detects 14 coding languages & frameworks automatically.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                <span>Supports both direct APK downloads and signed Play Store AAB bundles.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Shield className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                <span>GitHub token stays strictly in memory for this session only.</span>
              </div>
            </div>
          </div>

          {/* Right Setup Form column */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Workspace Setup
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Complete these steps to enable one-click cloud builds, or close with the cross button to explore first.
                </p>
              </div>

              {feedback && (
                <div
                  role="status"
                  className={`p-3 rounded-lg border text-xs ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {/* Step 1: GitHub Token */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="setup-token"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    1. GitHub Personal Access Token
                  </label>
                  <a
                    href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=HASEEB"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                  >
                    Create token
                  </a>
                </div>

                {githubUser ? (
                  <div className="flex items-center gap-3 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      Verified as @{githubUser.login}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto whitespace-nowrap">
                      {githubRepos.length} repos
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="setup-token"
                      type="password"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="ghp_... or github_pat_..."
                      autoComplete="off"
                      className="flex-1 h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyToken}
                      disabled={verifying}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      Verify Token
                    </button>
                  </div>
                )}
              </div>

              {/* Step 2: Builder Repository */}
              <div className="space-y-2.5">
                <label
                  htmlFor="setup-builder-repo"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  <GitBranch className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  2. Builder Repository (owner/repo)
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    id="setup-builder-repo"
                    type="text"
                    value={builderRepo}
                    onChange={(e) => setBuilderRepo(e.target.value)}
                    placeholder="username/haseeb-studio-builder"
                    className="sm:col-span-8 h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="main"
                    aria-label="Default branch"
                    className="sm:col-span-4 h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newRepoName}
                    onChange={(e) => setNewRepoName(e.target.value)}
                    placeholder="haseeb-studio-builder"
                    aria-label="New builder repository name"
                    className="w-44 h-9 px-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleQuickCreateRepo}
                    disabled={creatingRepo || !githubToken}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    {creatingRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    Auto-Create & Install Workflow
                  </button>
                </div>
              </div>

              {/* Step 3: Default Output Preferences */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    3. Default Output
                  </span>
                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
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
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    Default Mode
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setBuildMode('debug')}
                      className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        buildMode === 'debug'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Debug
                    </button>
                    <button
                      type="button"
                      onClick={() => setBuildMode('release')}
                      className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                        buildMode === 'release'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Release
                    </button>
                  </div>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishToReleases}
                  onChange={(e) => setPublishToReleases(e.target.checked)}
                  className="mt-0.5 accent-teal-700"
                />
                <span>
                  Publish built packages to GitHub Releases so APK Library links stay permanent.
                </span>
              </label>
            </div>

            {/* Footer actions */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={handleFinishSetup}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Save Setup & Continue
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
