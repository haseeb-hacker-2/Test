import {
  Code2,
  FileCode2,
  GitBranch,
  Hammer,
  PackageCheck,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { NavView } from '../types/apk';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  libraryCount: number;
  githubConnected: boolean;
  githubLogin?: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenSetup: () => void;
}

const NAV_ITEMS: Array<{
  id: NavView;
  label: string;
  icon: typeof Hammer;
}> = [
  { id: 'build', label: 'New Build', icon: Hammer },
  { id: 'library', label: 'APK Library', icon: PackageCheck },
  { id: 'workflow', label: 'Universal Workflow', icon: FileCode2 },
  { id: 'playstore', label: 'Play Store Release', icon: ShieldCheck },
  { id: 'github', label: 'GitHub Setup', icon: GitBranch },
  { id: 'developers', label: 'Developers', icon: Code2 },
];

export function Sidebar({
  activeView,
  onSelectView,
  libraryCount,
  githubConnected,
  githubLogin,
  mobileOpen,
  onCloseMobile,
  onOpenSetup,
}: SidebarProps) {
  const navContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0 bg-black border border-slate-200 dark:border-slate-700">
            <img
              src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
              alt="HASEEB Studio logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            HASEEB
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-2 -mr-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary workspace navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                isActive
                  ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-teal-700 dark:text-teal-400' : ''}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'library' && (
                <span
                  className={`text-xs font-mono tabular-nums ${
                    isActive ? 'text-teal-700 dark:text-teal-300' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {libraryCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onOpenSetup();
            onCloseMobile();
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Open Setup Wizard
        </button>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          <div className="font-medium text-slate-700 dark:text-slate-300">
            {githubConnected ? `GitHub · @${githubLogin}` : 'GitHub not connected'}
          </div>
          <div className="mt-0.5 leading-relaxed">
            {githubConnected
              ? 'Actions builds ready for APK & AAB.'
              : 'Run Setup Wizard or connect a token in GitHub Setup.'}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 xl:w-64 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {/* Mobile slide-over */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[82vw] h-full shadow-xl">{navContent}</aside>
        </div>
      )}
    </>
  );
}
