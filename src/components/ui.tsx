import { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Level 1 surface: Primary analytical container panel.
 */
export function Panel({
  children,
  className,
  printable = false,
  ...rest
}: HTMLAttributes<HTMLElement> & {
  children: ReactNode;
  printable?: boolean;
}) {
  return (
    <section
      className={joinClasses('tl-panel', printable && 'print-card', className)}
      {...rest}
    >
      {children}
    </section>
  );
}

/**
 * Level 2 surface: Recessed panel for subclaims, evidence excerpts, and form previews.
 */
export function RecessedPanel({
  children,
  className,
  printable = false,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  printable?: boolean;
}) {
  return (
    <div
      className={joinClasses('tl-recessed', printable && 'print-card', className)}
      {...rest}
    >
      {children}
    </div>
  );
}

/**
 * Level 3 surface: Flat content section separated by a crisp hairline divider.
 */
export function FlatSection({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
}) {
  return (
    <div className={joinClasses('tl-section-flat', className)} {...rest}>
      {children}
    </div>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';
export type ButtonSize = 'sm' | 'md';

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent-primary)] text-white border border-[var(--accent-border)] hover:bg-[var(--accent-hover)] hover:border-[var(--accent-hover)]',
  secondary:
    'bg-[var(--bg-elevated)] text-slate-200 border border-[var(--border-strong)] hover:bg-slate-800 hover:text-white',
  ghost:
    'bg-transparent text-slate-300 border border-[var(--border-subtle)] hover:bg-slate-800/60 hover:text-slate-100',
};

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-9 px-4 text-[13px] gap-2',
};

/**
 * Standardized interactive button using Steel Cobalt for primary actions.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      type={type}
      className={joinClasses(
        'tl-focus-ring inline-flex items-center justify-center rounded-md font-medium transition-colors duration-150 whitespace-nowrap shrink-0 disabled:opacity-55 disabled:pointer-events-none',
        BUTTON_VARIANT_CLASSES[variant],
        BUTTON_SIZE_CLASSES[size],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export type NoticeTone = 'info' | 'warning' | 'danger' | 'neutral';

const NOTICE_TONE_CLASSES: Record<NoticeTone, string> = {
  info: 'tl-notice-info',
  warning: 'tl-notice-warning',
  danger: 'tl-notice-danger',
  neutral: 'tl-notice-neutral',
};

const NOTICE_ICONS: Record<NoticeTone, typeof Info> = {
  info: Info,
  warning: AlertTriangle,
  danger: AlertCircle,
  neutral: Info,
};

/**
 * Left-accented analytical notice banner for verification boundaries, guardrails, and errors.
 */
export function NoticeBanner({
  tone = 'info',
  role,
  className,
  children,
}: {
  tone?: NoticeTone;
  role?: 'alert' | 'status';
  className?: string;
  children: ReactNode;
}) {
  const Icon = NOTICE_ICONS[tone];
  return (
    <div role={role} className={joinClasses('tl-notice', NOTICE_TONE_CLASSES[tone], className)}>
      <Icon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Explicit DEMO DATA identifier badge, high-contrast in both dark mode and print.
 */
export function DemoBadge({
  label = 'DEMO DATA',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span className={joinClasses('tl-badge tl-badge-neutral font-mono uppercase', className)}>
      {label}
    </span>
  );
}
