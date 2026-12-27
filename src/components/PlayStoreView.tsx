import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, ShieldCheck } from 'lucide-react';

const CHECKLIST_KEY = 'haseeb_studio_playstore_checklist_v1';

const PLAYSTORE_STEPS = [
  {
    id: 'aab',
    title: 'Build signed Android App Bundle (.aab)',
    detail: 'Google Play Console requires .aab format for all new app releases. Select "AAB" or "Both" in New Build.',
  },
  {
    id: 'targetSdk',
    title: 'Target Android API Level 35 (Android 15)',
    detail: 'The universal workflow provisions platforms;android-35 and build-tools;35.0.0 by default.',
  },
  {
    id: 'keystore',
    title: 'Store upload keystore in GitHub Secrets',
    detail: 'Add KEYSTORE_BASE64, KEYSTORE_PASSWORD, KEY_ALIAS, and KEY_PASSWORD in Repository Settings -> Secrets.',
  },
  {
    id: 'pkgId',
    title: 'Use a unique reverse-domain package ID',
    detail: 'Example: com.yourstudio.appname — cannot be changed once published on Google Play.',
  },
  {
    id: 'version',
    title: 'Increment versionCode for every upload',
    detail: 'Play Console rejects uploads with a duplicate or lower integer versionCode.',
  },
  {
    id: 'privacy',
    title: 'Prepare Privacy Policy URL & App Content forms',
    detail: 'Required before production rollout alongside 512x512 icon, 1024x500 feature graphic, and screenshots.',
  },
];

const SECRETS_TABLE = [
  { name: 'KEYSTORE_BASE64', purpose: 'Base64-encoded contents of your release-upload.jks / .keystore file.' },
  { name: 'KEYSTORE_PASSWORD', purpose: 'Store password chosen when generating your keystore.' },
  { name: 'KEY_ALIAS', purpose: 'Alias name inside the keystore (e.g. upload).' },
  { name: 'KEY_PASSWORD', purpose: 'Key password (often same as keystore password).' },
  { name: 'UNITY_LICENSE', purpose: 'Optional — only required when building Unity projects via GameCI.' },
];

export function PlayStoreView() {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [alias, setAlias] = useState('upload');
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CHECKLIST_KEY);
      if (saved) setChecked(JSON.parse(saved));
    } catch {
      // Ignore parse errors
    }
  }, []);

  const toggleItem = (id: string) => {
    const next = { ...checked, [id]: !checked[id] };
    setChecked(next);
    try {
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const completedCount = PLAYSTORE_STEPS.filter((s) => checked[s.id]).length;
  const safeAlias = alias.replace(/[^a-zA-Z0-9_-]/g, '') || 'upload';

  const keytoolSnippet = `# 1. Generate a Google Play upload keystore\nkeytool -genkey -v -keystore release-upload.jks \\\n  -keyalg RSA -keysize 2048 -validity 10000 -alias ${safeAlias}\n\n# 2. Convert it to base64 to paste into GitHub Secret KEYSTORE_BASE64\nbase64 -w 0 release-upload.jks   # Linux / Git Bash\nbase64 -i release-upload.jks | tr -d '\\n'   # macOS`;

  const handleCopySnippet = async () => {
    await navigator.clipboard.writeText(keytoolSnippet);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  return (
    <div className="max-w-5xl mx-auto w-full min-w-0 space-y-5 sm:space-y-6 pb-12">
      <div className="min-w-0">
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
          Google Play Store Release Hub
        </h2>
        <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-1 max-w-2xl">
          Everything you need to sign your builds cleanly with GitHub Secrets and publish production-ready AAB bundles to Google Play Console.
        </p>
      </div>

      {/* Checklist */}
      <section className="surface-glass border border-zinc-200/80 dark:border-cyan-500/20 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-zinc-200/80 dark:border-zinc-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-cyan-700 dark:text-cyan-400 shrink-0" />
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              Release Readiness Checklist
            </h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-300 shrink-0">
            {completedCount} / {PLAYSTORE_STEPS.length} complete
          </span>
        </div>

        <ul className="divide-y divide-zinc-200/50 dark:divide-zinc-800/70">
          {PLAYSTORE_STEPS.map((step) => {
            const isDone = Boolean(checked[step.id]);
            return (
              <li key={step.id} className="py-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isDone}
                    onChange={() => toggleItem(step.id)}
                    className="mt-1 accent-cyan-400 w-4 h-4 shrink-0"
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium ${
                        isDone
                          ? 'line-through text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-900 dark:text-zinc-100'
                      }`}
                    >
                      {step.title}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-300 mt-0.5 leading-relaxed">
                      {step.detail}
                    </p>
                  </div>
                </label>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Keystore generator */}
      <section className="surface-glass border border-zinc-200/80 dark:border-cyan-500/20 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-cyan-700 dark:text-cyan-400 shrink-0" />
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Upload Keystore Commands
            </h3>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <label htmlFor="alias-input" className="text-xs text-zinc-500 dark:text-zinc-300">
              Alias
            </label>
            <input
              id="alias-input"
              type="text"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              className="w-28 h-8 px-2.5 text-xs font-mono surface-input text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-400"
            />
            <button
              type="button"
              onClick={handleCopySnippet}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 surface-input border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-md"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCmd ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <pre className="p-4 bg-zinc-950/85 text-cyan-100/95 text-xs font-mono rounded-lg overflow-x-auto forge-scroll leading-relaxed border border-cyan-500/20">
          {keytoolSnippet}
        </pre>

        <p className="text-xs text-zinc-500 dark:text-zinc-300">
          Security note: Never commit your <code className="font-mono">.jks</code> or <code className="font-mono">.keystore</code> file to Git. Keep it strictly inside GitHub Actions Repository Secrets.
        </p>
      </section>

      {/* GitHub Secrets Reference */}
      <section className="surface-glass border border-zinc-200/80 dark:border-cyan-500/20 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-zinc-200/80 dark:border-zinc-800/80">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            GitHub Repository Secrets Reference
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[520px]">
            <thead>
              <tr className="border-b border-zinc-200/80 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 surface-input">
                <th className="py-2.5 px-5 font-medium">Secret Name</th>
                <th className="py-2.5 px-5 font-medium">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/50 dark:divide-zinc-800/70">
              {SECRETS_TABLE.map((row) => (
                <tr key={row.name}>
                  <td className="py-3 px-5 font-mono text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                    {row.name}
                  </td>
                  <td className="py-3 px-5 text-zinc-600 dark:text-zinc-400">{row.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
