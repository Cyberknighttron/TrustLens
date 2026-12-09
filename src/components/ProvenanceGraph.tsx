import { useMemo, useState } from 'react';
import { ExternalLink, Search, Filter, ChevronDown, ChevronUp } from 'lucide-react';
import { EvidenceProvenanceNode, StanceLabel, ProviderId } from '../types/providers';
import { SubclaimVerdict } from '../types/providers';

const STANCE_COLORS: Record<StanceLabel, { bg: string; text: string; border: string; icon: string }> = {
  SUPPORTS: { bg: 'bg-green-500/15', text: 'text-green-300', border: 'border-green-500/30', icon: '✅' },
  REFUTES: { bg: 'bg-red-500/15', text: 'text-red-300', border: 'border-red-500/30', icon: '❌' },
  NEUTRAL: { bg: 'bg-amber-500/15', text: 'text-amber-300', border: 'border-amber-500/30', icon: '⚪' },
  UNKNOWN: { bg: 'bg-slate-500/15', text: 'text-slate-400', border: 'border-slate-500/30', icon: '❓' },
};

const STANCE_LABELS: Record<StanceLabel, string> = {
  SUPPORTS: 'Supports',
  REFUTES: 'Refutes',
  NEUTRAL: 'Neutral',
  UNKNOWN: 'Unknown',
};

const PROVIDER_ICONS: Record<ProviderId, string> = {
  tavily: '🔍',
  google_fact_check: '✅',
  wikipedia: '📚',
  duckduckgo: '🦆',
  demo: '🧪',
};

interface ProvenanceGraphProps {
  nodes: EvidenceProvenanceNode[];
  subclaimVerdicts: SubclaimVerdict[];
  claimInput: string;
}

function StanceBadge({ stance }: { stance: StanceLabel }) {
  const colors = STANCE_COLORS[stance];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium border ${colors.bg} ${colors.text} ${colors.border}`}>
      <span>{colors.icon}</span>
      {STANCE_LABELS[stance]}
    </span>
  );
}

function ProviderBadge({ provider }: { provider: ProviderId }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-slate-800 border border-slate-700 text-slate-300">
      <span className="text-base">{PROVIDER_ICONS[provider]}</span>
      {provider.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase())}
    </span>
  );
}

function WeightBar({ weight, maxWeight = 3 }: { weight: number; maxWeight?: number }) {
  const percentage = Math.min((weight / maxWeight) * 100, 100);
  let color = 'bg-slate-500';
  if (weight > maxWeight * 0.7) color = 'bg-green-500';
  else if (weight > maxWeight * 0.4) color = 'bg-amber-500';
  else if (weight > maxWeight * 0.2) color = 'bg-orange-500';
  else color = 'bg-red-500';

  return (
    <div className="w-24 h-1.5 bg-slate-800 rounded-full overflow-hidden">
      <div className={`${color} h-full rounded-full transition-all`} style={{ width: `${percentage}%` }} />
    </div>
  );
}

function SubclaimSection({ subclaim, nodes, index }: { subclaim: SubclaimVerdict; nodes: EvidenceProvenanceNode[]; index: number }) {
  const [expanded, setExpanded] = useState(true);
  const subclaimNodes = nodes.filter(n => n.subclaimId === subclaim.subclaimId);
  const maxWeight = useMemo(() => Math.max(...subclaimNodes.map(n => n.weight), 1), [subclaimNodes]);

  const verdictColors = {
    SUPPORTED: 'text-green-400',
    REFUTED: 'text-red-400',
    CONTESTED: 'text-amber-400',
    INSUFFICIENT_EVIDENCE: 'text-slate-400',
  };

  return (
    <div className="border border-slate-700/50 rounded-xl overflow-hidden bg-slate-900/30">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full p-4 flex items-center justify-between hover:bg-slate-800/50 transition-colors text-left"
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span className="text-xl">{expanded ? '▼' : '▶'}</span>
          <div className="min-w-0">
            <p className="font-mono text-sm text-slate-200 truncate">{subclaim.subclaimId}</p>
            <p className="text-sm text-slate-400 truncate mt-0.5">{subclaim.subclaimText}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className={`font-medium ${verdictColors[subclaim.verdict]}`}>{subclaim.verdict}</span>
          <span className="font-mono text-xs text-slate-400">Conf: {Math.round(subclaim.confidence * 100)}%</span>
          <span className="font-mono text-xs text-slate-400">W: {subclaim.totalWeight.toFixed(2)}</span>
        </div>
      </button>

      {expanded && (
        <div className="p-4 border-t border-slate-700/50 space-y-3">
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="text-center p-2 bg-green-500/10 rounded">
              <p className="text-green-300 font-semibold">{subclaim.supportingWeight.toFixed(2)}</p>
              <p className="text-slate-500">Supporting</p>
            </div>
            <div className="text-center p-2 bg-red-500/10 rounded">
              <p className="text-red-300 font-semibold">{subclaim.refutingWeight.toFixed(2)}</p>
              <p className="text-slate-500">Refuting</p>
            </div>
            <div className="text-center p-2 bg-amber-500/10 rounded">
              <p className="text-amber-300 font-semibold">{subclaim.neutralWeight.toFixed(2)}</p>
              <p className="text-slate-500">Neutral</p>
            </div>
          </div>

          {subclaimNodes.length === 0 && (
            <p className="text-slate-500 text-sm text-center py-4">No evidence nodes linked to this subclaim</p>
          )}

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {subclaimNodes.map((node, nodeIdx) => {
              const colors = STANCE_COLORS[node.stance];
              return (
                <div
                  key={nodeIdx}
                  className={`p-3 rounded-lg border ${colors.bg} ${colors.border} transition-all hover:border-opacity-50`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <StanceBadge stance={node.stance} />
                        <ProviderBadge provider={node.provider} />
                        <span className="font-mono text-xs text-slate-400">Weight: {node.weight.toFixed(2)}</span>
                        <WeightBar weight={node.weight} maxWeight={maxWeight} />
                      </div>
                      <p className="text-sm text-slate-300 font-medium truncate">{node.evidenceTitle}</p>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{node.excerpt}</p>
                    </div>
                    <a
                      href={node.evidenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors shrink-0"
                      aria-label={`Open source: ${node.evidenceTitle}`}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>

          {subclaimNodes.length > 10 && (
            <p className="text-xs text-slate-500 text-center">
              Showing all {subclaimNodes.length} evidence nodes. Scroll to see more.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function FilterBar({ nodes, selectedStances, setSelectedStances, selectedProviders, setSelectedProviders }: {
  nodes: EvidenceProvenanceNode[];
  selectedStances: StanceLabel[];
  setSelectedStances: (stances: StanceLabel[]) => void;
  selectedProviders: ProviderId[];
  setSelectedProviders: (providers: ProviderId[]) => void;
}) {
  const availableStances = useMemo(() => Array.from(new Set(nodes.map(n => n.stance))), [nodes]);
  const availableProviders = useMemo(() => Array.from(new Set(nodes.map(n => n.provider))), [nodes]);

  return (
    <div className="flex flex-wrap gap-2 mb-4 p-3 bg-slate-800/50 rounded-lg border border-slate-700/50">
      <div className="flex items-center gap-2 flex-wrap">
        <Filter className="h-4 w-4 text-slate-400" />
        <span className="text-xs text-slate-400">Filter:</span>
        <div className="flex gap-1">
          {['SUPPORTS', 'REFUTES', 'NEUTRAL', 'UNKNOWN'].map(stance => (
            <button
              key={stance}
              onClick={() => setSelectedStances(
                selectedStances.includes(stance as StanceLabel)
                  ? selectedStances.filter(s => s !== stance)
                  : [...selectedStances, stance as StanceLabel]
              )}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                selectedStances.includes(stance as StanceLabel)
                  ? STANCE_COLORS[stance as StanceLabel].bg + ' ' + STANCE_COLORS[stance as StanceLabel].text + ' ' + STANCE_COLORS[stance as StanceLabel].border
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
            >
              {STANCE_COLORS[stance as StanceLabel].icon} {STANCE_LABELS[stance as StanceLabel]}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap ml-auto">
        <span className="text-xs text-slate-400">Providers:</span>
        <div className="flex gap-1">
          {availableProviders.map(provider => (
            <button
              key={provider}
              onClick={() => setSelectedProviders(
                selectedProviders.includes(provider)
                  ? selectedProviders.filter(p => p !== provider)
                  : [...selectedProviders, provider]
              )}
              className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                selectedProviders.includes(provider)
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
            >
              {PROVIDER_ICONS[provider]} {provider.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProvenanceGraph({ nodes, subclaimVerdicts, claimInput }: ProvenanceGraphProps) {
  const [selectedStances, setSelectedStances] = useState<StanceLabel[]>(['SUPPORTS', 'REFUTES', 'NEUTRAL', 'UNKNOWN']);
  const [selectedProviders, setSelectedProviders] = useState<ProviderId[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredNodes = useMemo(() => {
    return nodes.filter(node => {
      const stanceMatch = selectedStances.length === 0 || selectedStances.includes(node.stance);
      const providerMatch = selectedProviders.length === 0 || selectedProviders.includes(node.provider);
      const searchMatch = !searchQuery ||
        node.evidenceTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
        node.excerpt.toLowerCase().includes(searchQuery.toLowerCase()) ||
        node.evidenceUrl.toLowerCase().includes(searchQuery.toLowerCase());
      return stanceMatch && providerMatch && searchMatch;
    });
  }, [nodes, selectedStances, selectedProviders, searchQuery]);

  const filteredSubclaims = useMemo(() => {
    return subclaimVerdicts.filter(sc =>
      filteredNodes.some(n => n.subclaimId === sc.subclaimId)
    );
  }, [subclaimVerdicts, filteredNodes]);

  if (nodes.length === 0) {
    return (
      <div className="text-center py-12 text-slate-500">
        <Search className="h-12 w-12 mx-auto mb-4 opacity-30" />
        <p className="text-lg">No provenance data available</p>
        <p className="text-sm mt-1">Run a claim verification with live evidence retrieval to see the evidence graph</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-100">Claim-to-Evidence Provenance Graph</h3>
        <div className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Search evidence..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none w-48"
            aria-label="Search evidence"
          />
        </div>
      </div>

      <FilterBar
        nodes={nodes}
        selectedStances={selectedStances}
        setSelectedStances={setSelectedStances}
        selectedProviders={selectedProviders}
        setSelectedProviders={setSelectedProviders}
      />

      <div className="space-y-3">
        {filteredSubclaims.map((subclaim, idx) => (
          <SubclaimSection key={idx} subclaim={subclaim} nodes={filteredNodes} index={idx} />
        ))}

        {filteredSubclaims.length === 0 && (
          <div className="text-center py-8 text-slate-500">
            <Filter className="h-8 w-8 mx-auto mb-2 opacity-30" />
            <p>No evidence matches current filters</p>
          </div>
        )}
      </div>

      <div className="mt-4 pt-4 border-t border-slate-700/50 text-xs text-slate-500">
        <p>Total: {nodes.length} evidence nodes across {subclaimVerdicts.length} subclaims</p>
        <p className="mt-1">Filters: {selectedStances.length === 4 ? 'All stances' : selectedStances.join(', ')} • {selectedProviders.length === 0 ? 'All providers' : selectedProviders.map(p => p.replace('_', ' ')).join(', ')}</p>
      </div>
    </div>
  );
}