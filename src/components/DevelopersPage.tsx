import { ArrowRight, X } from 'lucide-react';

interface DevelopersPageProps {
  mode: 'intro' | 'embedded';
  onContinue: () => void;
}

export function DevelopersPage({ mode, onContinue }: DevelopersPageProps) {
  const card = (
    <div className="w-full max-w-xl surface-glass border border-zinc-200/80 dark:border-cyan-500/25 rounded-2xl overflow-hidden shadow-lg min-w-0">
      <div className="relative bg-zinc-950/75 px-6 sm:px-8 pt-10 pb-8 text-center border-b border-cyan-500/20 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(34,211,238,0.24),_rgba(99,102,241,0.14)_45%,_transparent_75%)] pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center">
          <div className="w-24 h-24 rounded-2xl overflow-hidden border border-cyan-400/50 bg-black shadow-xl">
            <img
              src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
              alt="HASEEB Studio logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <h2 className="mt-5 text-2xl sm:text-3xl font-bold tracking-wider text-white">
            HASEEB
          </h2>
          <p className="mt-1 text-xs font-mono text-cyan-300">
            com.haseeb.studio
          </p>
        </div>
      </div>

      <div className="px-6 sm:px-10 py-10 text-center space-y-7">
        <div className="space-y-2">
          <p className="text-[11px] font-medium tracking-[0.22em] text-zinc-500 dark:text-zinc-300">
            DEVELOPED BY
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <p className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-white">
              HASEEB
            </p>
            <a
              href="https://t.me/HASEEBHACKING"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="w-4 h-4 fill-current shrink-0"
              >
                <path d="M21.944 4.186a1.1 1.1 0 0 0-1.15-.15L2.76 11.4a1.08 1.08 0 0 0 .06 2.02l4.52 1.54 1.72 5.44a1.02 1.02 0 0 0 1.66.44l2.58-2.36 4.78 3.5a1.1 1.1 0 0 0 1.72-.66l2.8-15.8a1.1 1.1 0 0 0-.656-1.334ZM8.77 14.37l9.56-5.9-7.45 7.26-.32 3.06-1.79-4.42Z" />
              </svg>
              <span>@HASEEBHACKING</span>
            </a>
          </div>
        </div>

        <div className="h-px w-24 bg-cyan-400/50 mx-auto" aria-hidden="true" />

        <div className="space-y-2">
          <p className="text-[11px] font-medium tracking-[0.22em] text-zinc-500 dark:text-zinc-300">
            PUBLISHED BY
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <p className="text-xl sm:text-2xl font-bold tracking-tight text-cyan-700 dark:text-cyan-400">
              NOTHING IMPOSSIBLE
            </p>
            <a
              href="https://t.me/only_possible0"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="w-4 h-4 fill-current shrink-0"
              >
                <path d="M21.944 4.186a1.1 1.1 0 0 0-1.15-.15L2.76 11.4a1.08 1.08 0 0 0 .06 2.02l4.52 1.54 1.72 5.44a1.02 1.02 0 0 0 1.66.44l2.58-2.36 4.78 3.5a1.1 1.1 0 0 0 1.72-.66l2.8-15.8a1.1 1.1 0 0 0-.656-1.334ZM8.77 14.37l9.56-5.9-7.45 7.26-.32 3.06-1.79-4.42Z" />
              </svg>
              <span>@only_possible0</span>
            </a>
          </div>
        </div>

        <div className="pt-2">
          <p className="text-sm font-semibold tracking-[0.26em] text-zinc-600 dark:text-zinc-200">
            ENJOY USING
          </p>
        </div>

        {mode === 'intro' && (
          <div className="pt-3">
            <button
              type="button"
              onClick={onContinue}
              className="inline-flex items-center justify-center gap-2 px-7 py-3 text-sm font-bold text-zinc-950 bg-cyan-400 hover:bg-cyan-300 rounded-xl transition-colors whitespace-nowrap shadow-sm"
            >
              Open HASEEB Studio
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (mode === 'embedded') {
    return <div className="max-w-4xl mx-auto py-8 flex justify-center w-full min-w-0">{card}</div>;
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-transparent text-zinc-900 dark:text-zinc-100 flex flex-col">
      <header className="h-14 sm:h-16 px-4 sm:px-8 flex items-center justify-between border-b border-zinc-200/80 dark:border-cyan-500/20 surface-header shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-black border border-cyan-400/50">
            <img
              src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
              alt="HASEEB logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-base font-bold tracking-wider text-zinc-900 dark:text-white whitespace-nowrap">
            HASEEB
          </span>
        </div>
        <button
          type="button"
          onClick={onContinue}
          aria-label="Close developers page and open app"
          title="Open app"
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-zinc-100/80 dark:bg-zinc-900/80 text-zinc-900 dark:text-white hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">{card}</main>
    </div>
  );
}
