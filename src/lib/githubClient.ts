import type {
  BuildMode,
  DetectionResult,
  GitHubRepoSummary,
  GitHubRunDetails,
  GitHubUserSummary,
  OutputFormat,
} from '../types/apk';

// Ephemeral in-memory header builder: token is never persisted to localStorage, cookies, or Firestore
function makeHeaders(token: string, isJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  if (token.trim()) headers['X-GitHub-Token'] = token.trim();
  return headers;
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export async function verifyGitHubToken(token: string): Promise<GitHubUserSummary> {
  const res = await fetch('/api/github/verify', {
    method: 'POST',
    headers: makeHeaders(token),
  });
  return parseApiJson<GitHubUserSummary>(res);
}

export async function fetchGitHubRepos(token: string): Promise<GitHubRepoSummary[]> {
  const res = await fetch('/api/github/repos', {
    headers: makeHeaders(token, false),
  });
  const data = await parseApiJson<{ repos: GitHubRepoSummary[] }>(res);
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
  const res = await fetch('/api/github/detect', {
    method: 'POST',
    headers: makeHeaders(token),
    body: JSON.stringify({ repoUrl, branch: branch || undefined }),
  });
  return parseApiJson<DetectRepoResponse>(res);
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
  const res = await fetch('/api/github/repo/create', {
    method: 'POST',
    headers: makeHeaders(token),
    body: JSON.stringify({ name, isPrivate }),
  });
  const data = await parseApiJson<{
    repo: {
      fullName: string;
      owner: string;
      name: string;
      defaultBranch: string;
      private: boolean;
      htmlUrl: string;
    };
  }>(res);
  return data.repo;
}

export async function deployUniversalWorkflow(
  builderRepo: string,
  branch: string,
  yaml: string,
  token: string,
): Promise<{ ok: boolean; htmlUrl: string; workflowPath: string }> {
  const res = await fetch('/api/github/workflow/deploy', {
    method: 'POST',
    headers: makeHeaders(token),
    body: JSON.stringify({ builderRepo, branch, yaml }),
  });
  return parseApiJson<{ ok: boolean; htmlUrl: string; workflowPath: string }>(res);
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
  const res = await fetch('/api/github/dispatch', {
    method: 'POST',
    headers: makeHeaders(token),
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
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

  const res = await fetch('/api/github/upload-and-build', {
    method: 'POST',
    headers: makeHeaders(token, false),
    body: form,
  });
  return parseApiJson(res);
}

export async function fetchRunDetails(
  builderRepo: string,
  runId: string,
  token: string,
): Promise<GitHubRunDetails & { mappedStatus: 'queued' | 'building' | 'success' | 'failed' }> {
  const [owner, repo] = builderRepo.split('/');
  const res = await fetch(
    `/api/github/run/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(runId)}`,
    { headers: makeHeaders(token, false) },
  );
  return parseApiJson(res);
}

export async function fetchJobLogs(
  builderRepo: string,
  jobId: number,
  token: string,
): Promise<{ logs: string; totalLines: number }> {
  const [owner, repo] = builderRepo.split('/');
  const res = await fetch(
    `/api/github/job/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${jobId}/logs`,
    { headers: makeHeaders(token, false) },
  );
  return parseApiJson(res);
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
