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

async function directResolveDefaultBranch(
  owner: string,
  repo: string,
  requestedBranch: string,
  token: string,
): Promise<string> {
  try {
    const res = await directGitHubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      token,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const meta = (await res.json()) as { default_branch?: string };
      if (meta.default_branch) return meta.default_branch;
    }
  } catch {
    // Fall back to requested branch
  }
  return requestedBranch || 'main';
}

async function directUpsertWorkflow(
  owner: string,
  repo: string,
  branch: string,
  yaml: string,
  token: string,
): Promise<{ ok: boolean; htmlUrl: string; workflowPath: string }> {
  let lastError = 'Failed to install workflow file.';

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let sha: string | undefined;
    const getRes = await directGitHubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${WORKFLOW_FILE_PATH}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (getRes.ok) {
      const existing = (await getRes.json()) as { sha?: string };
      sha = existing.sha;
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
      };
    }

    const text = await putRes.text();
    lastError = explainGitHubStatus(putRes.status, text, 'Installing workflow');
    if (putRes.status === 409 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      continue;
    }
    break;
  }

  throw new Error(lastError);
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
      if (payload.sourceRepoUrl.trim()) {
        const srcRef = parseGitHubRepoUrl(payload.sourceRepoUrl.trim());
        if (!srcRef) throw new Error('Invalid source repository URL.');
        if (`${srcRef.owner}/${srcRef.repo}`.toLowerCase() !== `${builderRef.owner}/${builderRef.repo}`.toLowerCase()) {
          externalSource = `https://github.com/${srcRef.owner}/${srcRef.repo}`;
        }
      }

      const targetBranch = await directResolveDefaultBranch(
        builderRef.owner,
        builderRef.repo,
        payload.builderBranch || 'main',
        token,
      );

      if (payload.autoDeployWorkflow) {
        const yaml = generateUniversalWorkflowYaml({
          ...DEFAULT_WORKFLOW_OPTIONS,
          stackId: (payload.stackId as StackId) || 'auto',
          outputFormat: payload.outputFormat,
          buildMode: payload.buildMode,
          publishToRelease: payload.publishRelease,
          defaultAppName: payload.appName,
          defaultPackageId: sanitizePackageId(payload.packageId),
        });
        await directUpsertWorkflow(builderRef.owner, builderRef.repo, targetBranch, yaml, token);
        await new Promise((r) => setTimeout(r, 2500));
      }

      const dispatchBody = JSON.stringify({
        ref: targetBranch,
        inputs: {
          source_repo: externalSource,
          source_branch: payload.sourceBranch || 'main',
          stack_type: payload.stackId || 'auto',
          output_format: payload.outputFormat,
          build_mode: payload.buildMode,
          app_name: payload.appName,
          package_id: sanitizePackageId(payload.packageId),
          version_name: payload.versionName,
          version_code: String(payload.versionCode),
          publish_release: payload.publishRelease,
        },
      });

      const waitSteps = [2000, 3500, 5000];
      let dRes: Response | null = null;
      let errBody = '';
      for (let attempt = 0; attempt <= waitSteps.length; attempt += 1) {
        dRes = await directGitHubFetch(
          `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/workflows/universal-android-build.yml/dispatches`,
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

      if (!dRes || (!dRes.ok && dRes.status !== 204)) {
        throw new Error(explainGitHubStatus(dRes?.status || 500, errBody, 'Starting workflow build'));
      }

      await new Promise((r) => setTimeout(r, 1500));
      let runId: string | undefined;
      let runUrl = `https://github.com/${builderRef.owner}/${builderRef.repo}/actions`;
      let status: 'queued' | 'building' = 'queued';
      const runsRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/workflows/universal-android-build.yml/runs?per_page=2`,
        token,
      );
      if (runsRes.ok) {
        const runsJson = (await runsRes.json()) as {
          workflow_runs?: Array<{ id: number; html_url: string; status: string }>;
        };
        const latest = runsJson.workflow_runs?.[0];
        if (latest) {
          runId = String(latest.id);
          runUrl = latest.html_url;
          status = latest.status === 'in_progress' ? 'building' : 'queued';
        }
      }

      return {
        ok: true,
        builderRepo: `${builderRef.owner}/${builderRef.repo}`,
        workflowRunId: runId,
        workflowRunUrl: runUrl,
        status,
      };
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
      const files = Object.keys(loaded.files).filter((k) => !loaded.files[k].dir && !k.includes('..'));
      if (files.length === 0) throw new Error('ZIP archive contains no files.');
      if (files.length > 250) {
        throw new Error(`Archive has ${files.length} files. For very large projects on mobile, download the Build Bundle ZIP and push with Git.`);
      }

      const refRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/ref/heads/${encodeURIComponent(meta.builderBranch || 'main')}`,
        token,
      );
      const baseRef = await parseDirectJson<{ object: { sha: string } }>(refRes, 'Locating builder branch');

      const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
      for (const filePath of files) {
        const bytes = await loaded.files[filePath].async('uint8array');
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
        const blobRes = await directGitHubFetch(
          `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/blobs`,
          token,
          { method: 'POST', body: JSON.stringify({ content: btoa(binary), encoding: 'base64' }) },
        );
        const blobJson = await parseDirectJson<{ sha: string }>(blobRes, `Uploading ${filePath}`);
        treeEntries.push({ path: filePath, mode: '100644', type: 'blob', sha: blobJson.sha });
      }

      const yaml = generateUniversalWorkflowYaml({
        ...DEFAULT_WORKFLOW_OPTIONS,
        stackId: (meta.stackId as StackId) || 'auto',
        outputFormat: meta.outputFormat,
        buildMode: meta.buildMode,
        publishToRelease: meta.publishRelease,
        defaultAppName: meta.appName,
        defaultPackageId: sanitizePackageId(meta.packageId),
      });
      const wfRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/blobs`,
        token,
        { method: 'POST', body: JSON.stringify({ content: utf8ToBase64(yaml), encoding: 'base64' }) },
      );
      const wfBlob = await parseDirectJson<{ sha: string }>(wfRes, 'Uploading workflow');
      treeEntries.push({ path: WORKFLOW_FILE_PATH, mode: '100644', type: 'blob', sha: wfBlob.sha });

      const treeRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/trees`,
        token,
        { method: 'POST', body: JSON.stringify({ tree: treeEntries }) },
      );
      const treeJson = await parseDirectJson<{ sha: string }>(treeRes, 'Creating Git tree');

      const commitRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/commits`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            message: `build(${meta.appName}): upload source for HASEEB build`,
            tree: treeJson.sha,
            parents: [baseRef.object.sha],
          }),
        },
      );
      const commitJson = await parseDirectJson<{ sha: string }>(commitRes, 'Creating build commit');

      const slug = meta.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20) || 'app';
      const buildBranch = `build/${slug}-${Date.now().toString(36)}`;
      const newRefRes = await directGitHubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/refs`,
        token,
        { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${buildBranch}`, sha: commitJson.sha }) },
      );
      await parseDirectJson(newRefRes, 'Creating build branch');

      return {
        ok: true,
        builderRepo: `${builderRef.owner}/${builderRef.repo}`,
        branch: buildBranch,
        filesUploaded: files.length,
        workflowRunUrl: `https://github.com/${builderRef.owner}/${builderRef.repo}/actions`,
        status: 'queued',
      };
    },
  );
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
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}`, token),
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/jobs`, token),
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/artifacts`, token),
        directGitHubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=10`, token),
      ]);
      const run = await parseDirectJson<{
        id: number;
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
