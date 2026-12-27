import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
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
  const [connecting, setConnecting] = useState(false);
  const [builderRepo, setBuilderRepo] = useState(config.defaultBuilderRepo);
  const [defaultBranch, setDefaultBranch] = useState(config.defaultBranch || 'main');
  const [newRepoName, setNewRepoName] = useState('haseeb-studio-builder');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [creatingRepo, setCreatingRepo] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
        text: `Connected as @${user.login}. Loaded ${repos.length} repositories.`,
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to verify GitHub token.',
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleCreateBuilderRepo = async () => {
    if (!githubToken) {
      setMessage({ type: 'err', text: 'Connect your GitHub token first.' });
      return;
    }
    setCreatingRepo(true);
    setMessage(null);
    try {
      const created = await createBuilderRepo(newRepoName.trim() || 'haseeb-studio-builder', newRepoPrivate, githubToken);
      setBuilderRepo(created.fullName);
      setDefaultBranch(created.defaultBranch || 'main');

      const yaml = generateUniversalWorkflowYaml(DEFAULT_WORKFLOW_OPTIONS);
      await deployUniversalWorkflow(created.fullName, created.defaultBranch || 'main', yaml, githubToken);

      await onSaveConfig({
        ...config,
        defaultBuilderRepo: created.fullName,
        defaultBranch: created.defaultBranch || 'main',
      });
      const updatedRepos = await fetchGitHubRepos(githubToken);
      if (githubUser) onConnect(githubToken, githubUser, updatedRepos);

      setMessage({
        type: 'ok',
        text: `Created ${created.fullName} and installed universal-android-build.yml.`,
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not create builder repository.',
      });
    } finally {
      setCreatingRepo(false);
    }
  };

  const handleSavePrefs = async () => {
    setSavingCfg(true);
    setMessage(null);
    try {
      await onSaveConfig({
        ...config,
        defaultBuilderRepo: builderRepo.trim(),
        defaultBranch: defaultBranch.trim() || 'main',
      });
      setMessage({ type: 'ok', text: 'Builder repository preferences saved.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save preferences.',
      });
    } finally {
      setSavingCfg(false);
    }
  };

  const handleInstallWorkflow = async () => {
    if (!githubToken || !builderRepo.trim()) {
      setMessage({ type: 'err', text: 'Connect your token and choose a builder repository first.' });
      return;
    }
    setDeploying(true);
    setMessage(null);
    try {
      const yaml = generateUniversalWorkflowYaml(DEFAULT_WORKFLOW_OPTIONS);
      const res = await deployUniversalWorkflow(builderRepo.trim(), defaultBranch.trim() || 'main', yaml, githubToken);
      setMessage({ type: 'ok', text: `Installed ${res.workflowPath} into ${builderRepo.trim()}.` });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to install workflow.',
      });
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          GitHub Actions Setup
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
          Connect a GitHub Personal Access Token (with <code className="font-mono text-xs">repo</code> and{' '}
          <code className="font-mono text-xs">workflow</code> scopes) to trigger real cloud APK/AAB builds and inspect logs.
        </p>
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            message.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Token Connection */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                1. Personal Access Token (Session Only)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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
          <div className="flex items-center justify-between gap-4 p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={githubUser.avatarUrl}
                alt={githubUser.login}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full shrink-0 border border-slate-200 dark:border-slate-700"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">{githubUser.name || githubUser.login}</span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  @{githubUser.login} · {githubUser.publicRepos} public repos
                  {githubUser.scopes.length > 0 ? ` · scopes: ${githubUser.scopes.join(', ')}` : ''}
                </div>
              </div>
            </div>
            <a
              href={githubUser.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              title="Open GitHub profile"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="ghp_... or github_pat_..."
              autoComplete="off"
              className="flex-1 h-11 px-3.5 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="button"
              onClick={handleVerify}
              disabled={connecting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              Verify & Connect
            </button>
          </div>
        )}

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Need a token? Create a classic Personal Access Token on{' '}
          <a
            href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=HASEEB"
            target="_blank"
            rel="noopener noreferrer"
            className="text-teal-700 dark:text-teal-400 hover:underline font-medium"
          >
            GitHub Settings (repo + workflow)
          </a>
          .
        </div>
      </section>

      {/* Builder Repository */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <GitBranch className="w-5 h-5 text-teal-700 dark:text-teal-400" />
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              2. Dedicated Builder Repository
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Used to run the universal workflow for external repo links and uploaded ZIP/folder projects without modifying the original repo.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-8">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Builder Repo (owner/repo)
            </label>
            <input
              type="text"
              value={builderRepo}
              onChange={(e) => setBuilderRepo(e.target.value)}
              placeholder="username/haseeb-studio-builder"
              className="w-full h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Default Branch
            </label>
            <input
              type="text"
              value={defaultBranch}
              onChange={(e) => setDefaultBranch(e.target.value)}
              placeholder="main"
              className="w-full h-10 px-3 text-sm font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        {githubRepos.length > 0 && (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
              className="w-full sm:w-96 h-10 px-3 text-xs bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg"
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
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white rounded-lg transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {savingCfg ? 'Saving...' : 'Save Builder Config'}
          </button>

          <button
            type="button"
            onClick={handleInstallWorkflow}
            disabled={deploying || !githubToken}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-lg transition-colors disabled:opacity-50"
          >
            {deploying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            Install / Update Workflow File
          </button>
        </div>

        {/* One-click Create New Builder Repo */}
        <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            One-click Create Builder Repo
          </h4>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <input
              type="text"
              value={newRepoName}
              onChange={(e) => setNewRepoName(e.target.value)}
              placeholder="haseeb-studio-builder"
              className="w-full sm:w-64 h-9 px-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={newRepoPrivate}
                onChange={(e) => setNewRepoPrivate(e.target.checked)}
                className="accent-teal-700"
              />
              Private repository
            </label>
            <button
              type="button"
              onClick={handleCreateBuilderRepo}
              disabled={creatingRepo || !githubToken}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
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
