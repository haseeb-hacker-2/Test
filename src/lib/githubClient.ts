import JSZip from 'jszip';
import { detectProjectStack, parseGitHubRepoUrl, sanitizePackageId } from '../shared/stackCatalog';
import { DEFAULT_WORKFLOW_OPTIONS, generateUniversalWorkflowYaml } from '../shared/workflowGenerator';
import type {
  BuildMode,
  DetectionResult,
  GitHubRepoSummary,
  GitHubRunDetails,
  GitHubUserSummary,
  OutputFormat,
  StackId,
} from '../types/apk';

const GITHUB_API = 'https://api.github.com';
const WORKFLOW_FILE_PATH = '.github/workflows/universal-android-build.yml';

// Detect if running inside a Capacitor Android APK (no local Express /api backend exists there)
export function isNativeAppContext(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (typeof win.Capacitor?.isNativePlatform === 'function' && win.Capacitor.isNativePlatform()) {
    return true;
  }
  const proto = window.location.protocol;
  return proto === 'capacitor:' || proto === 'file:';
}

// Ephemeral in-memory header builder: token is never persisted to localStorage, cookies, or Firestore
function makeProxyHeaders(token: string, isJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  if (token.trim()) headers['X-GitHub-Token'] = token.trim();
  return headers;
}

function makeDirectHeaders(token: string, isJson = true): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (isJson) headers['Content-Type'] = 'application/json';
  if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  return headers;
}

function explainGitHubStatus(status: number, rawMessage?: string, context = 'GitHub request'): string {
  let clean = (rawMessage || '').trim();
  if (clean.startsWith('{')) {
    try {
      const parsed = JSON.parse(clean) as { message?: string };
      if (parsed.message) clean = parsed.message.trim();
    } catch {
      // Keep original text
    }
  }
  if (status === 401) {
    return `Authentication failed (401): Token invalid or expired. Create a Classic token with 'repo' + 'workflow' scopes.${clean ? ` (${clean})` : ''}`;
  }
  if (status === 403) {
    if (clean.toLowerCase().includes('rate limit')) {
      return `GitHub rate limit reached (403). Add a valid GitHub token to continue.`;
    }
    return `Permission denied (403): Enable 'repo' and 'workflow' scopes on your token.${clean ? ` (${clean})` : ''}`;
  }
  if (status === 404) {
    return `Not found (404): Check repository name (owner/repo) and token access.${clean ? ` (${clean})` : ''}`;
  }
  if (status === 409) {
    return `Conflict (409): GitHub file changed while saving. Tap once more to sync the latest version.`;
  }
  if (status === 422) {
    if (clean.toLowerCase().includes('workflow_dispatch')) {
      return `GitHub is still registering the workflow trigger. Wait 5 seconds and tap Build again.`;
    }
    return `GitHub rejected the request (422): ${clean || 'Repository name may already exist or input is invalid.'}`;
  }
  return `${context} failed (${status})${clean ? `: ${clean}` : '.'}`;
}

async function directGitHubFetch(apiPath: string, token: string, init: RequestInit = {}): Promise<Response> {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const url = new URL(`${GITHUB_API}${cleanPath}`);
  if (url.hostname !== 'api.github.com' || url.protocol !== 'https:') {
    throw new Error('Blocked unsafe upstream URL.');
  }
  const res = await fetch(url.toString(), {
    ...init,
    headers: {
      ...makeDirectHeaders(token, Boolean(init.body) && !(init.body instanceof FormData)),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  return res;
}

async function parseDirectJson<T>(res: Response, context: string): Promise<T> {
  const text = await res.text();
  let json: { message?: string } & T = {} as { message?: string } & T;
  if (text) {
    try {
      json = JSON.parse(text) as { message?: string } & T;
    } catch {
      if (!res.ok) {
        throw new Error(explainGitHubStatus(res.status, text.slice(0, 140), context));
      }
    }
  }
  if (!res.ok) {
    throw new Error(explainGitHubStatus(res.status, json.message, context));
  }
  return json;
}

// Try local backend proxy on Web, automatically fall back to direct api.github.com on APK/static/404
async function tryProxyThenDirect<T>(
  proxyCall: () => Promise<Response>,
  directCall: () => Promise<T>,
): Promise<T> {
  if (isNativeAppContext()) {
    return directCall();
  }
  try {
    const res = await proxyCall();
    const contentType = res.headers.get('content-type') || '';
    // If host served HTML fallback instead of JSON API (e.g., static hosting or APK WebView), use direct GitHub API
    if (!contentType.includes('application/json') && (res.status === 404 || res.status === 405 || res.ok)) {
      return await directCall();
    }
    const text = await res.text();
    let parsed: ({ error?: string; message?: string } & T) | null = null;
    try {
      parsed = text ? (JSON.parse(text) as { error?: string; message?: string } & T) : ({} as { error?: string; message?: string } & T);
    } catch {
      // Non-JSON proxy response — fall back to direct GitHub API
      return await directCall();
    }
    if (!res.ok) {
      throw new Error(parsed.error || parsed.message || `Request failed (${res.status}).`);
    }
    return parsed;
  } catch (err) {
    // Only fall back on genuine network / missing-backend failures, not explicit 401/403/404/422 errors
    const msg = err instanceof Error ? err.message : '';
    if (
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      msg.includes('Load failed') ||
      msg.includes('Backend unavailable')
    ) {
      return directCall();
    }
    throw err;
  }
}

export function getTransportLabel(): string {
  return isNativeAppContext() ? 'Direct GitHub API (Mobile APK Mode)' : 'Proxy + Direct GitHub API Fallback';
}

export async function verifyGitHubToken(token: string): Promise<GitHubUserSummary> {
  const clean = token.trim();
  if (!clean) throw new Error('Please paste a GitHub Personal Access Token.');
  if (clean.includes(' ')) throw new Error('Token cannot contain spaces. Copy only the token string.');

  return tryProxyThenDirect<GitHubUserSummary>(
    () =>
      fetch('/api/github/verify', {
        method: 'POST',
        headers: makeProxyHeaders(clean),
      }),
    async () => {
      const res = await directGitHubFetch('/user', clean);
      const user = await parseDirectJson<{
        login: string;
        name: string | null;
        avatar_url: string;
        html_url: string;
        public_repos: number;
      }>(res, 'Token verification');
      const scopes = (res.headers.get('x-oauth-scopes') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        login: user.login,
        name: user.name,
        avatarUrl: user.avatar_url,
        htmlUrl: user.html_url,
        publicRepos: user.public_repos,
        scopes,
      };
    },
  );
}

export async function fetchGitHubRepos(token: string): Promise<GitHubRepoSummary[]> {
  const clean = token.trim();
  const data = await tryProxyThenDirect<{ repos: GitHubRepoSummary[] }>(
    () =>
      fetch('/api/github/repos', {
        headers: makeProxyHeaders(clean, false),
      }),
    async () => {
      const res = await directGitHubFetch('/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator', clean);
      const list = await parseDirectJson<
        Array<{
          id: number;
          full_name: string;
          name: string;
          owner: { login: string };
          private: boolean;
          default_branch: string;
          description: string | null;
          language: string | null;
          html_url: string;
          updated_at: string;
        }>
      >(res, 'Loading repositories');
      return {
        repos: list.map((r) => ({
          id: r.id,
          fullName: r.full_name,
          name: r.name,
          owner: r.owner.login,
          private: r.private,
          defaultBranch: r.default_branch,
          description: r.description,
          language: r.language,
          htmlUrl: r.html_url,
          updatedAt: r.updated_at,
        })),
      };
    },
  );
  return data.repos;
}

export interface DetectRepoResponse {
  detection: DetectionResult;
  repo: {
    owner: string;
    repo: string;
    fullName: string;
    branch: string;
    private: boolean;
    description: string | null;
    htmlUrl: string;
  };
}

export async function detectGitHubRepo(repoUrl: string, branch: string, token: string): Promise<DetectRepoResponse> {
  const ref = parseGitHubRepoUrl(repoUrl);
  if (!ref) {
    throw new Error('Enter a valid GitHub link (https://github.com/owner/repo or owner/repo).');
  }

  return tryProxyThenDirect<DetectRepoResponse>(
    () =>
      fetch('/api/github/detect', {
        method: 'POST',
        headers: makeProxyHeaders(token),
        body: JSON.stringify({ repoUrl, branch: branch || undefined }),
      }),
    async () => {
      const repoRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`,
        token,
      );
      const repoMeta = await parseDirectJson<{
        default_branch: string;
        name: string;
        full_name: string;
        description: string | null;
        private: boolean;
        html_url: string;
      }>(repoRes, 'Repository scan');

      const targetBranch = branch.trim() || ref.branch || repoMeta.default_branch || 'main';
      const treeRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/git/trees/${encodeURIComponent(targetBranch)}?recursive=1`,
        token,
      );
      let filePaths: string[] = [];
      if (treeRes.ok) {
        const treeJson = (await treeRes.json()) as { tree?: Array<{ path: string; type: string }> };
        filePaths = (treeJson.tree || []).filter((i) => i.type === 'blob').map((i) => i.path);
      }

      const candidates = [
        'package.json',
        'pubspec.yaml',
        'app.json',
        'capacitor.config.json',
        'app/build.gradle',
        'android/app/build.gradle',
      ];
      const contentsMap: Record<string, string> = {};
      await Promise.all(
        candidates
          .filter((f) => filePaths.some((p) => p.toLowerCase() === f.toLowerCase()))
          .slice(0, 5)
          .map(async (relPath) => {
            try {
              const fRes = await directGitHubFetch(
                `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/contents/${relPath}?ref=${encodeURIComponent(targetBranch)}`,
                token,
              );
              if (!fRes.ok) return;
              const fJson = (await fRes.json()) as { content?: string; encoding?: string };
              if (fJson.encoding === 'base64' && fJson.content) {
                contentsMap[relPath] = atob(fJson.content.replace(/\s+/g, ''));
              }
            } catch {
              // Ignore optional file read errors
            }
          }),
      );

      return {
        detection: detectProjectStack(filePaths, contentsMap, repoMeta.name),
        repo: {
          owner: ref.owner,
          repo: ref.repo,
          fullName: repoMeta.full_name,
          branch: targetBranch,
          private: repoMeta.private,
          description: repoMeta.description,
          htmlUrl: repoMeta.html_url,
        },
      };
    },
  );
}

export async function createBuilderRepo(
  name: string,
  isPrivate: boolean,
  token: string,
): Promise<{
  fullName: string;
  owner: string;
  name: string;
  defaultBranch: string;
  private: boolean;
  htmlUrl: string;
}> {
  const safeName = name.trim().replace(/[^a-zA-Z0-9._-]/g, '-');
  if (!safeName || safeName.length < 2) {
    throw new Error('Repository name must be at least 2 characters (letters, numbers, dash, underscore).');
  }

  const data = await tryProxyThenDirect<{
    repo: {
      fullName: string;
      owner: string;
      name: string;
      defaultBranch: string;
      private: boolean;
      htmlUrl: string;
    };
  }>(
    () =>
      fetch('/api/github/repo/create', {
        method: 'POST',
        headers: makeProxyHeaders(token),
        body: JSON.stringify({ name: safeName, isPrivate }),
      }),
    async () => {
      const res = await directGitHubFetch('/user/repos', token, {
        method: 'POST',
        body: JSON.stringify({
          name: safeName,
          private: isPrivate,
          description: 'Dedicated HASEEB Studio universal Android build runner repository',
          auto_init: true,
        }),
      });
      const created = await parseDirectJson<{
        full_name: string;
        owner: { login: string };
        name: string;
        default_branch: string;
        private: boolean;
        html_url: string;
      }>(res, 'Creating repository');
      return {
        repo: {
          fullName: created.full_name,
          owner: created.owner.login,
          name: created.name,
          defaultBranch: created.default_branch,
          private: created.private,
          htmlUrl: created.html_url,
        },
      };
    },
  );
  return data.repo;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function sanitizeDirectZipPath(entryPath: string): string | null {
  const normalized = entryPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) return null;
  if (normalized.includes('..') || normalized.startsWith('__MACOSX/')) return null;
  if (
    normalized.includes('/node_modules/') ||
    normalized.startsWith('node_modules/') ||
    normalized.includes('/.git/') ||
    normalized.startsWith('.git/') ||
    normalized.includes('/.gradle/') ||
    normalized.includes('/.dart_tool/') ||
    normalized.includes('/build/intermediates/') ||
    normalized === WORKFLOW_FILE_PATH ||
    normalized === '.haseeb-build.json'
  ) {
    return null;
  }
  return normalized;
}

async function directEnsureBranchWithCommit(
  owner: string,
  repo: string,
  requestedBranch: string,
  token: string,
): Promise<{ branch: string; commitSha: string }> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const repoRes = await directGitHubFetch(repoPath, token, { cache: 'no-store' });
  if (repoRes.status === 404) {
    throw new Error(
      `Repository "${owner}/${repo}" not found (404). Check the Builder Repository name and ensure your token can access it.`,
    );
  }
  const repoMeta = await parseDirectJson<{ default_branch?: string }>(repoRes, `Checking ${owner}/${repo}`);
  const preferredBranch = repoMeta.default_branch || requestedBranch || 'main';

  // Try preferred branch first
  const refRes = await directGitHubFetch(
    `${repoPath}/git/ref/heads/${encodeURIComponent(preferredBranch)}`,
    token,
    { cache: 'no-store' },
  );
  if (refRes.ok) {
    const refJson = (await refRes.json()) as { object?: { sha?: string } };
    if (refJson.object?.sha) {
      return { branch: preferredBranch, commitSha: refJson.object.sha };
    }
  }

  // Fallback: check any existing branch
  const branchesRes = await directGitHubFetch(`${repoPath}/branches?per_page=10`, token, { cache: 'no-store' });
  if (branchesRes.ok) {
    const branches = (await branchesRes.json()) as Array<{ name: string; commit: { sha: string } }>;
    if (branches.length > 0 && branches[0].commit?.sha) {
      return { branch: branches[0].name, commitSha: branches[0].commit.sha };
    }
  }

  // Brand-new empty repo (0 commits) — auto-initialize README.md
  const initBranch = requestedBranch || preferredBranch || 'main';
  const initRes = await directGitHubFetch(`${repoPath}/contents/README.md`, token, {
    method: 'PUT',
    cache: 'no-store',
    body: JSON.stringify({
      message: 'chore: initialize HASEEB builder repository',
      content: utf8ToBase64(`# ${repo}\n\nDedicated HASEEB Studio Android APK & AAB builder repository.\n`),
      branch: initBranch,
    }),
  });
  if (!initRes.ok) {
    const text = await initRes.text();
    throw new Error(
      explainGitHubStatus(initRes.status, text, `Initializing empty repository ${owner}/${repo} on "${initBranch}"`),
    );
  }
  const initJson = (await initRes.json()) as { commit?: { sha?: string } };
  if (initJson.commit?.sha) {
    return { branch: initBranch, commitSha: initJson.commit.sha };
  }

  // Re-fetch ref after init
  await new Promise((r) => setTimeout(r, 500));
  const afterRes = await directGitHubFetch(`${repoPath}/git/ref/heads/${encodeURIComponent(initBranch)}`, token, {
    cache: 'no-store',
  });
  const afterJson = await parseDirectJson<{ object: { sha: string } }>(
    afterRes,
    `Locating branch "${initBranch}" in ${owner}/${repo}`,
  );
  return { branch: initBranch, commitSha: afterJson.object.sha };
}

async function directResolveDefaultBranch(
  owner: string,
  repo: string,
  requestedBranch: string,
  token: string,
): Promise<string> {
  const info = await directEnsureBranchWithCommit(owner, repo, requestedBranch, token);
  return info.branch;
}

async function directUpsertWorkflow(
  owner: string,
  repo: string,
  branch: string,
  yaml: string,
  token: string,
): Promise<{ ok: boolean; htmlUrl: string; workflowPath: string; changed: boolean }> {
  let lastError = 'Failed to install workflow file.';
  const normalizedTarget = yaml.replace(/\r\n/g, '\n').trim();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let sha: string | undefined;
    const getRes = await directGitHubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${WORKFLOW_FILE_PATH}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (getRes.ok) {
      const existing = (await getRes.json()) as { sha?: string; content?: string; encoding?: string; html_url?: string };
      sha = existing.sha;
      if (existing.encoding === 'base64' && existing.content) {
        try {
          const decoded = base64ToUtf8(existing.content).replace(/\r\n/g, '\n').trim();
          if (decoded === normalizedTarget) {
            return {
              ok: true,
              htmlUrl:
                existing.html_url || `https://github.com/${owner}/${repo}/blob/${branch}/${WORKFLOW_FILE_PATH}`,
              workflowPath: WORKFLOW_FILE_PATH,
              changed: false,
            };
          }
        } catch {
          // Proceed with update if decode fails
        }
      }
    }

    const putRes = await directGitHubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${WORKFLOW_FILE_PATH}`,
      token,
      {
        method: 'PUT',
        cache: 'no-store',
        body: JSON.stringify({
          message: 'chore: install HASEEB universal Android build workflow',
          content: utf8ToBase64(yaml),
          branch,
          ...(sha ? { sha } : {}),
        }),
      },
    );

    if (putRes.ok) {
      const saved = (await putRes.json()) as { content?: { html_url?: string } };
      return {
        ok: true,
        htmlUrl: saved.content?.html_url || `https://github.com/${owner}/${repo}/blob/${branch}/${WORKFLOW_FILE_PATH}`,
        workflowPath: WORKFLOW_FILE_PATH,
        changed: true,
      };
    }

    const text = await putRes.text();
    lastError = explainGitHubStatus(putRes.status, text, `Installing workflow in ${owner}/${repo} (${branch})`);
    if (putRes.status === 409 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      continue;
    }
    break;
  }

  throw new Error(lastError);
}

async function directFindAndEnableWorkflow(
  owner: string,
  repo: string,
  token: string,
): Promise<{ id?: number; state?: string }> {
  try {
    const res = await directGitHubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows?per_page=100&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (!res.ok) return {};
    const json = (await res.json()) as {
      workflows?: Array<{ id: number; path: string; state: string }>;
    };
    const match = (json.workflows || []).find((wf) => wf.path === WORKFLOW_FILE_PATH);
    if (!match) return {};
    if (match.state && match.state.startsWith('disabled')) {
      await directGitHubFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${match.id}/enable`,
        token,
        { method: 'PUT', cache: 'no-store' },
      );
      return { id: match.id, state: 'active' };
    }
    return { id: match.id, state: match.state };
  } catch {
    return {};
  }
}

async function directLookupLatestRun(
  owner: string,
  repo: string,
  token: string,
  branch?: string,
): Promise<{ runId?: string; runUrl: string; status: 'queued' | 'building' }> {
  let runUrl = `https://github.com/${owner}/${repo}/actions`;
  const endpoint = branch
    ? `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=2&_t=${Date.now()}`
    : `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/universal-android-build.yml/runs?per_page=2&_t=${Date.now()}`;
  try {
    const runsRes = await directGitHubFetch(endpoint, token, { cache: 'no-store' });
    if (runsRes.ok) {
      const runsJson = (await runsRes.json()) as {
        workflow_runs?: Array<{ id: number; html_url: string; status: string }>;
      };
      const latest = runsJson.workflow_runs?.[0];
      if (latest) {
        return {
          runId: String(latest.id),
          runUrl: latest.html_url || runUrl,
          status: latest.status === 'in_progress' ? 'building' : 'queued',
        };
      }
    }
  } catch {
    // Fallback to actions page URL
  }
  return { runUrl, status: 'queued' };
}

async function directTriggerLinkViaPushBranch(
  owner: string,
  repo: string,
  baseCommitSha: string,
  yaml: string,
  triggerConfig: Record<string, string | boolean>,
  appName: string,
  token: string,
): Promise<{ runId?: string; runUrl: string; status: 'queued' | 'building' }> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const [wfBlobRes, cfgBlobRes] = await Promise.all([
    directGitHubFetch(`${repoPath}/git/blobs`, token, {
      method: 'POST',
      body: JSON.stringify({ content: utf8ToBase64(yaml), encoding: 'base64' }),
    }),
    directGitHubFetch(`${repoPath}/git/blobs`, token, {
      method: 'POST',
      body: JSON.stringify({ content: utf8ToBase64(JSON.stringify(triggerConfig, null, 2)), encoding: 'base64' }),
    }),
  ]);
  const wfBlob = await parseDirectJson<{ sha: string }>(wfBlobRes, 'Uploading workflow blob');
  const cfgBlob = await parseDirectJson<{ sha: string }>(cfgBlobRes, 'Uploading trigger metadata');

  const treeRes = await directGitHubFetch(`${repoPath}/git/trees`, token, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: baseCommitSha,
      tree: [
        { path: WORKFLOW_FILE_PATH, mode: '100644', type: 'blob', sha: wfBlob.sha },
        { path: '.haseeb-build.json', mode: '100644', type: 'blob', sha: cfgBlob.sha },
      ],
    }),
  });
  const treeJson = await parseDirectJson<{ sha: string }>(treeRes, 'Creating trigger tree');

  const commitRes = await directGitHubFetch(`${repoPath}/git/commits`, token, {
    method: 'POST',
    body: JSON.stringify({
      message: `build(${appName}): trigger HASEEB universal build`,
      tree: treeJson.sha,
      parents: [baseCommitSha],
    }),
  });
  const commitJson = await parseDirectJson<{ sha: string }>(commitRes, 'Creating trigger commit');

  const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'app';
  const buildBranch = `build/link-${slug}-${Date.now().toString(36)}`;
  const refRes = await directGitHubFetch(`${repoPath}/git/refs`, token, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${buildBranch}`, sha: commitJson.sha }),
  });
  await parseDirectJson(refRes, `Creating build branch "${buildBranch}" in ${owner}/${repo}`);

  await new Promise((r) => setTimeout(r, 2200));
  return directLookupLatestRun(owner, repo, token, buildBranch);
}

export async function deployUniversalWorkflow(
  builderRepo: string,
  branch: string,
  yaml: string,
  token: string,
): Promise<{ ok: boolean; htmlUrl: string; workflowPath: string }> {
  const ref = parseGitHubRepoUrl(builderRepo);
  if (!ref) throw new Error('Invalid Builder Repository. Use owner/repo format (e.g. username/my-builder).');

  return tryProxyThenDirect<{ ok: boolean; htmlUrl: string; workflowPath: string }>(
    () =>
      fetch('/api/github/workflow/deploy', {
        method: 'POST',
        headers: makeProxyHeaders(token),
        body: JSON.stringify({ builderRepo, branch, yaml }),
      }),
    async () => {
      const targetBranch = await directResolveDefaultBranch(ref.owner, ref.repo, branch || 'main', token);
      return directUpsertWorkflow(ref.owner, ref.repo, targetBranch, yaml, token);
    },
  );
}

export async function dispatchRepoBuild(
  payload: {
    builderRepo: string;
    builderBranch: string;
    sourceRepoUrl: string;
    sourceBranch: string;
    stackId: string;
    outputFormat: OutputFormat;
    buildMode: BuildMode;
    appName: string;
    packageId: string;
    versionName: string;
    versionCode: number;
    publishRelease: boolean;
    autoDeployWorkflow: boolean;
  },
  token: string,
): Promise<{
  ok: boolean;
  builderRepo: string;
  workflowRunId?: string;
  workflowRunUrl: string;
  status: 'queued' | 'building';
}> {
  const builderRef = parseGitHubRepoUrl(payload.builderRepo);
  if (!builderRef) throw new Error('Invalid Builder Repository. Use owner/repo format.');

  return tryProxyThenDirect(
    () =>
      fetch('/api/github/dispatch', {
        method: 'POST',
        headers: makeProxyHeaders(token),
        body: JSON.stringify(payload),
      }),
    async () => {
      let externalSource = '';
      let srcRef: { owner: string; repo: string; branch?: string } | null = null;
      if (payload.sourceRepoUrl.trim()) {
        srcRef = parseGitHubRepoUrl(payload.sourceRepoUrl.trim());
        if (!srcRef) throw new Error('Invalid source repository URL.');
        if (`${srcRef.owner}/${srcRef.repo}`.toLowerCase() !== `${builderRef.owner}/${builderRef.repo}`.toLowerCase()) {
          externalSource = `https://github.com/${srcRef.owner}/${srcRef.repo}`;
        }
      }

      const { branch: targetBranch, commitSha } = await directEnsureBranchWithCommit(
        builderRef.owner,
        builderRef.repo,
        payload.builderBranch || 'main',
        token,
      );

      let effectiveSourceBranch = externalSource
        ? payload.sourceBranch || 'main'
        : payload.sourceBranch || targetBranch;

      if (externalSource && srcRef) {
        const srcMetaRes = await directGitHubFetch(
          `/repos/${encodeURIComponent(srcRef.owner)}/${encodeURIComponent(srcRef.repo)}`,
          token,
          { cache: 'no-store' },
        );
        if (srcMetaRes.status === 404) {
          throw new Error(
            `Source repository "${srcRef.owner}/${srcRef.repo}" was not found (404). Check the exact repository name and token access.`,
          );
        }
        if (srcMetaRes.ok) {
          const srcMeta = (await srcMetaRes.json()) as { private: boolean; default_branch?: string };
          effectiveSourceBranch = srcRef.branch || payload.sourceBranch || srcMeta.default_branch || 'main';
          const srcBranchRes = await directGitHubFetch(
            `/repos/${encodeURIComponent(srcRef.owner)}/${encodeURIComponent(srcRef.repo)}/branches/${encodeURIComponent(effectiveSourceBranch)}`,
            token,
            { cache: 'no-store' },
          );
          if (!srcBranchRes.ok && srcMeta.default_branch) {
            effectiveSourceBranch = srcMeta.default_branch;
          }

          if (srcMeta.private) {
            let hasSourceSecret = false;
            const secretsRes = await directGitHubFetch(
              `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/secrets`,
              token,
              { cache: 'no-store' },
            );
            if (secretsRes.ok) {
              const secretsJson = (await secretsRes.json()) as { secrets?: Array<{ name: string }> };
              hasSourceSecret = (secretsJson.secrets || []).some(
                (s) => s.name === 'SOURCE_REPO_TOKEN' || s.name === 'GH_PAT',
              );
            }
            if (!hasSourceSecret) {
              throw new Error(
                `"${srcRef.owner}/${srcRef.repo}" is a Private repo. Your separate builder repo (${builderRef.owner}/${builderRef.repo}) cannot clone it without auth. Fix: (1) set Builder Repo to "${srcRef.owner}/${srcRef.repo}" itself, (2) upload as ZIP, (3) make the repo Public, or (4) add a SOURCE_REPO_TOKEN secret in GitHub Actions settings.`,
              );
            }
          }
        }
      }

      const safePkg = sanitizePackageId(payload.packageId);
      const workflowYaml = generateUniversalWorkflowYaml({
        ...DEFAULT_WORKFLOW_OPTIONS,
        stackId: (payload.stackId as StackId) || 'auto',
        outputFormat: payload.outputFormat,
        buildMode: payload.buildMode,
        publishToRelease: payload.publishRelease,
        defaultAppName: payload.appName,
        defaultPackageId: safePkg,
      });

      if (payload.autoDeployWorkflow) {
        const upsertResult = await directUpsertWorkflow(
          builderRef.owner,
          builderRef.repo,
          targetBranch,
          workflowYaml,
          token,
        );
        if (upsertResult.changed) {
          await new Promise((r) => setTimeout(r, 2500));
        }
      }

      const triggerInputs = {
        source_repo: externalSource,
        source_branch: effectiveSourceBranch,
        stack_type: payload.stackId || 'auto',
        output_format: payload.outputFormat,
        build_mode: payload.buildMode,
        app_name: payload.appName,
        package_id: safePkg,
        version_name: payload.versionName,
        version_code: String(payload.versionCode),
        publish_release: String(payload.publishRelease),
      };

      const wfMeta = await directFindAndEnableWorkflow(builderRef.owner, builderRef.repo, token);
      const dispatchTarget = wfMeta.id ? String(wfMeta.id) : 'universal-android-build.yml';
      const dispatchBody = JSON.stringify({
        ref: targetBranch,
        inputs: triggerInputs,
      });

      const waitSteps = [1800, 3000];
      let dRes: Response | null = null;
      let errBody = '';
      for (let attempt = 0; attempt <= waitSteps.length; attempt += 1) {
        dRes = await directGitHubFetch(
          `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/workflows/${encodeURIComponent(dispatchTarget)}/dispatches`,
          token,
          { method: 'POST', cache: 'no-store', body: dispatchBody },
        );
        if (dRes.ok || dRes.status === 204) break;
        errBody = await dRes.text();
        const isIndexingLag =
          (dRes.status === 422 && errBody.toLowerCase().includes('workflow_dispatch')) || dRes.status === 404;
        if (isIndexingLag && attempt < waitSteps.length) {
          await new Promise((r) => setTimeout(r, waitSteps[attempt]));
          continue;
        }
        break;
      }

      if (dRes && (dRes.ok || dRes.status === 204)) {
        await new Promise((r) => setTimeout(r, 1500));
        const run = await directLookupLatestRun(builderRef.owner, builderRef.repo, token);
        return {
          ok: true,
          builderRepo: `${builderRef.owner}/${builderRef.repo}`,
          workflowRunId: run.runId,
          workflowRunUrl: run.runUrl,
          status: run.status,
        };
      }

      // Reliable push-branch fallback if GitHub workflow_dispatch is still lagging/unavailable
      const isTriggerError =
        dRes && ((dRes.status === 422 && errBody.toLowerCase().includes('workflow_dispatch')) || dRes.status === 404);
      if (isTriggerError) {
        const latestBase = await directEnsureBranchWithCommit(builderRef.owner, builderRef.repo, targetBranch, token);
        const run = await directTriggerLinkViaPushBranch(
          builderRef.owner,
          builderRef.repo,
          latestBase.commitSha || commitSha,
          workflowYaml,
          triggerInputs,
          payload.appName,
          token,
        );
        return {
          ok: true,
          builderRepo: `${builderRef.owner}/${builderRef.repo}`,
          workflowRunId: run.runId,
          workflowRunUrl: run.runUrl,
          status: run.status,
        };
      }

      throw new Error(
        explainGitHubStatus(
          dRes?.status || 500,
          errBody,
          `Starting workflow build on ${builderRef.owner}/${builderRef.repo} (${targetBranch})`,
        ),
      );
    },
  );
}

export async function uploadZipAndBuild(
  zipBlob: Blob,
  filename: string,
  meta: {
    builderRepo: string;
    builderBranch: string;
    appName: string;
    packageId: string;
    versionName: string;
    versionCode: number;
    stackId: string;
    outputFormat: OutputFormat;
    buildMode: BuildMode;
    publishRelease: boolean;
  },
  token: string,
): Promise<{
  ok: boolean;
  builderRepo: string;
  branch: string;
  filesUploaded: number;
  workflowRunId?: string;
  workflowRunUrl: string;
  status: 'queued' | 'building';
}> {
  const form = new FormData();
  form.append('archive', zipBlob, filename);
  form.append('builderRepo', meta.builderRepo);
  form.append('builderBranch', meta.builderBranch);
  form.append('appName', meta.appName);
  form.append('packageId', meta.packageId);
  form.append('versionName', meta.versionName);
  form.append('versionCode', String(meta.versionCode));
  form.append('stackId', meta.stackId);
  form.append('outputFormat', meta.outputFormat);
  form.append('buildMode', meta.buildMode);
  form.append('publishRelease', String(meta.publishRelease));

  return tryProxyThenDirect(
    () =>
      fetch('/api/github/upload-and-build', {
        method: 'POST',
        headers: makeProxyHeaders(token, false),
        body: form,
      }),
    async () => {
      const builderRef = parseGitHubRepoUrl(meta.builderRepo);
      if (!builderRef) throw new Error('Invalid Builder Repository.');

      const loaded = await JSZip.loadAsync(zipBlob);
      const entries = Object.keys(loaded.files)
        .filter((k) => !loaded.files[k].dir)
        .map((k) => ({ original: k, clean: sanitizeDirectZipPath(k) }))
        .filter((e): e is { original: string; clean: string } => e.clean !== null);

      if (entries.length === 0) throw new Error('ZIP archive contains no usable source files.');
      if (entries.length > 250) {
        throw new Error(
          `Archive has ${entries.length} files. For very large projects on mobile, download the Build Bundle ZIP and push with Git.`,
        );
      }

      const { branch: baseBranch, commitSha: parentCommitSha } = await directEnsureBranchWithCommit(
        builderRef.owner,
        builderRef.repo,
        meta.builderBranch || 'main',
        token,
      );

      const repoPath = `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}`;
      const safePkg = sanitizePackageId(meta.packageId);
      const yaml = generateUniversalWorkflowYaml({
        ...DEFAULT_WORKFLOW_OPTIONS,
        stackId: (meta.stackId as StackId) || 'auto',
        outputFormat: meta.outputFormat,
        buildMode: meta.buildMode,
        publishToRelease: meta.publishRelease,
        defaultAppName: meta.appName,
        defaultPackageId: safePkg,
      });

      const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
      const wfPromise = (async () => {
        const wfRes = await directGitHubFetch(`${repoPath}/git/blobs`, token, {
          method: 'POST',
          body: JSON.stringify({ content: utf8ToBase64(yaml), encoding: 'base64' }),
        });
        const wfBlob = await parseDirectJson<{ sha: string }>(
          wfRes,
          `Uploading workflow to ${builderRef.owner}/${builderRef.repo}`,
        );
        return { path: WORKFLOW_FILE_PATH, mode: '100644' as const, type: 'blob' as const, sha: wfBlob.sha };
      })();

      const batchSize = 10;
      for (let i = 0; i < entries.length; i += batchSize) {
        const slice = entries.slice(i, i + batchSize);
        const batchResults = await Promise.all(
          slice.map(async ({ original, clean }) => {
            const bytes = await loaded.files[original].async('uint8array');
            const blobRes = await directGitHubFetch(`${repoPath}/git/blobs`, token, {
              method: 'POST',
              body: JSON.stringify({ content: uint8ToBase64(bytes), encoding: 'base64' }),
            });
            const blobJson = await parseDirectJson<{ sha: string }>(
              blobRes,
              `Uploading ${clean} to ${builderRef.owner}/${builderRef.repo}`,
            );
            return { path: clean, mode: '100644' as const, type: 'blob' as const, sha: blobJson.sha };
          }),
        );
        treeEntries.push(...batchResults);
      }

      treeEntries.push(await wfPromise);

      const treeRes = await directGitHubFetch(`${repoPath}/git/trees`, token, {
        method: 'POST',
        body: JSON.stringify({ tree: treeEntries }),
      });
      const treeJson = await parseDirectJson<{ sha: string }>(
        treeRes,
        `Creating Git tree in ${builderRef.owner}/${builderRef.repo} (${baseBranch})`,
      );

      const commitRes = await directGitHubFetch(`${repoPath}/git/commits`, token, {
        method: 'POST',
        body: JSON.stringify({
          message: `build(${meta.appName}): upload source for HASEEB ${meta.outputFormat.toUpperCase()} build`,
          tree: treeJson.sha,
          parents: [parentCommitSha],
        }),
      });
      const commitJson = await parseDirectJson<{ sha: string }>(
        commitRes,
        `Creating build commit in ${builderRef.owner}/${builderRef.repo}`,
      );

      const slug = meta.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'app';
      const buildBranch = `build/${slug}-${Date.now().toString(36)}`;
      const newRefRes = await directGitHubFetch(`${repoPath}/git/refs`, token, {
        method: 'POST',
        body: JSON.stringify({ ref: `refs/heads/${buildBranch}`, sha: commitJson.sha }),
      });
      await parseDirectJson(newRefRes, `Creating branch "${buildBranch}" in ${builderRef.owner}/${builderRef.repo}`);

      const waitSteps = [800, 1200, 1800, 2200];
      let run: { runId?: string; runUrl: string; status: 'queued' | 'building' } = {
        runUrl: `https://github.com/${builderRef.owner}/${builderRef.repo}/actions`,
        status: 'queued',
      };
      for (let i = 0; i < waitSteps.length; i += 1) {
        await new Promise((r) => setTimeout(r, waitSteps[i]));
        run = await directLookupLatestRun(builderRef.owner, builderRef.repo, token, buildBranch);
        if (run.runId) break;
      }

      return {
        ok: true,
        builderRepo: `${builderRef.owner}/${builderRef.repo}`,
        branch: buildBranch,
        filesUploaded: entries.length,
        workflowRunId: run.runId,
        workflowRunUrl: run.runUrl,
        status: run.status,
      };
    },
  );
}

export async function findRunForBranch(
  builderRepo: string,
  branch: string | undefined,
  token: string,
): Promise<{ runId?: string; runUrl?: string; status?: 'queued' | 'building' | 'success' | 'failed' }> {
  const [owner, repo] = builderRepo.split('/');
  if (!owner || !repo) return {};

  const mapRun = (r: { id: number; html_url: string; status: string; conclusion?: string | null }) => ({
    runId: String(r.id),
    runUrl: r.html_url,
    status: (
      r.status === 'in_progress'
        ? 'building'
        : r.status === 'completed'
          ? r.conclusion === 'success'
            ? 'success'
            : 'failed'
          : 'queued'
    ) as 'queued' | 'building' | 'success' | 'failed',
  });

  return tryProxyThenDirect(
    () =>
      fetch(`/api/github/runs/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
        headers: makeProxyHeaders(token, false),
      }),
    async () => {
      const endpoint = branch
        ? `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=5&_t=${Date.now()}`
        : `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?per_page=10&_t=${Date.now()}`;
      const res = await directGitHubFetch(endpoint, token, { cache: 'no-store' });
      if (!res.ok) return {};
      const json = (await res.json()) as {
        workflow_runs?: Array<{ id: number; html_url: string; status: string; conclusion?: string | null; head_branch?: string }>;
      };
      const runs = json.workflow_runs || [];
      if (runs.length === 0) return {};
      const exact = branch ? runs.find((r) => r.head_branch === branch) : runs[0];
      return { runs: (exact ? [exact] : runs).map((r) => ({ id: r.id, htmlUrl: r.html_url, status: r.status, conclusion: r.conclusion ?? null, headBranch: r.head_branch || '' })) };
    },
  ).then((data) => {
    const list = (data as { runs?: Array<{ id: number; htmlUrl: string; status: string; conclusion: string | null; headBranch: string }> }).runs || [];
    if (list.length === 0) return {};
    const picked = (branch ? list.find((r) => r.headBranch === branch) : undefined) || list[0];
    return mapRun({
      id: picked.id,
      html_url: picked.htmlUrl,
      status: picked.status,
      conclusion: picked.conclusion,
    });
  });
}

export function pickMatchingReleaseForRun(
  details: GitHubRunDetails,
): GitHubRunDetails['releases'][number] | undefined {
  const runIdStr = String(details.id);
  const runNum = details.runNumber;
  return details.releases.find((rel) => {
    const hasPackageAsset = rel.assets.some((a) => a.name.endsWith('.apk') || a.name.endsWith('.aab'));
    if (!hasPackageAsset) return false;
    if (rel.body && rel.body.includes(`Run ID: ${runIdStr}`)) return true;
    if (runNum !== undefined && runNum > 0) {
      if (rel.tagName.endsWith(`-${runNum}`)) return true;
      if (rel.name.includes(`(Build #${runNum})`)) return true;
    }
    return false;
  });
}

export async function fetchRunDetails(
  builderRepo: string,
  runId: string,
  token: string,
): Promise<GitHubRunDetails & { mappedStatus: 'queued' | 'building' | 'success' | 'failed' }> {
  const [owner, repo] = builderRepo.split('/');
  return tryProxyThenDirect(
    () =>
      fetch(`/api/github/run/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(runId)}`, {
        headers: makeProxyHeaders(token, false),
      }),
    async () => {
      const [runRes, jobsRes, artRes, relRes] = await Promise.all([
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}`, token, { cache: 'no-store' }),
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/jobs`, token, { cache: 'no-store' }),
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/artifacts`, token, { cache: 'no-store' }),
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=30`, token, { cache: 'no-store' }),
      ]);
      const run = await parseDirectJson<{
        id: number;
        run_number?: number;
        name: string;
        status: string;
        conclusion: string | null;
        html_url: string;
        head_branch: string;
        created_at: string;
        updated_at: string;
      }>(runRes, 'Fetching run');

      const jobsJson = jobsRes.ok ? ((await jobsRes.json()) as { jobs?: GitHubRunDetails['jobs'] }) : { jobs: [] };
      const artJson = artRes.ok
        ? ((await artRes.json()) as {
            artifacts?: Array<{ id: number; name: string; size_in_bytes: number; archive_download_url: string; expired: boolean }>;
          })
        : { artifacts: [] };
      const relJson = relRes.ok
        ? ((await relRes.json()) as Array<{
            id: number;
            tag_name: string;
            name: string;
            body?: string;
            html_url: string;
            assets?: Array<{ id: number; name: string; size: number; browser_download_url: string }>;
          }>)
        : [];

      const mappedStatus: 'queued' | 'building' | 'success' | 'failed' =
        run.status === 'in_progress'
          ? 'building'
          : run.status === 'completed'
            ? run.conclusion === 'success'
              ? 'success'
              : 'failed'
            : 'queued';

      return {
        id: run.id,
        runNumber: run.run_number,
        name: run.name,
        status: run.status,
        mappedStatus,
        conclusion: run.conclusion,
        htmlUrl: run.html_url,
        headBranch: run.head_branch,
        createdAt: run.created_at,
        updatedAt: run.updated_at,
        jobs: jobsJson.jobs || [],
        artifacts: (artJson.artifacts || []).map((a) => ({
          id: a.id,
          name: a.name,
          sizeInBytes: a.size_in_bytes,
          archiveDownloadUrl: a.archive_download_url,
          expired: a.expired,
        })),
        releases: relJson.map((rel) => ({
          id: rel.id,
          tagName: rel.tag_name,
          name: rel.name,
          body: rel.body || '',
          htmlUrl: rel.html_url,
          assets: (rel.assets || []).map((asset) => ({
            id: asset.id,
            name: asset.name,
            size: asset.size,
            browserDownloadUrl: asset.browser_download_url,
          })),
        })),
      };
    },
  );
}

export async function fetchJobLogs(
  builderRepo: string,
  jobId: number,
  token: string,
): Promise<{ logs: string; totalLines: number }> {
  const [owner, repo] = builderRepo.split('/');
  return tryProxyThenDirect(
    () =>
      fetch(`/api/github/job/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${jobId}/logs`, {
        headers: makeProxyHeaders(token, false),
      }),
    async () => {
      const res = await directGitHubFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/jobs/${jobId}/logs`,
        token,
      );
      if (!res.ok) throw new Error(explainGitHubStatus(res.status, '', 'Loading job logs'));
      const fullText = await res.text();
      const lines = fullText.split('\n');
      return { logs: lines.slice(-220).join('\n'), totalLines: lines.length };
    },
  );
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function isSafeHttpsLink(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
