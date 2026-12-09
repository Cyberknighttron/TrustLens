import { useTheme } from '../context/ThemeContext';
import {
  BookOpen,
  FileCheck2,
  FileText,
  GitBranch,
  LayoutDashboard,
  ShieldCheck,
  Shield,
  Sun,
  Moon,
  X,
} from 'lucide-react';

export type NavSection =
  | 'dashboard'
  | 'claim'
  | 'privacy'
  | 'whatif'
  | 'report'
  | 'methodology';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  hasClaimResult: boolean;
  hasPrivacyResult: boolean;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'claim', label: 'Claim Verification', icon: FileCheck2 },
  { id: 'privacy', label: 'Privacy Assessment', icon: ShieldCheck },
  { id: 'whatif', label: 'What-If Analysis', icon: GitBranch },
  { id: 'report', label: 'Unified Report', icon: FileText },
  { id: 'methodology', label: 'Methodology', icon: BookOpen },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  hasClaimResult,
  hasPrivacyResult,
}: SidebarProps) {
  const { theme, toggleTheme } = useTheme();

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-rail border-r border-strong px-4 py-5">
      <div>
        <div className="flex items-center justify-between px-2 pb-6 border-b border-strong">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500/20 to-violet-500/20 border border-blue-500/30 text-blue-400">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-ink whitespace-nowrap">
              TrustLens
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden rounded-md p-1.5 text-muted hover:bg-elevated hover:text-ink transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Primary Navigation" className="mt-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const completedMark =
              (item.id === 'claim' && hasClaimResult) ||
              (item.id === 'privacy' && hasPrivacyResult);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  active
                    ? 'bg-blue-500/15 text-blue-200 border border-blue-500/30'
                    : 'text-muted hover:bg-elevated/60 hover:text-ink border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${active ? 'text-blue-400' : 'text-dim'}`}
                    aria-hidden="true"
                  />
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </span>
                {completedMark && (
                  <span className="font-mono text-[10px] text-emerald-400 shrink-0">Ready</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-strong pt-4 px-2 space-y-3">
        <p className="text-xs font-medium text-muted">Local Prototype Mode</p>
        <p className="text-xs leading-relaxed text-dim">
          Rule-based evaluation runs strictly in your browser. No external APIs or personal data storage.
        </p>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-strong bg-recessed px-3 py-2 text-xs font-medium text-muted hover:bg-elevated hover:text-ink transition-colors"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 no-print">{navContent}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
}
