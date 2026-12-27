import { ArrowRight, X } from 'lucide-react';

interface DevelopersPageProps {
  mode: 'intro' | 'embedded';
  onContinue: () => void;
}

export function DevelopersPage({ mode, onContinue }: DevelopersPageProps) {
  const card = (
    <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
      {/* Architectural header band */}
      <div className="h-36 sm:h-44 w-full relative overflow-hidden bg-slate-900">
        <img
          src="/src/assets/images/builder_studio_banner_1798337373878.jpg"
          alt="HASEEB Studio backdrop"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/20" />
        <div className="absolute inset-0 flex items-end px-7 sm:px-10 pb-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl overflow-hidden border border-amber-500/40 bg-black shrink-0 shadow-md">
              <img
                src="/assets/aistudio/IMG-20261227-WA1761_d3992e73.jpg"
                alt="HASEEB Studio logo"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                HASEEB
              </h2>
              <p className="text-xs font-mono text-slate-300 mt-0.5">
                com.haseeb.studio
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Credits typography block */}
      <div className="px-7 sm:px-10 py-10 sm:py-12 text-center space-y-8">
        <div className="space-y-2">
          <p className="text-xs font-medium tracking-[0.2em] text-slate-500 dark:text-slate-400">
            Credits
          </p>
          <div className="w-12 h-px bg-teal-600/70 mx-auto" aria-hidden="true" />
        </div>

        <div className="space-y-6">
          <div className="space-y-1">
            <p className="text-xs tracking-[0.16em] text-slate-500 dark:text-slate-400 font-medium">
              DEVELOPED BY
            </p>
            <p className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
              HASEEB
            </p>
          </div>

          <div className="h-px w-full max-w-xs bg-slate-200 dark:bg-slate-800 mx-auto" aria-hidden="true" />

          <div className="space-y-1">
            <p className="text-xs tracking-[0.16em] text-slate-500 dark:text-slate-400 font-medium">
              PUBLISHED BY
            </p>
            <p className="text-xl sm:text-3xl font-bold tracking-tight text-teal-700 dark:text-teal-400 text-balance">
              NOTHING IMPOSSIBLE
            </p>
          </div>
        </div>

        <div className="pt-2">
          <p className="text-sm sm:text-base font-semibold tracking-[0.22em] text-slate-700 dark:text-slate-300">
            ENJOY USING
          </p>
        </div>

        {mode === 'intro' && (
          <div className="pt-4">
            <button
              type="button"
              onClick={onContinue}
              className="inline-flex items-center justify-center gap-2 px-7 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap"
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
    return (
      <div className="max-w-4xl mx-auto py-8 flex justify-center">
        {card}
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="h-16 px-5 sm:px-8 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur shrink-0">
        <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
          HASEEB
        </span>
        <button
          type="button"
          onClick={onContinue}
          aria-label="Close developers page and open app"
          title="Open app"
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-5 sm:p-8">
        {card}
      </main>
    </div>
  );
}
