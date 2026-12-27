import { useMemo, useState } from 'react';
import { Check, Copy, Download, Loader2, UploadCloud } from 'lucide-react';
import { deployUniversalWorkflow } from '../lib/githubClient';
import { downloadTextFile } from '../lib/zipTools';
import { STACK_CATALOG } from '../shared/stackCatalog';
import { DEFAULT_WORKFLOW_OPTIONS, generateUniversalWorkflowYaml } from '../shared/workflowGenerator';
import type { BuilderConfigRecord, WorkflowOptions } from '../types/apk';

interface WorkflowViewProps {
  githubToken: string;
  config: BuilderConfigRecord;
}

export function WorkflowView({ githubToken, config }: WorkflowViewProps) {
  const [opts, setOpts] = useState<WorkflowOptions>({
    ...DEFAULT_WORKFLOW_OPTIONS,
    outputFormat: config.defaultOutputFormat,
    buildMode: config.defaultBuildMode,
    targetSdk: config.targetSdk || 35,
    publishToRelease: config.publishToReleases,
  });
  const [copied, setCopied] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [deployMessage, setDeployMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const yaml = useMemo(() => generateUniversalWorkflowYaml(opts), [opts]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(yaml);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDeploy = async () => {
    if (!githubToken) {
      setDeployMessage({ type: 'err', text: 'Connect your GitHub token in GitHub Setup first.' });
      return;
    }
    if (!config.defaultBuilderRepo) {
      setDeployMessage({ type: 'err', text: 'Set a Builder Repository in GitHub Setup first.' });
      return;
    }
    setDeploying(true);
    setDeployMessage(null);
    try {
      const res = await deployUniversalWorkflow(
        config.defaultBuilderRepo,
        config.defaultBranch || 'main',
        yaml,
        githubToken,
      );
      setDeployMessage({
        type: 'ok',
        text: `Committed ${res.workflowPath} to ${config.defaultBuilderRepo}.`,
      });
    } catch (err) {
      setDeployMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to commit workflow YAML.',
      });
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Universal GitHub Actions Workflow
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1 max-w-2xl">
            One resilient YAML file that auto-detects 14 Android, cross-platform, web, game, and systems stacks with caching, Gradle recovery, Play Store AAB support, and permanent GitHub Release storage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy YAML'}
          </button>
          <button
            type="button"
            onClick={() => void downloadTextFile('universal-android-build.yml', yaml, 'text/yaml;charset=utf-8')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download .yml
          </button>
          <button
            type="button"
            onClick={handleDeploy}
            disabled={deploying}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
          >
            {deploying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
            Deploy to Builder Repo
          </button>
        </div>
      </div>

      {deployMessage && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            deployMessage.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {deployMessage.text}
        </div>
      )}

      {/* Customizer Controls */}
      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
            Default Format
          </label>
          <select
            value={opts.outputFormat}
            onChange={(e) => setOpts({ ...opts, outputFormat: e.target.value as WorkflowOptions['outputFormat'] })}
            className="w-full h-9 px-3 text-xs bg-zinc-50 dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-lg"
          >
            <option value="both">Both APK + AAB</option>
            <option value="aab">AAB (Play Store)</option>
            <option value="apk">APK Only</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
            Java Runtime
          </label>
          <select
            value={opts.javaVersion}
            onChange={(e) => setOpts({ ...opts, javaVersion: e.target.value as '17' | '21' })}
            className="w-full h-9 px-3 text-xs bg-zinc-50 dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-lg"
          >
            <option value="17">Temurin Java 17 (Recommended)</option>
            <option value="21">Temurin Java 21 (AGP 8.5+)</option>
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 pt-4 cursor-pointer">
          <input
            type="checkbox"
            checked={opts.enableFastCache}
            onChange={(e) => setOpts({ ...opts, enableFastCache: e.target.checked })}
            className="accent-amber-500"
          />
          Enable Gradle & Flutter caching
        </label>

        <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 pt-4 cursor-pointer">
          <input
            type="checkbox"
            checked={opts.publishToRelease}
            onChange={(e) => setOpts({ ...opts, publishToRelease: e.target.checked })}
            className="accent-amber-500"
          />
          Publish permanent GitHub Releases
        </label>
      </section>

      {/* YAML Viewer */}
      <section className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between text-xs font-mono text-zinc-400">
          <span>.github/workflows/universal-android-build.yml</span>
          <span className="tabular-nums">{yaml.split('\n').length} lines</span>
        </div>
        <pre className="p-4 text-xs font-mono text-zinc-200 overflow-x-auto max-h-[460px] forge-scroll leading-relaxed">
          {yaml}
        </pre>
      </section>

      {/* All-Language Coverage Matrix */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          Supported Languages & Frameworks ({STACK_CATALOG.length})
        </h3>
        <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px] text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 bg-zinc-50/70 dark:bg-[#09090B]/50">
                  <th className="py-2.5 px-4 font-medium">Stack</th>
                  <th className="py-2.5 px-4 font-medium">Coding Language</th>
                  <th className="py-2.5 px-4 font-medium">Detected Files</th>
                  <th className="py-2.5 px-4 font-medium">Auto-Healing / Notes</th>
                  <th className="py-2.5 px-4 font-medium text-right">Est. Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {STACK_CATALOG.map((stack) => (
                  <tr key={stack.id}>
                    <td className="py-3 px-4 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                      {stack.label}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                      {stack.language}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-500 dark:text-zinc-400">
                      {stack.signatureFiles.slice(0, 2).join(', ')}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400 max-w-xs">
                      {stack.notes}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                      {stack.estimatedMinutes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
