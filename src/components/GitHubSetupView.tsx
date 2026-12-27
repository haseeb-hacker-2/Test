import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  GitBranch,
  Loader2,
  Plus,
  Save,
  Shield,
  Unplug,
} from 'lucide-react';
import {
  createBuilderRepo,
  deployUniversalWorkflow,
  fetchGitHubRepos,
  getTransportLabel,
  verifyGitHubToken,
} from '../lib/githubClient';
import { DEFAULT_WORKFLOW_OPTIONS, generateUniversalWorkflowYaml } from '../shared/workflowGenerator';
import type { BuilderConfigRecord, GitHubRepoSummary, GitHubUserSummary } from '../types/apk';

interface GitHubSetupViewProps {
  githubToken: string;
  githubUser: GitHubUserSummary | null;
  githubRepos: GitHubRepoSummary[];
  config: BuilderConfigRecord;
  onConnect: (token: string, user: GitHubUserSummary, repos: GitHubRepoSummary[]) => void;
  onDisconnect: () => void;
  onSaveConfig: (cfg: BuilderConfigRecord) => Promise<void>;
}

export function GitHubSetupView({
  githubToken,
  githubUser,
  githubRepos,
  config,
  onConnect,
  onDisconnect,
  onSaveConfig,
}: GitHubSetupViewProps) {
  const [tokenInput, setTokenInput] = useState(githubToken);
  const [showToken, setShowToken] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [builderRepo, setBuilderRepo] = useState(config.defaultBuilderRepo);
  const [defaultBranch, setDefaultBranch] = useState(config.defaultBranch || 'main');
  const [newRepoName, setNewRepoName] = useState('haseeb-studio-builder');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [creatingRepo, setCreatingRepo] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; title?: string; text: string; hint?: string } | null>(null);

  const getErrorHint = (raw: string): string => {
    const lower = raw.toLowerCase();
    if (lower.includes('401') || lower.includes('authentication') || lower.includes('invalid')) {
      return 'Generate a fresh Classic token with "repo" and "workflow" checked, then paste it without spaces.';
    }
    if (lower.includes('403') || lower.includes('permission')) {
      return 'Your token is missing "repo" or "workflow" scope. Edit the token permissions on GitHub.';
    }
    if (lower.includes('404') || lower.includes('not found')) {
      return 'Double-check owner/repo spelling (for example: haseeb-hacker-2/Test) and ensure your token can access it.';
    }
    if (lower.includes('failed to fetch') || lower.includes('network')) {
      return 'Check your internet connection. If using the APK, direct GitHub API mode needs access to api.github.com.';
    }
    return 'Check the message above or switch to Offline ZIP Mode in the Setup Wizard if you prefer building without a token.';
  };

  const ensureConnectedToken = async (): Promise<{ token: string; user: GitHubUserSummary }> => {
    if (githubToken && githubUser) return { token: githubToken, user: githubUser };
    const trimmed = (githubToken || tokenInput).trim();
    if (!trimmed) {
      throw new Error('Paste a GitHub Personal Access Token first.');
    }
    const user = await verifyGitHubToken(trimmed);
    const repos = await fetchGitHubRepos(trimmed);
    onConnect(trimmed, user, repos);
    return { token: trimmed, user };
  };

  const handleVerify = async () => {
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      setMessage({ type: 'err', text: 'Paste a GitHub Personal Access Token first.' });
      return;
    }
    setConnecting(true);
    setMessage(null);
    try {
      const user = await verifyGitHubToken(trimmed);
      const repos = await fetchGitHubRepos(trimmed);
      onConnect(trimmed, user, repos);
      setMessage({
        type: 'ok',
        title: 'GitHub Connected',
        text: `Connected as @${user.login}. Loaded ${repos.length} repositories.`,
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Failed to verify GitHub token.';
      setMessage({
        type: 'err',
        title: 'Token Verification Failed',
        text,
        hint: getErrorHint(text),
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleCreateBuilderRepo = async () => {
    setCreatingRepo(true);
    setMessage(null);
    try {
      const { token: activeToken, user: activeUser } = await ensureConnectedToken();
      const created = await createBuilderRepo(newRepoName.trim() || 'haseeb-studio-builder', newRepoPrivate, activeToken);
      setBuilderRepo(created.fullName);
      setDefaultBranch(created.defaultBranch || 'main');

      const yaml = generateUniversalWorkflowYaml(DEFAULT_WORKFLOW_OPTIONS);
      await deployUniversalWorkflow(created.fullName, created.defaultBranch || 'main', yaml, activeToken);

      await onSaveConfig({
        ...config,
        defaultBuilderRepo: created.fullName,
        defaultBranch: created.defaultBranch || 'main',
      });
      const updatedRepos = await fetchGitHubRepos(activeToken);
      onConnect(activeToken, activeUser, updatedRepos);

      setMessage({
        type: 'ok',
        title: 'Builder Repository Ready',
        text: `Created ${created.fullName} and installed universal-android-build.yml.`,
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Could not create builder repository.';
      setMessage({
        type: 'err',
        title: 'Repository Creation Failed',
        text,
        hint: getErrorHint(text),
      });
    } finally {
      setCreatingRepo(false);
    }
  };

  const handleSavePrefs = async () => {
    setSavingCfg(true);
    setMessage(null);
    try {
      if (!githubToken && tokenInput.trim()) {
        await ensureConnectedToken();
      }
      await onSaveConfig({
        ...config,
        defaultBuilderRepo: builderRepo.trim(),
        defaultBranch: defaultBranch.trim() || 'main',
      });
      setMessage({
        type: 'ok',
        title: 'Saved',
        text: 'Builder repository preferences saved.',
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Could not save preferences.';
      setMessage({
        type: 'err',
        title: 'Could Not Save Setup',
        text,
        hint: getErrorHint(text),
      });
    } finally {
      setSavingCfg(false);
    }
  };

  const handleInstallWorkflow = async () => {
    if (!builderRepo.trim()) {
      setMessage({
        type: 'err',
        title: 'Missing Repository',
        text: 'Choose or type a Builder Repository (owner/repo) first.',
      });
      return;
    }
    setDeploying(true);
    setMessage(null);
    try {
      const { token: activeToken } = await ensureConnectedToken();
      const yaml = generateUniversalWorkflowYaml(DEFAULT_WORKFLOW_OPTIONS);
      const res = await deployUniversalWorkflow(builderRepo.trim(), defaultBranch.trim() || 'main', yaml, activeToken);
      setMessage({
        type: 'ok',
        title: 'Workflow Installed',
        text: `Installed ${res.workflowPath} into ${builderRepo.trim()}.`,
      });
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Failed to install workflow.';
      setMessage({
        type: 'err',
        title: 'Workflow Install Failed',
        text,
        hint: getErrorHint(text),
      });
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto w-full min-w-0 space-y-5 sm:space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            GitHub Actions Setup
          </h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-1 max-w-2xl">
            Connect a GitHub Personal Access Token (with <code className="font-mono text-xs">repo</code> and{' '}
            <code className="font-mono text-xs">workflow</code> scopes) to trigger real cloud APK/AAB builds and inspect logs.
          </p>
        </div>
        <span className="text-xs font-mono text-cyan-700 dark:text-cyan-400 shrink-0">
          {getTransportLabel()}
        </span>
      </div>

      {message && (
        <div
          role={message.type === 'err' ? 'alert' : 'status'}
          className={`w-full min-w-0 max-w-full overflow-hidden p-4 rounded-xl border text-sm flex items-start gap-3 ${
            message.type === 'ok'
              ? 'bg-emerald-50/90 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50/90 dark:bg-red-950/70 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
          }`}
        >
          {message.type === 'err' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          )}
          <div className="space-y-1 min-w-0 flex-1">
            {message.title && <div className="font-semibold text-xs uppercase tracking-wide">{message.title}</div>}
            <div className="text-xs leading-relaxed break-words [overflow-wrap:anywhere]">{message.text}</div>
            {message.hint && (
              <div className="text-xs opacity-90 pt-0.5 break-words [overflow-wrap:anywhere]">Fix: {message.hint}</div>
            )}
          </div>
        </div>
      )}

      {/* Token Connection */}
      <section className="surface-glass border border-zinc-200/80 dark:border-cyan-500/20 rounded-xl p-4 sm:p-6 space-y-4 min-w-0 overflow-hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Shield className="w-5 h-5 text-cyan-700 dark:text-cyan-400 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                1. Personal Access Token (Session Only)
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Held strictly in browser memory for this session — never stored in localStorage or the database.
              </p>
            </div>
          </div>

          {githubUser && (
            <button
              type="button"
              onClick={() => {
                setTokenInput('');
                onDisconnect();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg shrink-0"
            >
              <Unplug className="w-3.5 h-3.5" />
              Disconnect
            </button>
          )}
        </div>

        {githubUser ? (
          <div className="flex items-center justify-between gap-4 p-4 surface-input border border-zinc-200 dark:border-zinc-800 rounded-lg min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={githubUser.avatarUrl}
                alt={githubUser.login}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full shrink-0 border border-zinc-200 dark:border-zinc-700"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">{githubUser.name || githubUser.login}</span>
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono truncate">
                  @{githubUser.login} · {githubUser.publicRepos} public repos
                  {githubUser.scopes.length > 0 ? ` · scopes: ${githubUser.scopes.join(', ')}` : ''}
                </div>
              </div>
            </div>
            <a
              href={githubUser.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              title="Open GitHub profile"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <input
                type={showToken ? 'text' : 'password'}
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="ghp_... or github_pat_..."
                autoComplete="off"
                className="w-full h-11 pl-3.5 pr-10 text-sm font-mono surface-input text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? 'Hide token' : 'Show token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleVerify}
              disabled={connecting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-zinc-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Verify & Connect
            </button>
          </div>
        )}

        <div className="flex flex-col gap-1.5 text-xs text-zinc-500 dark:text-zinc-300">
          <div>
            Need a token? Create a classic Personal Access Token on{' '}
            <a
              href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=HASEEB"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-700 dark:text-cyan-400 hover:underline font-medium"
            >
              GitHub Settings (repo + workflow)
            </a>
            .
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            <Shield className="w-3.5 h-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
            <span>Encrypted on this device only · Never synced to the cloud · Works without sign-in</span>
          </div>
        </div>
      </section>

      {/* Builder Repository */}
      <section className="surface-glass border border-zinc-200/80 dark:border-cyan-500/20 rounded-xl p-4 sm:p-6 space-y-5 min-w-0 overflow-hidden">
        <div className="flex items-center gap-2.5">
          <GitBranch className="w-5 h-5 text-cyan-700 dark:text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              2. Dedicated Builder Repository
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-300 mt-0.5">
              Used to run the universal workflow for external repo links and uploaded ZIP/folder projects without modifying the original repo.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-8">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
              Builder Repo (owner/repo)
            </label>
            <input
              type="text"
              value={builderRepo}
              onChange={(e) => setBuilderRepo(e.target.value)}
              placeholder="username/haseeb-studio-builder"
              className="w-full h-10 px-3 text-sm font-mono surface-input text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-400"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
              Default Branch
            </label>
            <input
              type="text"
              value={defaultBranch}
              onChange={(e) => setDefaultBranch(e.target.value)}
              placeholder="main"
              className="w-full h-10 px-3 text-sm font-mono surface-input text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-400"
            />
          </div>
        </div>

        {githubRepos.length > 0 && (
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-200 mb-1">
              Or pick an existing repository
            </label>
            <select
              defaultValue=""
              onChange={(e) => {
                const found = githubRepos.find((r) => r.fullName === e.target.value);
                if (found) {
                  setBuilderRepo(found.fullName);
                  setDefaultBranch(found.defaultBranch);
                }
              }}
              className="w-full sm:w-96 h-10 px-3 text-xs surface-input text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-400"
            >
              <option value="">Choose repository...</option>
              {githubRepos.map((r) => (
                <option key={r.id} value={r.fullName}>
                  {r.fullName} {r.private ? '(private)' : '(public)'}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSavePrefs}
            disabled={savingCfg}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {savingCfg ? 'Saving...' : 'Save Builder Config'}
          </button>

          <button
            type="button"
            onClick={handleInstallWorkflow}
            disabled={deploying || (!githubToken && !tokenInput.trim())}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-300 border border-cyan-400/45 hover:bg-accent-soft rounded-lg transition-colors disabled:opacity-50"
          >
            {deploying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            Install / Update Workflow File
          </button>
        </div>

        {/* One-click Create New Builder Repo */}
        <div className="pt-5 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-3">
          <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            One-click Create Builder Repo
          </h4>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <input
              type="text"
              value={newRepoName}
              onChange={(e) => setNewRepoName(e.target.value)}
              placeholder="haseeb-studio-builder"
              className="w-full sm:w-64 h-9 px-3 text-xs font-mono surface-input text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-lg"
            />
            <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newRepoPrivate}
                onChange={(e) => setNewRepoPrivate(e.target.checked)}
                className="accent-cyan-400"
              />
              Private repository
            </label>
            <button
              type="button"
              onClick={handleCreateBuilderRepo}
              disabled={creatingRepo || (!githubToken && !tokenInput.trim())}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-zinc-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {creatingRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Create & Setup Workflow
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
