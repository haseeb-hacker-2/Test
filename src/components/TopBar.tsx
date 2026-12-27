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
    <header className="h-16 sticky top-0 z-30 surface-header backdrop-blur-sm border-b border-zinc-200 dark:border-zinc-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="lg:hidden w-8 h-8 rounded-lg overflow-hidden shrink-0 bg-black border border-amber-500/40">
          <img
            src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
            alt="HASEEB logo"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline text-zinc-500 dark:text-zinc-400 whitespace-nowrap">Workspace</span>
          <span className="hidden sm:inline text-zinc-300 dark:text-zinc-700" aria-hidden="true">
            /
          </span>
          <h1 className="font-semibold text-zinc-900 dark:text-white truncate">
            {VIEW_TITLES[activeView]}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="p-2 text-zinc-800 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 border border-zinc-300 dark:border-zinc-600 rounded-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-zinc-700" />}
        </button>

        {user ? (
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline text-xs text-zinc-700 dark:text-zinc-200 max-w-[160px] truncate">
              {user.displayName || user.email}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-900 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-600 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
            className="px-3.5 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-600 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {authLoading ? 'Loading...' : 'Sign in to Sync'}
          </button>
        )}

        {activeView !== 'build' && (
          <button
            type="button"
            onClick={onGoToNewBuild}
            className="px-4 py-2 text-xs font-bold text-black bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            New Build
          </button>
        )}
      </div>
    </header>
  );
}
