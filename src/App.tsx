import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AmbientGoldBackground } from './components/AmbientGoldBackground';
import { ApkLibraryView } from './components/ApkLibraryView';
import { BuildDetailDrawer } from './components/BuildDetailDrawer';
import { DevelopersPage } from './components/DevelopersPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GitHubSetupView } from './components/GitHubSetupView';
import { NewBuildView } from './components/NewBuildView';
import { PlayStoreView } from './components/PlayStoreView';
import { SetupGateView } from './components/SetupGateView';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { WorkflowView } from './components/WorkflowView';
import { auth, signInWithGoogle, signOutUser, testConnection } from './lib/firebase';
import {
  fetchGitHubRepos,
  fetchRunDetails,
  findRunForBranch,
  isNativeAppContext,
  pickMatchingReleaseForRun,
  verifyGitHubToken,
} from './lib/githubClient';
import {
  createBuildRecord,
  deleteBuildRecord,
  fetchBuilderConfig,
  loadLocalConfig,
  loadLocalLibrary,
  saveBuilderConfig,
  subscribeUserBuilds,
  syncLocalDataToCloud,
  updateBuildStatus,
} from './lib/libraryService';
import { clearEncryptedToken, loadEncryptedToken, saveEncryptedToken } from './lib/tokenVault';
import type {
  ApkBuildRecord,
  BuilderConfigRecord,
  GitHubRepoSummary,
  GitHubUserSummary,
  NavView,
} from './types/apk';

const THEME_STORAGE_KEY = 'haseeb_studio_theme_v1';
const SETUP_DONE_KEY = 'haseeb_studio_setup_done_v1';

type LaunchStage = 'setup' | 'developers' | 'app';

function ForgeWorkspace() {
  const [launchStage, setLaunchStage] = useState<LaunchStage>('setup');
  const [activeView, setActiveView] = useState<NavView>('build');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Dark / Light theme synced with @custom-variant dark in src/index.css
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  // Firebase Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  // APK Library & Builder config
  const [builds, setBuilds] = useState<ApkBuildRecord[]>(() => loadLocalLibrary());
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [config, setConfig] = useState<BuilderConfigRecord>(() => loadLocalConfig());
  const [selectedBuild, setSelectedBuild] = useState<ApkBuildRecord | null>(null);
  const [rebuildSeed, setRebuildSeed] = useState<ApkBuildRecord | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);

  // Device-only encrypted GitHub token (AES-GCM + non-extractable IndexedDB key; never synced to cloud)
  const [githubToken, setGithubToken] = useState('');
  const [githubUser, setGithubUser] = useState<GitHubUserSummary | null>(null);
  const [githubRepos, setGithubRepos] = useState<GitHubRepoSummary[]>([]);

  // Notice banner for auth/sync errors
  const [globalError, setGlobalError] = useState<string>('');

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Restore saved encrypted GitHub token locally without requiring Google sign-in
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const restored = await loadEncryptedToken();
      if (!restored || cancelled) return;
      setGithubToken(restored);
      try {
        const [ghUser, repos] = await Promise.all([
          verifyGitHubToken(restored),
          fetchGitHubRepos(restored),
        ]);
        if (cancelled) return;
        setGithubUser(ghUser);
        setGithubRepos(repos);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('401') || msg.includes('bad credentials') || msg.includes('invalid')) {
          await clearEncryptedToken();
          setGithubToken('');
          setGithubUser(null);
          setGithubRepos([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync Firestore builds when signed in, otherwise use local browser library
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setBuilds(loadLocalLibrary());
      setConfig(loadLocalConfig());
      setLibraryLoading(false);
      return;
    }

    setLibraryLoading(true);
    void syncLocalDataToCloud(user.uid).catch(() => {});

    const unsub = subscribeUserBuilds(
      user.uid,
      (items) => {
        setBuilds(items);
        setLibraryLoading(false);
      },
      (err) => {
        console.error('Library sync error:', err.message);
        setLibraryLoading(false);
        setGlobalError('Could not sync cloud APK Library. Using local saved history.');
        setBuilds(loadLocalLibrary());
      },
    );

    fetchBuilderConfig(user.uid)
      .then((cfg) => setConfig(cfg))
      .catch(() => {
        // Non-fatal fallback
      });

    return unsub;
  }, [authReady, user]);

  // Keep selected drawer item synchronized with latest snapshot
  useEffect(() => {
    if (!selectedBuild) return;
    const latest = builds.find((b) => b.id === selectedBuild.id);
    if (latest) setSelectedBuild(latest);
  }, [builds, selectedBuild]);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setGlobalError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setSelectedBuild(null);
  };

  const handleBuildCreated = useCallback(
    async (record: Omit<ApkBuildRecord, 'id' | 'ownerId' | 'createdAtMs' | 'updatedAtMs'>) => {
      const created = await createBuildRecord(record);
      if (!auth.currentUser) {
        setBuilds(loadLocalLibrary());
      }
      return created;
    },
    [],
  );

  const handleSyncUpdate = useCallback(
    async (
      buildId: string,
      patch: {
        status: ApkBuildRecord['status'];
        workflowRunId?: string;
        downloadUrl?: string;
        releaseUrl?: string;
        workflowRunUrl?: string;
        artifactSizeBytes?: number;
        notes?: string;
      },
    ) => {
      await updateBuildStatus(buildId, patch);
      if (!auth.currentUser) {
        setBuilds(loadLocalLibrary());
      }
    },
    [],
  );

  const handleDeleteBuild = useCallback(
    async (id: string) => {
      await deleteBuildRecord(id);
      if (!auth.currentUser) {
        setBuilds(loadLocalLibrary());
      }
      if (selectedBuild?.id === id) setSelectedBuild(null);
    },
    [selectedBuild],
  );

  const handleRefreshActiveRuns = useCallback(async () => {
    const activeRuns = builds.filter(
      (b) => (b.status === 'queued' || b.status === 'building') && b.builderRepo && b.builderRepo.includes('/'),
    );
    if (activeRuns.length === 0) return;

    setRefreshingAll(true);
    setGlobalError('');
    try {
      await Promise.all(
        activeRuns.map(async (b) => {
          try {
            let runId = b.workflowRunId;
            if (!runId) {
              const found = await findRunForBranch(b.builderRepo!, b.branch, githubToken);
              runId = found.runId;
              if (!runId) return;
            }
            const details = await fetchRunDetails(b.builderRepo!, runId, githubToken);
            let downloadUrl: string | undefined;
            let releaseUrl: string | undefined;
            let artifactSizeBytes: number | undefined;

            const matchingRelease = pickMatchingReleaseForRun(details);
            if (matchingRelease) {
              const primaryAsset =
                matchingRelease.assets.find((a) => a.name.endsWith('.aab') && b.outputFormat === 'aab') ||
                matchingRelease.assets.find((a) => a.name.endsWith('.apk')) ||
                matchingRelease.assets[0];
              if (primaryAsset) {
                downloadUrl = primaryAsset.browserDownloadUrl;
                artifactSizeBytes = primaryAsset.size;
              }
              releaseUrl = matchingRelease.htmlUrl;
            } else if (details.artifacts.length > 0) {
              const art = details.artifacts.find((a) => !a.expired) || details.artifacts[0];
              if (!art.expired) {
                downloadUrl = art.archiveDownloadUrl;
                artifactSizeBytes = art.sizeInBytes;
              }
            }

            await handleSyncUpdate(b.id, {
              status: details.mappedStatus,
              workflowRunId: runId,
              workflowRunUrl: details.htmlUrl,
              downloadUrl,
              releaseUrl,
              artifactSizeBytes,
            });
          } catch {
            // Continue refreshing remaining active runs
          }
        }),
      );
    } finally {
      setRefreshingAll(false);
    }
  }, [builds, githubToken, handleSyncUpdate]);

  const handleSaveConfig = useCallback(async (nextCfg: BuilderConfigRecord) => {
    setConfig(nextCfg);
    await saveBuilderConfig(nextCfg);
  }, []);

  if (launchStage === 'setup') {
    return (
      <>
        <AmbientGoldBackground darkMode={darkMode} />
        <div className="relative z-10 min-h-screen w-full max-w-full overflow-x-hidden">
          <SetupGateView
            githubToken={githubToken}
            githubUser={githubUser}
            githubRepos={githubRepos}
            config={config}
            onConnect={(token, ghUser, repos) => {
              setGithubToken(token);
              setGithubUser(ghUser);
              setGithubRepos(repos);
              void saveEncryptedToken(token);
            }}
            onSaveConfig={handleSaveConfig}
            onComplete={() => {
              try {
                localStorage.setItem(SETUP_DONE_KEY, 'true');
              } catch {
                // Ignore storage error
              }
              setLaunchStage('developers');
            }}
            onClose={() => setLaunchStage('developers')}
          />
        </div>
      </>
    );
  }

  if (launchStage === 'developers') {
    return (
      <>
        <AmbientGoldBackground darkMode={darkMode} />
        <div className="relative z-10 min-h-screen w-full max-w-full overflow-x-hidden">
          <DevelopersPage
            mode="intro"
            onContinue={() => setLaunchStage('app')}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <AmbientGoldBackground darkMode={darkMode} />
      <div className="relative z-10 min-h-screen w-full max-w-full overflow-x-hidden flex bg-transparent text-zinc-900 dark:text-zinc-100">
        <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        libraryCount={builds.length}
        githubConnected={Boolean(githubUser)}
        githubLogin={githubUser?.login}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenSetup={() => setLaunchStage('setup')}
      />

      <div className="flex-1 flex flex-col min-w-0 w-full max-w-full">
        <TopBar
          activeView={activeView}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((prev) => !prev)}
          user={user}
          authLoading={authLoading}
          onSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onGoToNewBuild={() => setActiveView('build')}
        />

        <main className="flex-1 min-w-0 w-full max-w-full overflow-x-hidden px-3 sm:px-6 lg:px-8 py-5 sm:py-6">
          {globalError && (
            <div className="max-w-6xl mx-auto mb-5 p-3.5 text-xs text-red-700 dark:text-red-300 bg-red-50/90 dark:bg-red-950/65 border border-red-200 dark:border-red-900 rounded-lg flex items-start justify-between gap-3 min-w-0 overflow-hidden">
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError('')}
                className="underline font-medium shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeView === 'build' && (
            <NewBuildView
              githubToken={githubToken}
              githubRepos={githubRepos}
              config={config}
              rebuildSeed={rebuildSeed}
              onClearRebuildSeed={() => setRebuildSeed(null)}
              onBuildCreated={handleBuildCreated}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'library' && (
            <ApkLibraryView
              builds={builds}
              loading={libraryLoading}
              isSynced={Boolean(user)}
              onSelectBuild={setSelectedBuild}
              onDeleteBuild={handleDeleteBuild}
              onRefreshActive={handleRefreshActiveRuns}
              refreshingAll={refreshingAll}
              onGoToNewBuild={() => setActiveView('build')}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'workflow' && isNativeAppContext() && (
            <WorkflowView githubToken={githubToken} config={config} />
          )}

          {activeView === 'workflow' && !isNativeAppContext() && (
            <NewBuildView
              githubToken={githubToken}
              githubRepos={githubRepos}
              config={config}
              rebuildSeed={rebuildSeed}
              onClearRebuildSeed={() => setRebuildSeed(null)}
              onBuildCreated={handleBuildCreated}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'playstore' && <PlayStoreView />}

          {activeView === 'github' && (
            <GitHubSetupView
              githubToken={githubToken}
              githubUser={githubUser}
              githubRepos={githubRepos}
              config={config}
              onConnect={(token, ghUser, repos) => {
                setGithubToken(token);
                setGithubUser(ghUser);
                setGithubRepos(repos);
                void saveEncryptedToken(token);
              }}
              onDisconnect={() => {
                setGithubToken('');
                setGithubUser(null);
                setGithubRepos([]);
                void clearEncryptedToken();
              }}
              onSaveConfig={handleSaveConfig}
            />
          )}

          {activeView === 'developers' && (
            <DevelopersPage
              mode="embedded"
              onContinue={() => setActiveView('build')}
            />
          )}
        </main>
      </div>

      <BuildDetailDrawer
        build={selectedBuild}
        githubToken={githubToken}
        onClose={() => setSelectedBuild(null)}
        onSyncUpdate={handleSyncUpdate}
        onDelete={handleDeleteBuild}
        onRebuild={(build) => {
          setRebuildSeed(build);
          setActiveView('build');
        }}
      />
      </div>
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ForgeWorkspace />
    </ErrorBoundary>
  );
}
