import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Copy, AlertCircle, CheckCircle, XCircle, Clock, Database, Zap } from 'lucide-react';
import { ExecutionTrace, TraceStage, TraceError, ProviderId } from '../types/providers';

interface ExecutionTraceDrawerProps {
  trace: ExecutionTrace | null;
  isOpen: boolean;
  onClose: () => void;
}

const PROVIDER_LABELS: Record<ProviderId, string> = {
  tavily: 'Tavily Search',
  google_fact_check: 'Google Fact Check',
  wikipedia: 'Wikipedia',
  duckduckgo: 'DuckDuckGo',
  demo: 'Demo Dataset',
};

const PROVIDER_ICONS: Record<ProviderId, string> = {
  tavily: '🔍',
  google_fact_check: '✅',
  wikipedia: '📚',
  duckduckgo: '🦆',
  demo: '🧪',
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function getStatusIcon(status: TraceStage['status']): string {
  switch (status) {
    case 'success': return '✅';
    case 'partial': return '⚠️';
    case 'failed': return '❌';
  }
}

function StatusBadge({ status }: { status: TraceStage['status'] }) {
  const colors = {
    success: 'bg-green-500/20 text-green-300 border-green-500/30',
    partial: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    failed: 'bg-red-500/20 text-red-300 border-red-500/30',
  };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium border ${colors[status]}`}>
      {getStatusIcon(status)} {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

function ProviderLatencyRow({ provider, latency, status }: { provider: ProviderId; latency: number; status: ProviderId extends keyof typeof PROVIDER_LABELS ? 'success' | 'partial' | 'failed' : string }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-slate-700/50 last:border-0">
      <div className="flex items-center gap-2">
        <span className="text-lg">{PROVIDER_ICONS[provider]}</span>
        <span className="font-mono text-sm text-slate-200">{PROVIDER_LABELS[provider]}</span>
      </div>
      <div className="flex items-center gap-3">
        <span className="font-mono tabular-nums text-slate-300">{formatDuration(latency)}</span>
        <StatusBadge status={status as TraceStage['status']} />
      </div>
    </div>
  );
}

function TraceStageRow({ stage, index }: { stage: TraceStage; index: number }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border border-slate-700/50 rounded-lg overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-3 bg-slate-800/50 hover:bg-slate-800 transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <span className="text-lg">{getStatusIcon(stage.status)}</span>
          <div>
            <p className="font-mono text-sm text-slate-100">{stage.name}</p>
            <p className="text-xs text-slate-400">{formatDuration(stage.durationMs)} • {new Date(stage.startedAt).toLocaleTimeString()}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={stage.status} />
          <span className="text-slate-400">{expanded ? '▲' : '▼'}</span>
        </div>
      </button>

      {expanded && (
        <div className="p-3 bg-slate-900/50 border-t border-slate-700/50 space-y-2">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex flex-col">
              <span className="text-slate-500">Started</span>
              <span className="font-mono text-slate-300">{new Date(stage.startedAt).toISOString()}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-slate-500">Completed</span>
              <span className="font-mono text-slate-300">{new Date(stage.completedAt).toISOString()}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-slate-500">Duration</span>
              <span className="font-mono text-slate-300">{formatDuration(stage.durationMs)}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-slate-500">Status</span>
              <span className="font-mono text-slate-300 capitalize">{stage.status}</span>
            </div>
          </div>
          <details className="text-xs text-slate-400">
            <summary className="cursor-pointer mb-1">Details (JSON)</summary>
            <pre className="bg-slate-950 p-2 rounded overflow-x-auto text-[10px]">{JSON.stringify(stage.details, null, 2)}</pre>
          </details>
        </div>
      )}
    </div>
  );
}

function ErrorRow({ error, index }: { error: TraceError; index: number }) {
  return (
    <div className="flex items-start gap-3 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
      <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="font-medium text-red-300">{error.stage}</p>
        {error.provider && (
          <p className="text-xs text-slate-400 font-mono">Provider: {error.provider}</p>
        )}
        <p className="text-sm text-slate-300 mt-1">{error.message}</p>
        <p className="text-xs text-slate-500 mt-1">{new Date(error.timestamp).toLocaleTimeString()}</p>
      </div>
    </div>
  );
}

export function ExecutionTraceDrawer({ trace, isOpen, onClose }: ExecutionTraceDrawerProps) {
  if (!trace || !isOpen) return null;

  const providerStatuses: Record<ProviderId, TraceStage['status']> = {
    tavily: 'failed',
    google_fact_check: 'failed',
    wikipedia: 'failed',
    duckduckgo: 'failed',
    demo: 'failed',
  };
  for (const stage of trace.stages) {
    const provider = stage.name.replace('fetch_', '') as ProviderId;
    if (provider in providerStatuses) {
      providerStatuses[provider] = stage.status;
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-labelledby="trace-title">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative w-full max-w-4xl h-full max-h-[90vh] bg-[#0B1120] border-l border-slate-700 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-slate-700 sticky top-0 bg-[#0B1120]/95 backdrop-blur-sm z-10">
          <div className="flex items-center gap-3">
            <Zap className="h-5 w-5 text-violet-400" />
            <h2 id="trace-title" className="font-display font-semibold text-slate-100">Execution Trace Inspector</h2>
            <span className="font-mono text-xs text-slate-400 px-2 py-0.5 rounded bg-slate-800">{trace.traceId}</span>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
            aria-label="Close trace inspector"
          >
            <ChevronUp className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          <section>
            <h3 className="font-semibold text-slate-100 mb-3 flex items-center gap-2">
              <Clock className="h-4 w-4 text-violet-400" />
              Summary
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/50">
                <p className="text-xs text-slate-400 uppercase tracking-wide">Total Duration</p>
                <p className="font-mono text-lg text-slate-100 tabular-nums">{formatDuration(trace.totalDurationMs)}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/50">
                <p className="text-xs text-slate-400 uppercase tracking-wide">Stages</p>
                <p className="font-mono text-lg text-slate-100 tabular-nums">{trace.stages.length}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/50">
                <p className="text-xs text-slate-400 uppercase tracking-wide">Cache Hits</p>
                <p className="font-mono text-lg text-slate-100 tabular-nums">{trace.cacheHits.length}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/50">
                <p className="text-xs text-slate-400 uppercase tracking-wide">Errors</p>
                <p className="font-mono text-lg text-slate-100 tabular-nums">{trace.errors.length}</p>
              </div>
            </div>
          </section>

          <section>
            <h3 className="font-semibold text-slate-100 mb-3 flex items-center gap-2">
              <Database className="h-4 w-4 text-blue-400" />
              Provider Latencies
            </h3>
            <div className="space-y-0">
              {Object.entries(trace.providerLatencies).map(([provider, latency]) => (
                <ProviderLatencyRow
                  key={provider}
                  provider={provider as ProviderId}
                  latency={latency}
                  status={providerStatuses[provider as ProviderId] || 'failed'}
                />
              ))}
            </div>
          </section>

          <section>
            <h3 className="font-semibold text-slate-100 mb-3 flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-400" />
              Pipeline Stages
            </h3>
            <div className="space-y-2">
              {trace.stages.map((stage, idx) => (
                <TraceStageRow key={idx} stage={stage} index={idx} />
              ))}
            </div>
          </section>

          {trace.cacheHits.length > 0 && (
            <section>
              <h3 className="font-semibold text-slate-100 mb-3 flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-green-400" />
                Cache Hits
              </h3>
              <div className="space-y-1">
                {trace.cacheHits.map((hit, idx) => (
                  <div key={idx} className="flex items-center gap-2 p-2 bg-green-500/10 border border-green-500/20 rounded text-sm">
                    <CheckCircle className="h-4 w-4 text-green-400 shrink-0" />
                    <code className="font-mono text-green-300 break-all">{hit}</code>
                  </div>
                ))}
              </div>
            </section>
          )}

          {trace.cacheMisses.length > 0 && (
            <section>
              <h3 className="font-semibold text-slate-100 mb-3 flex items-center gap-2">
                <XCircle className="h-4 w-4 text-amber-400" />
                Cache Misses
              </h3>
              <div className="space-y-1">
                {trace.cacheMisses.map((miss, idx) => (
                  <div key={idx} className="flex items-center gap-2 p-2 bg-amber-500/10 border border-amber-500/20 rounded text-sm">
                    <XCircle className="h-4 w-4 text-amber-400 shrink-0" />
                    <code className="font-mono text-amber-300 break-all">{miss}</code>
                  </div>
                ))}
              </div>
            </section>
          )}

          {trace.errors.length > 0 && (
            <section>
              <h3 className="font-semibold text-slate-100 mb-3 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-red-400" />
                Errors & Warnings
              </h3>
              <div className="space-y-2">
                {trace.errors.map((error, idx) => (
                  <ErrorRow key={idx} error={error} index={idx} />
                ))}
              </div>
            </section>
          )}

          {trace.fallbackUsed && (
            <section>
              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg flex items-center gap-3">
                <AlertCircle className="h-5 w-5 text-amber-400" />
                <div>
                  <p className="font-medium text-amber-300">Fallback Mode Activated</p>
                  <p className="text-sm text-slate-400">The pipeline used demo/fallback data due to provider failures or offline mode.</p>
                </div>
              </div>
            </section>
          )}

          <section>
            <h3 className="font-semibold text-slate-100 mb-3 flex items-center gap-2">
              <ExternalLink className="h-4 w-4 text-slate-400" />
              Raw Trace (Copy for Debugging)
            </h3>
            <div className="relative">
              <button
                onClick={() => navigator.clipboard.writeText(JSON.stringify(trace, null, 2))}
                className="absolute right-2 top-2 p-1.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
                aria-label="Copy trace JSON"
              >
                <Copy className="h-4 w-4" />
              </button>
              <pre className="bg-slate-950 p-4 rounded-lg border border-slate-700/50 overflow-x-auto max-h-64 text-[10px] text-slate-300">
                {JSON.stringify(trace, null, 2)}
              </pre>
            </div>
          </section>
        </div>

        <div className="p-4 border-t border-slate-700 sticky bottom-0 bg-[#0B1120]/95 backdrop-blur-sm">
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-500 transition-colors"
          >
            Close Inspector
          </button>
        </div>
      </div>
    </div>
  );
}