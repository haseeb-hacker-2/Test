import { ArrowRight, X } from 'lucide-react';

interface DevelopersPageProps {
  mode: 'intro' | 'embedded';
  onContinue: () => void;
}

export function DevelopersPage({ mode, onContinue }: DevelopersPageProps) {
  const card = (
    <div className="w-full max-w-xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
      <div className="relative bg-zinc-950 px-8 pt-10 pb-8 text-center border-b border-zinc-800 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(212,161,56,0.22),_transparent_70%)] pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center">
          <div className="w-24 h-24 rounded-2xl overflow-hidden border border-amber-500/50 bg-black shadow-xl">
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
          <p className="mt-1 text-xs font-mono text-amber-400/90">
            com.haseeb.studio
          </p>
        </div>
      </div>

      <div className="px-8 sm:px-10 py-10 text-center space-y-7">
        <div className="space-y-1">
          <p className="text-[11px] font-medium tracking-[0.22em] text-zinc-500 dark:text-zinc-400">
            DEVELOPED BY
          </p>
          <p className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 dark:text-white text-balance">
            HASEEB
          </p>
        </div>

        <div className="h-px w-24 bg-amber-500/50 mx-auto" aria-hidden="true" />

        <div className="space-y-1">
          <p className="text-[11px] font-medium tracking-[0.22em] text-zinc-500 dark:text-zinc-400">
            PUBLISHED BY
          </p>
          <p className="text-xl sm:text-2xl font-bold tracking-tight text-amber-600 dark:text-amber-400 text-balance">
            NOTHING IMPOSSIBLE
          </p>
        </div>

        <div className="pt-2">
          <p className="text-sm font-semibold tracking-[0.26em] text-zinc-600 dark:text-zinc-300">
            ENJOY USING
          </p>
        </div>

        {mode === 'intro' && (
          <div className="pt-3">
            <button
              type="button"
              onClick={onContinue}
              className="inline-flex items-center justify-center gap-2 px-7 py-3 text-sm font-bold text-black bg-amber-400 hover:bg-amber-300 rounded-xl transition-colors whitespace-nowrap shadow-sm"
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
    return <div className="max-w-4xl mx-auto py-8 flex justify-center">{card}</div>;
  }

  return (
    <div className="min-h-screen w-full bg-zinc-50 dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100 flex flex-col">
      <header className="h-16 px-5 sm:px-8 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F0F12] shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-black border border-amber-500/40">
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
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-5 sm:p-8">{card}</main>
    </div>
  );
}
