import type { User } from 'firebase/auth';
import { LogOut, Menu, Moon, Sun } from 'lucide-react';
import type { NavView } from '../types/apk';

interface TopBarProps {
  activeView: NavView;
  darkMode: boolean;
  onToggleTheme: () => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenMobileMenu: () => void;
  onGoToNewBuild: () => void;
}

const VIEW_TITLES: Record<NavView, string> = {
  build: 'New Build',
  library: 'APK Library',
  workflow: 'Universal Workflow',
  playstore: 'Play Store Release',
  github: 'GitHub Setup',
  developers: 'Developers',
};

export function TopBar({
  activeView,
  darkMode,
  onToggleTheme,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  onOpenMobileMenu,
  onGoToNewBuild,
}: TopBarProps) {
  return (
    <header className="h-14 sm:h-16 sticky top-0 z-30 surface-header border-b border-zinc-200/80 dark:border-cyan-500/20 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 w-full max-w-full overflow-hidden">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-1 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-lg shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="lg:hidden w-8 h-8 rounded-lg overflow-hidden shrink-0 bg-black border border-cyan-400/50">
          <img
            src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
            alt="HASEEB logo"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
          <span className="hidden sm:inline text-zinc-500 dark:text-zinc-400 whitespace-nowrap">Workspace</span>
          <span className="hidden sm:inline text-zinc-300 dark:text-zinc-700" aria-hidden="true">
            /
          </span>
          <h1 className="font-semibold text-zinc-900 dark:text-white truncate">
            {VIEW_TITLES[activeView]}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="p-2 text-zinc-800 dark:text-zinc-100 bg-zinc-100/80 dark:bg-zinc-900/80 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 rounded-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          {darkMode ? <Sun className="w-4 h-4 text-cyan-400" /> : <Moon className="w-4 h-4 text-indigo-600" />}
        </button>

        {user ? (
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden md:inline text-xs text-zinc-700 dark:text-zinc-200 max-w-[160px] truncate">
              {user.displayName || user.email}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100 bg-zinc-100/80 dark:bg-zinc-900/80 border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            disabled={authLoading}
            className="px-2.5 sm:px-3.5 py-2 text-[11px] sm:text-xs font-semibold text-zinc-900 dark:text-zinc-100 bg-zinc-100/80 dark:bg-zinc-900/80 border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {authLoading ? '...' : (
              <>
                <span className="sm:hidden">Sign in</span>
                <span className="hidden sm:inline">Sign in to Sync</span>
              </>
            )}
          </button>
        )}

        {activeView !== 'build' && (
          <button
            type="button"
            onClick={onGoToNewBuild}
            className="px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-bold text-zinc-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span className="sm:hidden">Build</span>
            <span className="hidden sm:inline">New Build</span>
          </button>
        )}
      </div>
    </header>
  );
}
