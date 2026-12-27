import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import JSZip from 'jszip';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import {
  detectProjectStack,
  parseGitHubRepoUrl,
  sanitizePackageId,
} from './src/shared/stackCatalog';
import {
  DEFAULT_WORKFLOW_OPTIONS,
  generateUniversalWorkflowYaml,
} from './src/shared/workflowGenerator';
import type { StackId } from './src/types/apk';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const GITHUB_API = 'https://api.github.com';
const WORKFLOW_FILE_PATH = '.github/workflows/universal-android-build.yml';

// Allow up to 50MB in-memory ZIP uploads (never written to disk)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 1,
  },
});

app.use(express.json({ limit: '5mb' }));

// Reject path/slug injection for GitHub owner, repo, branch, and IDs
const SAFE_SEGMENT = /^[a-zA-Z0-9._-]+$/;
const SAFE_BRANCH = /^[a-zA-Z0-9._/\-]+$/;
const SAFE_NUMERIC_ID = /^\d+$/;

function getGitHubToken(req: Request): string {
  const headerToken = req.header('x-github-token');
  if (headerToken && headerToken.trim().length > 0 && headerToken.trim().length < 300) {
    return headerToken.trim();
  }
  return (process.env.GITHUB_TOKEN || '').trim();
}

function buildGitHubHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'HASEEB-Studio/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function githubFetch(apiPath: string, token: string, init: RequestInit = {}): Promise<globalThis.Response> {
  // Strict allowlist: always target api.github.com only (prevents SSRF)
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const url = `${GITHUB_API}${cleanPath}`;
  const parsed = new URL(url);
  if (parsed.hostname !== 'api.github.com' || parsed.protocol !== 'https:') {
    throw new Error('Invalid upstream target.');
  }

  return fetch(parsed.toString(), {
    ...init,
    headers: {
      ...buildGitHubHeaders(token),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
}

function sanitizeZipPath(entryPath: string): string | null {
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
    normalized.includes('/dist/') ||
    normalized.includes('/build/intermediates/') ||
    normalized === WORKFLOW_FILE_PATH ||
    normalized === '.haseeb-build.json'
  ) {
    return null;
  }
  return normalized;
}

function mapRunConclusionToStatus(status: string, conclusion: string | null): 'queued' | 'building' | 'success' | 'failed' {
  if (status === 'queued' || status === 'waiting' || status === 'requested' || status === 'pending') {
    return 'queued';
  }
  if (status === 'in_progress') {
    return 'building';
  }
  if (status === 'completed') {
    return conclusion === 'success' ? 'success' : 'failed';
  }
  return 'queued';
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Unexpected server error';
}

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'HASEEB' });
});

// Verify GitHub token & profile
app.post('/api/github/verify', async (req: Request, res: Response) => {
  try {
    const token = getGitHubToken(req);
    if (!token) {
      res.status(400).json({ error: 'GitHub token is required.' });
      return;
    }

    const ghRes = await githubFetch('/user', token);
    if (!ghRes.ok) {
      const detail = await ghRes.text();
      res.status(ghRes.status === 401 ? 401 : 400).json({
        error: ghRes.status === 401 ? 'Invalid or expired GitHub token.' : `GitHub returned ${ghRes.status}: ${detail.slice(0, 160)}`,
      });
      return;
    }

    const user = (await ghRes.json()) as {
      login: string;
      name: string | null;
      avatar_url: string;
      html_url: string;
      public_repos: number;
    };
    const scopesHeader = ghRes.headers.get('x-oauth-scopes') || '';
    const scopes = scopesHeader
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    res.json({
      login: user.login,
      name: user.name,
      avatarUrl: user.avatar_url,
      htmlUrl: user.html_url,
      publicRepos: user.public_repos,
      scopes,
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// List authenticated user's repos
app.get('/api/github/repos', async (req: Request, res: Response) => {
  try {
    const token = getGitHubToken(req);
    if (!token) {
      res.status(401).json({ error: 'Connect your GitHub token first.' });
      return;
    }
    const ghRes = await githubFetch('/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator', token);
    if (!ghRes.ok) {
      res.status(ghRes.status).json({ error: 'Failed to load repositories from GitHub.' });
      return;
    }
    const data = (await ghRes.json()) as Array<{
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
    }>;

    res.json({
      repos: data.map((r) => ({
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
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Auto-detect coding language & framework from a real GitHub repo URL
const detectSchema = z.object({
  repoUrl: z.string().min(3).max(500),
  branch: z.string().max(120).optional(),
});

app.post('/api/github/detect', async (req: Request, res: Response) => {
  try {
    const parsedBody = detectSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Please provide a valid GitHub repository URL.' });
      return;
    }

    const repoRef = parseGitHubRepoUrl(parsedBody.data.repoUrl);
    if (!repoRef) {
      res.status(400).json({ error: 'Only valid github.com repository URLs (or owner/repo) are supported.' });
      return;
    }

    const token = getGitHubToken(req);
    const repoRes = await githubFetch(`/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}`, token);
    if (!repoRes.ok) {
      if (repoRes.status === 404) {
        res.status(404).json({
          error: token
            ? 'Repository not found or your token lacks access.'
            : 'Repository not found or it is private. Connect a GitHub token to scan private repos.',
        });
        return;
      }
      if (repoRes.status === 403) {
        res.status(403).json({
          error: 'GitHub API rate limit reached. Connect a GitHub token in GitHub Setup for higher limits.',
        });
        return;
      }
      res.status(repoRes.status).json({ error: `Failed to read repository (${repoRes.status}).` });
      return;
    }

    const repoMeta = (await repoRes.json()) as {
      default_branch: string;
      name: string;
      full_name: string;
      description: string | null;
      private: boolean;
      html_url: string;
    };

    const branch = parsedBody.data.branch?.trim() || repoRef.branch || repoMeta.default_branch || 'main';
    const treeRes = await githubFetch(
      `/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      token,
    );

    let filePaths: string[] = [];
    if (treeRes.ok) {
      const treeJson = (await treeRes.json()) as { tree?: Array<{ path: string; type: string }> };
      filePaths = (treeJson.tree || []).filter((item) => item.type === 'blob').map((item) => item.path);
    } else {
      // Fallback: top-level contents API
      const contentsRes = await githubFetch(
        `/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/contents?ref=${encodeURIComponent(branch)}`,
        token,
      );
      if (contentsRes.ok) {
        const items = (await contentsRes.json()) as Array<{ path: string; type: string }>;
        filePaths = items.map((item) => (item.type === 'dir' ? `${item.path}/` : item.path));
      }
    }

    // Fetch small manifest/config files for accurate metadata extraction
    const candidateFiles = [
      'package.json',
      'pubspec.yaml',
      'app.json',
      'capacitor.config.json',
      'app/build.gradle',
      'app/build.gradle.kts',
      'android/app/build.gradle',
      'android/app/build.gradle.kts',
      'buildozer.spec',
    ];
    const contentsMap: Record<string, string> = {};
    const presentCandidates = candidateFiles.filter((f) =>
      filePaths.some((p) => p.toLowerCase() === f.toLowerCase()),
    );

    await Promise.all(
      presentCandidates.slice(0, 6).map(async (relPath) => {
        try {
          const fRes = await githubFetch(
            `/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}/contents/${relPath}?ref=${encodeURIComponent(branch)}`,
            token,
          );
          if (!fRes.ok) return;
          const fileJson = (await fRes.json()) as { content?: string; encoding?: string; size?: number };
          if (fileJson.encoding === 'base64' && fileJson.content && (fileJson.size || 0) < 200_000) {
            contentsMap[relPath] = Buffer.from(fileJson.content, 'base64').toString('utf8');
          }
        } catch {
          // Ignore individual optional manifest read errors
        }
      }),
    );

    const detection = detectProjectStack(filePaths, contentsMap, repoMeta.name);
    res.json({
      detection,
      repo: {
        owner: repoRef.owner,
        repo: repoRef.repo,
        fullName: repoMeta.full_name,
        branch,
        private: repoMeta.private,
        description: repoMeta.description,
        htmlUrl: repoMeta.html_url,
      },
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Create a dedicated Builder Repository
const createRepoSchema = z.object({
  name: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-zA-Z0-9._-]+$/),
  isPrivate: z.boolean().optional().default(true),
  description: z.string().max(200).optional(),
});

app.post('/api/github/repo/create', async (req: Request, res: Response) => {
  try {
    const token = getGitHubToken(req);
    if (!token) {
      res.status(401).json({ error: 'Connect your GitHub token first.' });
      return;
    }

    const parsed = createRepoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid repository name. Use letters, numbers, dashes, or underscores.' });
      return;
    }

    const ghRes = await githubFetch('/user/repos', token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: parsed.data.name,
        private: parsed.data.isPrivate,
        description: parsed.data.description || 'Dedicated HASEEB Studio universal Android build runner repository',
        auto_init: true,
      }),
    });

    if (!ghRes.ok) {
      const errJson = (await ghRes.json().catch(() => ({}))) as { message?: string };
      res.status(ghRes.status).json({
        error: errJson.message || `Failed to create repository (${ghRes.status}).`,
      });
      return;
    }

    const created = (await ghRes.json()) as {
      full_name: string;
      owner: { login: string };
      name: string;
      default_branch: string;
      private: boolean;
      html_url: string;
    };

    res.json({
      repo: {
        fullName: created.full_name,
        owner: created.owner.login,
        name: created.name,
        defaultBranch: created.default_branch,
        private: created.private,
        htmlUrl: created.html_url,
      },
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Helper: ensure repo exists, resolve actual default branch, and auto-initialize brand-new empty repos
async function ensureBranchWithCommit(
  owner: string,
  repo: string,
  requestedBranch: string,
  token: string,
): Promise<{ branch: string; commitSha: string }> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const repoRes = await githubFetch(repoPath, token, { cache: 'no-store' });
  if (repoRes.status === 404) {
    throw new Error(
      `Repository "${owner}/${repo}" not found (404). Check the Builder Repository name and ensure your token has 'repo' access.`,
    );
  }
  if (!repoRes.ok) {
    const errJson = (await repoRes.json().catch(() => ({}))) as { message?: string };
    throw new Error(errJson.message || `Could not access ${owner}/${repo} (${repoRes.status}).`);
  }
  const repoMeta = (await repoRes.json()) as { default_branch?: string };
  const preferredBranch = repoMeta.default_branch || requestedBranch || 'main';

  const refRes = await githubFetch(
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

  const branchesRes = await githubFetch(`${repoPath}/branches?per_page=10`, token, { cache: 'no-store' });
  if (branchesRes.ok) {
    const branches = (await branchesRes.json()) as Array<{ name: string; commit: { sha: string } }>;
    if (branches.length > 0 && branches[0].commit?.sha) {
      return { branch: branches[0].name, commitSha: branches[0].commit.sha };
    }
  }

  // Brand-new empty repository (0 commits): auto-initialize README.md
  const initBranch = requestedBranch || preferredBranch || 'main';
  const initRes = await githubFetch(`${repoPath}/contents/README.md`, token, {
    method: 'PUT',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'chore: initialize HASEEB builder repository',
      content: Buffer.from(`# ${repo}\n\nDedicated HASEEB Studio Android APK & AAB builder repository.\n`, 'utf8').toString('base64'),
      branch: initBranch,
    }),
  });
  if (!initRes.ok) {
    const errJson = (await initRes.json().catch(() => ({}))) as { message?: string };
    throw new Error(errJson.message || `Failed initializing empty repo ${owner}/${repo} (${initRes.status}).`);
  }
  const initJson = (await initRes.json()) as { commit?: { sha?: string } };
  if (initJson.commit?.sha) {
    return { branch: initBranch, commitSha: initJson.commit.sha };
  }

  await new Promise((resolve) => setTimeout(resolve, 500));
  const afterRes = await githubFetch(`${repoPath}/git/ref/heads/${encodeURIComponent(initBranch)}`, token, {
    cache: 'no-store',
  });
  if (!afterRes.ok) {
    throw new Error(`Could not locate branch "${initBranch}" in ${owner}/${repo} after initialization.`);
  }
  const afterJson = (await afterRes.json()) as { object: { sha: string } };
  return { branch: initBranch, commitSha: afterJson.object.sha };
}

async function resolveRepoDefaultBranch(
  owner: string,
  repo: string,
  requestedBranch: string,
  token: string,
): Promise<string> {
  const info = await ensureBranchWithCommit(owner, repo, requestedBranch, token);
  return info.branch;
}

// Helper: deploy universal workflow file into a repo branch (skips unchanged YAML to prevent 409/422 lag)
async function upsertWorkflowFile(
  owner: string,
  repo: string,
  branch: string,
  yamlContent: string,
  token: string,
): Promise<{ htmlUrl: string; sha: string; changed: boolean }> {
  let lastError = 'Failed to commit workflow file.';
  const normalizedTarget = yamlContent.replace(/\r\n/g, '\n').trim();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let existingSha: string | undefined;
    const getRes = await githubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${WORKFLOW_FILE_PATH}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (getRes.ok) {
      const existing = (await getRes.json()) as { sha?: string; content?: string; encoding?: string; html_url?: string };
      existingSha = existing.sha;
      if (existing.encoding === 'base64' && existing.content) {
        const decoded = Buffer.from(existing.content.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/\r\n/g, '\n').trim();
        if (decoded === normalizedTarget) {
          return {
            htmlUrl: existing.html_url || `https://github.com/${owner}/${repo}/blob/${branch}/${WORKFLOW_FILE_PATH}`,
            sha: existing.sha || '',
            changed: false,
          };
        }
      }
    }

    const putRes = await githubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${WORKFLOW_FILE_PATH}`,
      token,
      {
        method: 'PUT',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'chore: install HASEEB universal Android build workflow',
          content: Buffer.from(yamlContent, 'utf8').toString('base64'),
          branch,
          ...(existingSha ? { sha: existingSha } : {}),
        }),
      },
    );

    if (putRes.ok) {
      const saved = (await putRes.json()) as { content?: { html_url?: string; sha?: string } };
      return {
        htmlUrl: saved.content?.html_url || `https://github.com/${owner}/${repo}/blob/${branch}/${WORKFLOW_FILE_PATH}`,
        sha: saved.content?.sha || '',
        changed: true,
      };
    }

    const errJson = (await putRes.json().catch(() => ({}))) as { message?: string };
    lastError = errJson.message || `Failed to commit workflow file (${putRes.status}). Ensure your token has repo + workflow scopes.`;

    // On 409 SHA conflict, wait briefly and re-fetch the latest SHA
    if (putRes.status === 409 && attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
      continue;
    }
    break;
  }

  throw new Error(lastError);
}

async function findAndEnableWorkflow(
  owner: string,
  repo: string,
  token: string,
): Promise<{ id?: number }> {
  try {
    const res = await githubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows?per_page=100&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (!res.ok) return {};
    const json = (await res.json()) as { workflows?: Array<{ id: number; path: string; state: string }> };
    const match = (json.workflows || []).find((wf) => wf.path === WORKFLOW_FILE_PATH);
    if (!match) return {};
    if (match.state && match.state.startsWith('disabled')) {
      await githubFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${match.id}/enable`,
        token,
        { method: 'PUT', cache: 'no-store' },
      );
    }
    return { id: match.id };
  } catch {
    return {};
  }
}

async function triggerLinkViaPushBranch(
  owner: string,
  repo: string,
  baseCommitSha: string,
  yamlContent: string,
  triggerConfig: Record<string, string | boolean>,
  appName: string,
  token: string,
): Promise<{ id?: number; html_url: string; status: string }> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const [wfBlobRes, cfgBlobRes] = await Promise.all([
    githubFetch(`${repoPath}/git/blobs`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: Buffer.from(yamlContent, 'utf8').toString('base64'), encoding: 'base64' }),
    }),
    githubFetch(`${repoPath}/git/blobs`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: Buffer.from(JSON.stringify(triggerConfig, null, 2), 'utf8').toString('base64'), encoding: 'base64' }),
    }),
  ]);
  if (!wfBlobRes.ok || !cfgBlobRes.ok) {
    throw new Error('Failed uploading build trigger files.');
  }
  const wfBlob = (await wfBlobRes.json()) as { sha: string };
  const cfgBlob = (await cfgBlobRes.json()) as { sha: string };

  const treeRes = await githubFetch(`${repoPath}/git/trees`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      base_tree: baseCommitSha,
      tree: [
        { path: WORKFLOW_FILE_PATH, mode: '100644', type: 'blob', sha: wfBlob.sha },
        { path: '.haseeb-build.json', mode: '100644', type: 'blob', sha: cfgBlob.sha },
      ],
    }),
  });
  if (!treeRes.ok) throw new Error(`Failed creating trigger tree (${treeRes.status}).`);
  const treeJson = (await treeRes.json()) as { sha: string };

  const commitRes = await githubFetch(`${repoPath}/git/commits`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `build(${appName}): trigger HASEEB universal build`,
      tree: treeJson.sha,
      parents: [baseCommitSha],
    }),
  });
  if (!commitRes.ok) throw new Error(`Failed creating trigger commit (${commitRes.status}).`);
  const commitJson = (await commitRes.json()) as { sha: string };

  const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'app';
  const buildBranch = `build/link-${slug}-${Date.now().toString(36)}`;
  const refRes = await githubFetch(`${repoPath}/git/refs`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: `refs/heads/${buildBranch}`, sha: commitJson.sha }),
  });
  if (!refRes.ok) throw new Error(`Failed creating build branch "${buildBranch}" (${refRes.status}).`);

  const waitSteps = [800, 1400];
  for (let i = 0; i < waitSteps.length; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, waitSteps[i]));
    const runsRes = await githubFetch(
      `${repoPath}/actions/runs?branch=${encodeURIComponent(buildBranch)}&per_page=2&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (runsRes.ok) {
      const runsData = (await runsRes.json()) as {
        workflow_runs?: Array<{ id: number; html_url: string; status: string }>;
      };
      const latest = runsData.workflow_runs?.[0];
      if (latest) return latest;
    }
  }
  return { html_url: `https://github.com/${owner}/${repo}/actions`, status: 'queued' };
}

// Deploy workflow YAML to builder repo
const deployWorkflowSchema = z.object({
  builderRepo: z.string().min(3).max(200),
  branch: z.string().max(120).optional().default('main'),
  yaml: z.string().min(100).max(100_000),
});

app.post('/api/github/workflow/deploy', async (req: Request, res: Response) => {
  try {
    const token = getGitHubToken(req);
    if (!token) {
      res.status(401).json({ error: 'Connect your GitHub token first.' });
      return;
    }

    const parsed = deployWorkflowSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid workflow deployment payload.' });
      return;
    }

    const ref = parseGitHubRepoUrl(parsed.data.builderRepo);
    if (!ref) {
      res.status(400).json({ error: 'Invalid builder repository (expected owner/repo).' });
      return;
    }

    const targetBranch = await resolveRepoDefaultBranch(ref.owner, ref.repo, parsed.data.branch || 'main', token);
    const result = await upsertWorkflowFile(ref.owner, ref.repo, targetBranch, parsed.data.yaml, token);
    res.json({ ok: true, ...result, workflowPath: WORKFLOW_FILE_PATH });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Trigger workflow_dispatch build from a GitHub repo link
const dispatchSchema = z.object({
  builderRepo: z.string().min(3).max(200),
  builderBranch: z.string().max(120).optional().default('main'),
  sourceRepoUrl: z.string().max(500).optional().default(''),
  sourceBranch: z.string().max(120).optional().default('main'),
  stackId: z.string().max(60).default('auto'),
  outputFormat: z.enum(['apk', 'aab', 'both']).default('both'),
  buildMode: z.enum(['debug', 'release']).default('release'),
  appName: z.string().min(1).max(100),
  packageId: z.string().min(1).max(160),
  versionName: z.string().min(1).max(40).default('1.0.0'),
  versionCode: z.number().int().min(1).max(999999).default(1),
  publishRelease: z.boolean().default(true),
  autoDeployWorkflow: z.boolean().default(true),
});

app.post('/api/github/dispatch', async (req: Request, res: Response) => {
  try {
    const token = getGitHubToken(req);
    if (!token) {
      res.status(401).json({ error: 'Connect your GitHub token in GitHub Setup first.' });
      return;
    }

    const parsed = dispatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid build parameters.' });
      return;
    }

    const d = parsed.data;
    const builderRef = parseGitHubRepoUrl(d.builderRepo);
    if (!builderRef) {
      res.status(400).json({ error: 'Builder repository must be a valid owner/repo or github.com URL.' });
      return;
    }

    let externalSource = '';
    let srcRef: { owner: string; repo: string; branch?: string } | null = null;
    if (d.sourceRepoUrl.trim()) {
      srcRef = parseGitHubRepoUrl(d.sourceRepoUrl.trim());
      if (!srcRef) {
        res.status(400).json({ error: 'Source repository must be a valid github.com URL or owner/repo.' });
        return;
      }
      if (`${srcRef.owner}/${srcRef.repo}`.toLowerCase() !== `${builderRef.owner}/${builderRef.repo}`.toLowerCase()) {
        externalSource = `https://github.com/${srcRef.owner}/${srcRef.repo}`;
      }
    }

    if (!SAFE_BRANCH.test(d.builderBranch)) {
      res.status(400).json({ error: 'Invalid builder branch name.' });
      return;
    }

    const { branch: targetBranch, commitSha } = await ensureBranchWithCommit(
      builderRef.owner,
      builderRef.repo,
      d.builderBranch,
      token,
    );

    const safePkg = sanitizePackageId(d.packageId);
    const workflowYaml = generateUniversalWorkflowYaml({
      ...DEFAULT_WORKFLOW_OPTIONS,
      stackId: (d.stackId as StackId) || 'auto',
      outputFormat: d.outputFormat,
      buildMode: d.buildMode,
      publishToRelease: d.publishRelease,
      defaultAppName: d.appName,
      defaultPackageId: safePkg,
    });

    // Verify external source repo BEFORE starting Actions (catches typos like Haseeb vs Haseebb and private repos!)
    let resolvedSourceBranch = externalSource ? d.sourceBranch || 'main' : d.sourceBranch || targetBranch;
    if (externalSource && srcRef) {
      const srcMetaRes = await githubFetch(
        `/repos/${encodeURIComponent(srcRef.owner)}/${encodeURIComponent(srcRef.repo)}`,
        token,
        { cache: 'no-store' },
      );
      if (srcMetaRes.status === 404) {
        res.status(404).json({
          error: `Source repository "${srcRef.owner}/${srcRef.repo}" was not found (404). Check the exact repository name and token access.`,
        });
        return;
      }
      if (srcMetaRes.ok) {
        const srcMeta = (await srcMetaRes.json()) as {
          private: boolean;
          default_branch?: string;
        };
        resolvedSourceBranch = srcRef.branch || d.sourceBranch || srcMeta.default_branch || 'main';
        // Confirm branch exists, else fall back to default_branch
        const srcBranchRes = await githubFetch(
          `/repos/${encodeURIComponent(srcRef.owner)}/${encodeURIComponent(srcRef.repo)}/branches/${encodeURIComponent(resolvedSourceBranch)}`,
          token,
          { cache: 'no-store' },
        );
        if (!srcBranchRes.ok && srcMeta.default_branch) {
          resolvedSourceBranch = srcMeta.default_branch;
        }

        // Private external repo: auto-check if builder has SOURCE_REPO_TOKEN/GH_PAT; if not, mirror zipball automatically!
        if (srcMeta.private) {
          let hasSourceSecret = false;
          const secretsRes = await githubFetch(
            `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/secrets`,
            token,
            { cache: 'no-store' },
          );
          if (secretsRes.ok) {
            const secretsJson = (await secretsRes.json()) as {
              secrets?: Array<{ name: string }>;
            };
            hasSourceSecret = (secretsJson.secrets || []).some(
              (s) => s.name === 'SOURCE_REPO_TOKEN' || s.name === 'GH_PAT',
            );
          }

          if (!hasSourceSecret) {
            const zipRes = await githubFetch(
              `/repos/${encodeURIComponent(srcRef.owner)}/${encodeURIComponent(srcRef.repo)}/zipball/${encodeURIComponent(resolvedSourceBranch)}`,
              token,
              { redirect: 'follow' },
            );
            if (!zipRes.ok) {
              res.status(403).json({
                error: `"${srcRef.owner}/${srcRef.repo}" is a Private repo and could not be mirrored (${zipRes.status}). Make it Public, set Builder Repo to "${srcRef.owner}/${srcRef.repo}", add a SOURCE_REPO_TOKEN secret, or upload it as a ZIP.`,
              });
              return;
            }
            const zipBuf = Buffer.from(await zipRes.arrayBuffer());
            const loaded = await JSZip.loadAsync(zipBuf);
            const rawFiles = Object.keys(loaded.files).filter((k) => !loaded.files[k].dir);
            // Strip GitHub zipball root folder (e.g. owner-repo-sha/)
            const entries = rawFiles
              .map((orig) => {
                const slash = orig.indexOf('/');
                const stripped = slash >= 0 ? orig.slice(slash + 1) : orig;
                return { original: orig, clean: sanitizeZipPath(stripped) };
              })
              .filter((e): e is { original: string; clean: string } => e.clean !== null);

            if (entries.length === 0) {
              res.status(400).json({ error: `Private repository "${srcRef.owner}/${srcRef.repo}" has no buildable source files.` });
              return;
            }
            if (entries.length > 350) {
              res.status(400).json({
                error: `Private repository "${srcRef.owner}/${srcRef.repo}" has ${entries.length} files (auto-sync supports up to 350). Set Builder Repo to "${srcRef.owner}/${srcRef.repo}" itself, make it Public, or add a SOURCE_REPO_TOKEN secret.`,
              });
              return;
            }

            const repoPath = `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}`;
            const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
            const batchSize = 12;
            for (let i = 0; i < entries.length; i += batchSize) {
              const slice = entries.slice(i, i + batchSize);
              const blobs = await Promise.all(
                slice.map(async ({ original, clean }) => {
                  const buf = await loaded.files[original].async('nodebuffer');
                  const bRes = await githubFetch(`${repoPath}/git/blobs`, token, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
                  });
                  if (!bRes.ok) throw new Error(`Failed syncing ${clean} (${bRes.status}).`);
                  const bJson = (await bRes.json()) as { sha: string };
                  return { path: clean, mode: '100644' as const, type: 'blob' as const, sha: bJson.sha };
                }),
              );
              treeEntries.push(...blobs);
            }

            const [wfBlobRes, cfgBlobRes] = await Promise.all([
              githubFetch(`${repoPath}/git/blobs`, token, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: Buffer.from(workflowYaml, 'utf8').toString('base64'), encoding: 'base64' }),
              }),
              githubFetch(`${repoPath}/git/blobs`, token, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  content: Buffer.from(
                    JSON.stringify(
                      {
                        source_repo: '',
                        source_branch: '',
                        stack_type: d.stackId || 'auto',
                        output_format: d.outputFormat,
                        build_mode: d.buildMode,
                        app_name: d.appName,
                        package_id: safePkg,
                        version_name: d.versionName,
                        version_code: String(d.versionCode),
                        publish_release: String(d.publishRelease),
                      },
                      null,
                      2,
                    ),
                    'utf8',
                  ).toString('base64'),
                  encoding: 'base64',
                }),
              }),
            ]);
            if (!wfBlobRes.ok || !cfgBlobRes.ok) throw new Error('Failed uploading workflow metadata for private repo build.');
            const wfBlob = (await wfBlobRes.json()) as { sha: string };
            const cfgBlob = (await cfgBlobRes.json()) as { sha: string };
            treeEntries.push({ path: WORKFLOW_FILE_PATH, mode: '100644', type: 'blob', sha: wfBlob.sha });
            treeEntries.push({ path: '.haseeb-build.json', mode: '100644', type: 'blob', sha: cfgBlob.sha });

            const treeRes = await githubFetch(`${repoPath}/git/trees`, token, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tree: treeEntries }),
            });
            if (!treeRes.ok) throw new Error(`Failed creating private build tree (${treeRes.status}).`);
            const treeJson = (await treeRes.json()) as { sha: string };

            const commitRes = await githubFetch(`${repoPath}/git/commits`, token, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                message: `build(${d.appName}): sync private repo ${srcRef.owner}/${srcRef.repo}`,
                tree: treeJson.sha,
                parents: [commitSha],
              }),
            });
            if (!commitRes.ok) throw new Error(`Failed creating private build commit (${commitRes.status}).`);
            const commitJson = (await commitRes.json()) as { sha: string };

            const slug = d.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'app';
            const buildBranch = `build/priv-${slug}-${Date.now().toString(36)}`;
            const refRes = await githubFetch(`${repoPath}/git/refs`, token, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ref: `refs/heads/${buildBranch}`, sha: commitJson.sha }),
            });
            if (!refRes.ok) throw new Error(`Failed creating build branch "${buildBranch}" (${refRes.status}).`);

            await new Promise((resolve) => setTimeout(resolve, 2200));
            let latestRun: { id: number; html_url: string; status: string } | undefined;
            const runsRes = await githubFetch(
              `${repoPath}/actions/runs?branch=${encodeURIComponent(buildBranch)}&per_page=2&_t=${Date.now()}`,
              token,
              { cache: 'no-store' },
            );
            if (runsRes.ok) {
              const runsData = (await runsRes.json()) as {
                workflow_runs?: Array<{ id: number; html_url: string; status: string }>;
              };
              latestRun = runsData.workflow_runs?.[0];
            }

            res.json({
              ok: true,
              builderRepo: `${builderRef.owner}/${builderRef.repo}`,
              workflowRunId: latestRun ? String(latestRun.id) : undefined,
              workflowRunUrl: latestRun?.html_url || `https://github.com/${builderRef.owner}/${builderRef.repo}/actions`,
              status: latestRun?.status === 'in_progress' ? 'building' : 'queued',
            });
            return;
          }
        }
      }
    }

    if (d.autoDeployWorkflow) {
      const upsertRes = await upsertWorkflowFile(builderRef.owner, builderRef.repo, targetBranch, workflowYaml, token);
      if (upsertRes.changed) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
    }

    const triggerInputs = {
      source_repo: externalSource,
      source_branch: resolvedSourceBranch,
      stack_type: d.stackId || 'auto',
      output_format: d.outputFormat,
      build_mode: d.buildMode,
      app_name: d.appName,
      package_id: safePkg,
      version_name: d.versionName,
      version_code: String(d.versionCode),
      publish_release: String(d.publishRelease),
    };

    const wfMeta = await findAndEnableWorkflow(builderRef.owner, builderRef.repo, token);
    const dispatchTarget = wfMeta.id ? String(wfMeta.id) : 'universal-android-build.yml';
    const dispatchBody = JSON.stringify({
      ref: targetBranch,
      inputs: triggerInputs,
    });

    // Retry dispatch when GitHub is still indexing a newly-committed workflow file
    let dispatchRes: globalThis.Response | null = null;
    let dispatchErrText = '';
    const waitSteps = [1800, 3000];
    for (let attempt = 0; attempt <= waitSteps.length; attempt += 1) {
      dispatchRes = await githubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/workflows/${encodeURIComponent(dispatchTarget)}/dispatches`,
        token,
        {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: dispatchBody,
        },
      );
      if (dispatchRes.ok || dispatchRes.status === 204) break;
      const errJson = (await dispatchRes.json().catch(() => ({}))) as { message?: string };
      dispatchErrText = errJson.message || `Failed to dispatch GitHub Actions workflow (${dispatchRes.status}).`;
      const isIndexingLag =
        (dispatchRes.status === 422 && dispatchErrText.toLowerCase().includes('workflow_dispatch')) ||
        dispatchRes.status === 404;
      if (isIndexingLag && attempt < waitSteps.length) {
        await new Promise((resolve) => setTimeout(resolve, waitSteps[attempt]));
        continue;
      }
      break;
    }

    if (!dispatchRes || (!dispatchRes.ok && dispatchRes.status !== 204)) {
      const isTriggerError =
        dispatchRes &&
        ((dispatchRes.status === 422 && dispatchErrText.toLowerCase().includes('workflow_dispatch')) ||
          dispatchRes.status === 404);
      if (isTriggerError) {
        const latestBase = await ensureBranchWithCommit(builderRef.owner, builderRef.repo, targetBranch, token);
        const fallbackRun = await triggerLinkViaPushBranch(
          builderRef.owner,
          builderRef.repo,
          latestBase.commitSha || commitSha,
          workflowYaml,
          triggerInputs,
          d.appName,
          token,
        );
        res.json({
          ok: true,
          builderRepo: `${builderRef.owner}/${builderRef.repo}`,
          workflowRunId: fallbackRun.id ? String(fallbackRun.id) : undefined,
          workflowRunUrl: fallbackRun.html_url,
          status: fallbackRun.status === 'in_progress' ? 'building' : 'queued',
        });
        return;
      }

      res.status(dispatchRes?.status || 500).json({
        error: dispatchErrText || `Failed to dispatch GitHub Actions workflow on ${builderRef.owner}/${builderRef.repo} (${targetBranch}).`,
      });
      return;
    }

    // Best-effort lookup of the newly queued run ID
    await new Promise((resolve) => setTimeout(resolve, 1800));
    let latestRun: { id: number; html_url: string; status: string } | undefined;
    const runsRes = await githubFetch(
      `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/workflows/universal-android-build.yml/runs?per_page=3&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (runsRes.ok) {
      const runsData = (await runsRes.json()) as {
        workflow_runs?: Array<{ id: number; html_url: string; status: string }>;
      };
      latestRun = runsData.workflow_runs?.[0];
    }

    res.json({
      ok: true,
      builderRepo: `${builderRef.owner}/${builderRef.repo}`,
      workflowRunId: latestRun ? String(latestRun.id) : undefined,
      workflowRunUrl: latestRun?.html_url || `https://github.com/${builderRef.owner}/${builderRef.repo}/actions`,
      status: latestRun?.status === 'in_progress' ? 'building' : 'queued',
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Upload local ZIP source (from Mobile / PC storage) -> create build branch -> commit files via Git Trees API -> trigger workflow
app.post('/api/github/upload-and-build', upload.single('archive'), async (req: Request, res: Response) => {
  try {
    const token = getGitHubToken(req);
    if (!token) {
      res.status(401).json({ error: 'Connect your GitHub token in GitHub Setup first.' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Please attach a ZIP archive of your project source.' });
      return;
    }

    const metaSchema = z.object({
      builderRepo: z.string().min(3).max(200),
      builderBranch: z.string().max(120).optional().default('main'),
      appName: z.string().min(1).max(100),
      packageId: z.string().min(1).max(160),
      versionName: z.string().min(1).max(40).default('1.0.0'),
      versionCode: z.coerce.number().int().min(1).max(999999).default(1),
      stackId: z.string().max(60).default('auto'),
      outputFormat: z.enum(['apk', 'aab', 'both']).default('both'),
      buildMode: z.enum(['debug', 'release']).default('release'),
      publishRelease: z.union([z.boolean(), z.string()]).transform((v) => v === true || v === 'true'),
    });

    const parsed = metaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload build metadata.' });
      return;
    }
    const d = parsed.data;
    const builderRef = parseGitHubRepoUrl(d.builderRepo);
    if (!builderRef) {
      res.status(400).json({ error: 'Builder repository must be a valid owner/repo.' });
      return;
    }

    const zip = await JSZip.loadAsync(req.file.buffer);
    const entries = Object.keys(zip.files)
      .map((name) => ({ original: name, clean: sanitizeZipPath(name) }))
      .filter((e): e is { original: string; clean: string } => e.clean !== null && !zip.files[e.original].dir);

    if (entries.length === 0) {
      res.status(400).json({ error: 'ZIP archive contains no usable source files.' });
      return;
    }

    if (entries.length > 350) {
      res.status(400).json({
        error: `Archive has ${entries.length} source files (direct browser push supports up to 350 files). Use "Download Build Bundle" to push with Git locally.`,
      });
      return;
    }

    // Resolve actual default branch (and auto-init empty repo if 0 commits)
    const { commitSha: parentCommitSha } = await ensureBranchWithCommit(
      builderRef.owner,
      builderRef.repo,
      d.builderBranch,
      token,
    );

    // Create workflow blob concurrently alongside source file batches
    const workflowYaml = generateUniversalWorkflowYaml({
      ...DEFAULT_WORKFLOW_OPTIONS,
      stackId: (d.stackId as StackId) || 'auto',
      outputFormat: d.outputFormat,
      buildMode: d.buildMode,
      publishToRelease: d.publishRelease,
      defaultAppName: d.appName,
      defaultPackageId: sanitizePackageId(d.packageId),
    });

    const wfBlobPromise = (async () => {
      const wfBlobRes = await githubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/blobs`,
        token,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: Buffer.from(workflowYaml, 'utf8').toString('base64'),
            encoding: 'base64',
          }),
        },
      );
      if (!wfBlobRes.ok) {
        throw new Error('Failed to upload universal workflow definition.');
      }
      const wfBlob = (await wfBlobRes.json()) as { sha: string };
      return {
        path: WORKFLOW_FILE_PATH,
        mode: '100644' as const,
        type: 'blob' as const,
        sha: wfBlob.sha,
      };
    })();

    const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
    const batchSize = 16;

    for (let i = 0; i < entries.length; i += batchSize) {
      const slice = entries.slice(i, i + batchSize);
      const createdBlobs = await Promise.all(
        slice.map(async ({ original, clean }) => {
          const contentBuf = await zip.files[original].async('nodebuffer');
          const blobRes = await githubFetch(
            `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/blobs`,
            token,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                content: contentBuf.toString('base64'),
                encoding: 'base64',
              }),
            },
          );
          if (!blobRes.ok) {
            throw new Error(`Failed uploading ${clean} to GitHub (${blobRes.status}).`);
          }
          const blobJson = (await blobRes.json()) as { sha: string };
          return { path: clean, mode: '100644' as const, type: 'blob' as const, sha: blobJson.sha };
        }),
      );
      treeEntries.push(...createdBlobs);
    }

    treeEntries.push(await wfBlobPromise);

    // Create fresh tree (no base_tree so uploaded project is completely isolated!)
    const treeRes = await githubFetch(
      `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/trees`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tree: treeEntries }),
      },
    );
    if (!treeRes.ok) {
      throw new Error(`Failed to create Git tree (${treeRes.status}).`);
    }
    const treeJson = (await treeRes.json()) as { sha: string };

    const commitRes = await githubFetch(
      `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/commits`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `build(${d.appName}): upload source for HASEEB ${d.outputFormat.toUpperCase()} build`,
          tree: treeJson.sha,
          parents: [parentCommitSha],
        }),
      },
    );
    if (!commitRes.ok) {
      throw new Error(`Failed to create build commit (${commitRes.status}).`);
    }
    const commitJson = (await commitRes.json()) as { sha: string };

    const slug = d.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'app';
    const buildBranch = `build/${slug}-${Date.now().toString(36)}`;

    const refRes = await githubFetch(
      `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/refs`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: `refs/heads/${buildBranch}`,
          sha: commitJson.sha,
        }),
      },
    );
    if (!refRes.ok) {
      throw new Error(`Failed to create build branch (${refRes.status}).`);
    }

    // Poll quickly so push trigger registers the workflow run ID right away
    const waitSteps = [800, 1200, 1800, 2200];
    let latestRun: { id: number; html_url: string; status: string } | undefined;
    for (let i = 0; i < waitSteps.length; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, waitSteps[i]));
      const runsRes = await githubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/runs?branch=${encodeURIComponent(buildBranch)}&per_page=2&_t=${Date.now()}`,
        token,
        { cache: 'no-store' },
      );
      if (runsRes.ok) {
        const runsData = (await runsRes.json()) as {
          workflow_runs?: Array<{ id: number; html_url: string; status: string }>;
        };
        latestRun = runsData.workflow_runs?.[0];
        if (latestRun) break;
      }
    }

    res.json({
      ok: true,
      builderRepo: `${builderRef.owner}/${builderRef.repo}`,
      branch: buildBranch,
      filesUploaded: entries.length,
      workflowRunId: latestRun ? String(latestRun.id) : undefined,
      workflowRunUrl: latestRun?.html_url || `https://github.com/${builderRef.owner}/${builderRef.repo}/actions`,
      status: latestRun?.status === 'in_progress' ? 'building' : 'queued',
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// List recent workflow runs for a builder repo
app.get('/api/github/runs/:owner/:repo', async (req: Request, res: Response) => {
  try {
    const owner = String(req.params.owner || '');
    const repo = String(req.params.repo || '');
    if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo)) {
      res.status(400).json({ error: 'Invalid repository path.' });
      return;
    }
    const token = getGitHubToken(req);
    const ghRes = await githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?per_page=20`, token);
    if (!ghRes.ok) {
      res.status(ghRes.status).json({ error: 'Could not fetch workflow runs.' });
      return;
    }
    const data = (await ghRes.json()) as {
      workflow_runs?: Array<{
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        html_url: string;
        head_branch: string;
        created_at: string;
        updated_at: string;
      }>;
    };

    res.json({
      runs: (data.workflow_runs || []).map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        mappedStatus: mapRunConclusionToStatus(r.status, r.conclusion),
        conclusion: r.conclusion,
        htmlUrl: r.html_url,
        headBranch: r.head_branch,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Fetch detailed workflow run status, steps, artifacts, and matching releases
app.get('/api/github/run/:owner/:repo/:runId', async (req: Request, res: Response) => {
  try {
    const owner = String(req.params.owner || '');
    const repo = String(req.params.repo || '');
    const runId = String(req.params.runId || '');
    if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo) || !SAFE_NUMERIC_ID.test(runId)) {
      res.status(400).json({ error: 'Invalid workflow run parameters.' });
      return;
    }

    const token = getGitHubToken(req);
    const [runRes, jobsRes, artRes, relRes] = await Promise.all([
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}`, token, { cache: 'no-store' }),
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/jobs`, token, { cache: 'no-store' }),
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/artifacts`, token, { cache: 'no-store' }),
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=30`, token, { cache: 'no-store' }),
    ]);

    if (!runRes.ok) {
      res.status(runRes.status).json({ error: 'Failed to load workflow run details.' });
      return;
    }

    const run = (await runRes.json()) as {
      id: number;
      run_number?: number;
      name: string;
      status: string;
      conclusion: string | null;
      html_url: string;
      head_branch: string;
      created_at: string;
      updated_at: string;
    };

    const jobsJson = jobsRes.ok
      ? ((await jobsRes.json()) as {
          jobs?: Array<{
            id: number;
            name: string;
            status: string;
            conclusion: string | null;
            steps?: Array<{ name: string; status: string; conclusion: string | null; number: number }>;
          }>;
        })
      : { jobs: [] };

    const artJson = artRes.ok
      ? ((await artRes.json()) as {
          artifacts?: Array<{
            id: number;
            name: string;
            size_in_bytes: number;
            archive_download_url: string;
            expired: boolean;
          }>;
        })
      : { artifacts: [] };

    const relJson = relRes.ok
      ? ((await relRes.json()) as Array<{
          id: number;
          tag_name: string;
          name: string;
          body?: string;
          html_url: string;
          assets?: Array<{
            id: number;
            name: string;
            size: number;
            browser_download_url: string;
          }>;
        }>)
      : [];

    res.json({
      id: run.id,
      runNumber: run.run_number,
      name: run.name,
      status: run.status,
      mappedStatus: mapRunConclusionToStatus(run.status, run.conclusion),
      conclusion: run.conclusion,
      htmlUrl: run.html_url,
      headBranch: run.head_branch,
      createdAt: run.created_at,
      updatedAt: run.updated_at,
      jobs: (jobsJson.jobs || []).map((j) => ({
        id: j.id,
        name: j.name,
        status: j.status,
        conclusion: j.conclusion,
        steps: j.steps || [],
      })),
      artifacts: (artJson.artifacts || []).map((a) => ({
        id: a.id,
        name: a.name,
        sizeInBytes: a.size_in_bytes,
        archiveDownloadUrl: a.archive_download_url,
        expired: a.expired,
      })),
      releases: (relJson || []).map((rel) => ({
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
    });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Fetch latest plain-text log tail for a workflow job
app.get('/api/github/job/:owner/:repo/:jobId/logs', async (req: Request, res: Response) => {
  try {
    const owner = String(req.params.owner || '');
    const repo = String(req.params.repo || '');
    const jobId = String(req.params.jobId || '');
    if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo) || !SAFE_NUMERIC_ID.test(jobId)) {
      res.status(400).json({ error: 'Invalid job parameters.' });
      return;
    }

    const token = getGitHubToken(req);
    const ghRes = await githubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/jobs/${jobId}/logs`,
      token,
    );
    if (!ghRes.ok) {
      res.status(ghRes.status).json({ error: 'Logs are unavailable for this job yet.' });
      return;
    }

    const fullText = await ghRes.text();
    const lines = fullText.split('\n');
    const tail = lines.slice(-220).join('\n');
    res.json({ logs: tail, totalLines: lines.length });
  } catch (err) {
    res.status(500).json({ error: errorMessage(err) });
  }
});

// Vite dev middleware vs static production bundle
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, fs.existsSync(path.resolve(__dirname, 'index.html')) ? '.' : '../dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HASEEB server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HASEEB server:', err);
  process.exit(1);
});
