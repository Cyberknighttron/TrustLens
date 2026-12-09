import { AlertTriangle, CheckCircle2, HelpCircle, Info, ShieldAlert, XCircle } from 'lucide-react';
import { ClaimVerdict, ReversibilityLevel, SensitivityLevel, UncertaintyLabel } from '../types/trustlens';
import { UNCERTAINTY_DEFINITIONS } from '../data/uncertaintyDefinitions';

interface UncertaintyTagProps {
  label: UncertaintyLabel;
  prefix?: string;
  showDescription?: boolean;
}

export function UncertaintyTag({
  label,
  prefix,
  showDescription = false,
}: UncertaintyTagProps) {
  const styles: Record<UncertaintyLabel, { badgeClass: string; icon: typeof CheckCircle2 }> = {
    CONFIRMED: {
      badgeClass: 'tl-badge-confirmed',
      icon: CheckCircle2,
    },
    INFERRED: {
      badgeClass: 'tl-badge-inferred',
      icon: Info,
    },
    UNKNOWN: {
      badgeClass: 'tl-badge-unknown',
      icon: HelpCircle,
    },
  };

  const config = styles[label];
  const Icon = config.icon;
  const def = UNCERTAINTY_DEFINITIONS[label];

  return (
    <span
      title={def.shortDesc}
      className={`tl-badge font-mono ${config.badgeClass}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        {prefix ? `${prefix}: ` : null}
        <span className="uppercase">{label}</span>
      </span>
      {showDescription && (
        <span className="font-sans font-normal tracking-normal text-[var(--text-secondary)]">
          — {def.shortDesc}
        </span>
      )}
    </span>
  );
}

export function VerdictIndicator({
  verdict,
  prefix,
}: {
  verdict: ClaimVerdict;
  prefix?: string;
}) {
  const text = prefix ? `${prefix}: ${verdict}` : verdict;
  if (verdict === 'Supported') {
    return (
      <span className="tl-badge tl-badge-confirmed font-semibold">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{text}</span>
      </span>
    );
  }
  if (verdict === 'Disputed') {
    return (
      <span className="tl-badge tl-badge-danger font-semibold">
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{text}</span>
      </span>
    );
  }
  return (
    <span className="tl-badge tl-badge-unknown font-semibold">
      <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}

export function SensitivityIndicator({ level }: { level: SensitivityLevel }) {
  const map: Record<SensitivityLevel, { cls: string; icon: typeof Info }> = {
    Low: {
      cls: 'tl-badge-neutral',
      icon: Info,
    },
    Moderate: {
      cls: 'tl-badge-inferred',
      icon: Info,
    },
    High: {
      cls: 'tl-badge-unknown',
      icon: AlertTriangle,
    },
    Critical: {
      cls: 'tl-badge-danger',
      icon: ShieldAlert,
    },
  };
  const cfg = map[level];
  const Icon = cfg.icon;

  return (
    <span className={`tl-badge ${cfg.cls}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{level}</span>
    </span>
  );
}

export function ReversibilityIndicator({ level }: { level: ReversibilityLevel }) {
  const map: Record<ReversibilityLevel, string> = {
    High: 'tl-badge-confirmed',
    Moderate: 'tl-badge-inferred',
    Low: 'tl-badge-unknown',
    'Very Low': 'tl-badge-danger',
  };

  return (
    <span className={`tl-badge ${map[level]}`}>
      Reversibility: {level}
    </span>
  );
}
