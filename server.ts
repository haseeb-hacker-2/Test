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
    normalized.includes('/build/intermediates/')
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

// Helper: resolve the repository's actual default branch (prevents 422 when main vs master differs)
async function resolveRepoDefaultBranch(
  owner: string,
  repo: string,
  requestedBranch: string,
  token: string,
): Promise<string> {
  try {
    const repoRes = await githubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      token,
      { cache: 'no-store' },
    );
    if (repoRes.ok) {
      const meta = (await repoRes.json()) as { default_branch?: string };
      if (meta.default_branch) return meta.default_branch;
    }
  } catch {
    // Fall back to requested branch
  }
  return requestedBranch || 'main';
}

// Helper: deploy universal workflow file into a repo branch with cache-busting & 409 SHA retry
async function upsertWorkflowFile(
  owner: string,
  repo: string,
  branch: string,
  yamlContent: string,
  token: string,
): Promise<{ htmlUrl: string; sha: string }> {
  let lastError = 'Failed to commit workflow file.';

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let existingSha: string | undefined;
    const getRes = await githubFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${WORKFLOW_FILE_PATH}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`,
      token,
      { cache: 'no-store' },
    );
    if (getRes.ok) {
      const existing = (await getRes.json()) as { sha?: string };
      existingSha = existing.sha;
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
    if (d.sourceRepoUrl.trim()) {
      const srcRef = parseGitHubRepoUrl(d.sourceRepoUrl.trim());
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

    const targetBranch = await resolveRepoDefaultBranch(builderRef.owner, builderRef.repo, d.builderBranch, token);

    if (d.autoDeployWorkflow) {
      const yaml = generateUniversalWorkflowYaml({
        ...DEFAULT_WORKFLOW_OPTIONS,
        stackId: (d.stackId as StackId) || 'auto',
        outputFormat: d.outputFormat,
        buildMode: d.buildMode,
        publishToRelease: d.publishRelease,
        defaultAppName: d.appName,
        defaultPackageId: sanitizePackageId(d.packageId),
      });
      await upsertWorkflowFile(builderRef.owner, builderRef.repo, targetBranch, yaml, token);
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }

    const dispatchBody = JSON.stringify({
      ref: targetBranch,
      inputs: {
        source_repo: externalSource,
        source_branch: d.sourceBranch || 'main',
        stack_type: d.stackId || 'auto',
        output_format: d.outputFormat,
        build_mode: d.buildMode,
        app_name: d.appName,
        package_id: sanitizePackageId(d.packageId),
        version_name: d.versionName,
        version_code: String(d.versionCode),
        publish_release: d.publishRelease,
      },
    });

    // Retry dispatch when GitHub is still indexing a newly-committed workflow file
    let dispatchRes: globalThis.Response | null = null;
    let dispatchErrText = '';
    const waitSteps = [2000, 3500, 5000];
    for (let attempt = 0; attempt <= waitSteps.length; attempt += 1) {
      dispatchRes = await githubFetch(
        `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/workflows/universal-android-build.yml/dispatches`,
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
      res.status(dispatchRes?.status || 500).json({
        error:
          dispatchErrText.toLowerCase().includes('workflow_dispatch')
            ? `GitHub is still indexing the workflow on branch "${targetBranch}". Wait 5 seconds and tap Build again.`
            : dispatchErrText || 'Failed to dispatch GitHub Actions workflow.',
      });
      return;
    }

    // Best-effort lookup of the newly queued run ID
    await new Promise((resolve) => setTimeout(resolve, 1800));
    let latestRun: { id: number; html_url: string; status: string } | undefined;
    const runsRes = await githubFetch(
      `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/workflows/universal-android-build.yml/runs?per_page=3`,
      token,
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

    // Fetch base branch ref SHA
    const baseRefRes = await githubFetch(
      `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/git/ref/heads/${encodeURIComponent(d.builderBranch)}`,
      token,
    );
    if (!baseRefRes.ok) {
      res.status(baseRefRes.status).json({ error: `Could not locate branch '${d.builderBranch}' in ${builderRef.owner}/${builderRef.repo}.` });
      return;
    }
    const baseRefJson = (await baseRefRes.json()) as { object: { sha: string } };
    const parentCommitSha = baseRefJson.object.sha;

    // Create blobs in small concurrent batches
    const treeEntries: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];
    const batchSize = 12;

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

    // Add universal workflow file inside the uploaded build branch
    const workflowYaml = generateUniversalWorkflowYaml({
      ...DEFAULT_WORKFLOW_OPTIONS,
      stackId: (d.stackId as StackId) || 'auto',
      outputFormat: d.outputFormat,
      buildMode: d.buildMode,
      publishToRelease: d.publishRelease,
      defaultAppName: d.appName,
      defaultPackageId: sanitizePackageId(d.packageId),
    });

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
    treeEntries.push({
      path: WORKFLOW_FILE_PATH,
      mode: '100644',
      type: 'blob',
      sha: wfBlob.sha,
    });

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

    // Brief wait so push trigger starts
    await new Promise((resolve) => setTimeout(resolve, 1800));
    let latestRun: { id: number; html_url: string; status: string } | undefined;
    const runsRes = await githubFetch(
      `/repos/${encodeURIComponent(builderRef.owner)}/${encodeURIComponent(builderRef.repo)}/actions/runs?branch=${encodeURIComponent(buildBranch)}&per_page=2`,
      token,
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
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}`, token),
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/jobs`, token),
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/artifacts`, token),
      githubFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=10`, token),
    ]);

    if (!runRes.ok) {
      res.status(runRes.status).json({ error: 'Failed to load workflow run details.' });
      return;
    }

    const run = (await runRes.json()) as {
      id: number;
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
