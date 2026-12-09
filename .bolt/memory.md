# Project memory

## Product intent & audience

- **TrustLens**: web platform to evaluate online claims and understand privacy consequences of sharing personal data; final-year Computer Engineering project (research/demo use).
- Four capabilities: claim verification, privacy analysis, what-if disclosure simulation, unified trust report + history.
- Audience: examiners/academic evaluation; honesty about demo vs genuine results is a stated requirement.

## Brand personality & voice

- Honest, transparent, evidence-first tone; uncertainty is surfaced, never hidden.
- Clear distinction between demo data and genuine analysis throughout ("DEMO DATA" labels, `isDemoContent` flag).

## Visual design & UX direction

- React 19 + TypeScript + Vite + Tailwind CSS 4, `lucide-react` icons, `motion` animations.
- Single-workspace app: no router; sections (Dashboard, Claim, Privacy, What-If, Report, Methodology) toggled via React state in `App.tsx` — deliberate design, no deep links.
- Loading skeletons in Privacy view (artificial 300–360 ms delays — cosmetic only).
- Responsive by inspection; print-to-PDF via `window.print()` in report view.
- Reset Demo flow now uses confirm/cancel buttons and reports count of preserved user reports.

## Decisions, constraints & rationale

- Architecture: `server.ts` (Express + Vite middleware dev, serves `dist/` in prod) with one API: `POST /api/evidence/retrieve` proxying Wikipedia search/REST + DuckDuckGo Instant Answer (key-free, timeouts, dedup); `/api/health`.
- Client-side pure-TS engines: `claimVerifier.ts`, `privacyAnalyzer.ts`, `whatIfEngine.ts`, `reportBuilder.ts`; data in `src/data/sampleDataset.ts`.
- Persistence: localStorage only (`trustlens_prototype_state_v4`), 12-record cap.
- Audit grading (read-only, pre-fix): evidence retrieval A; claim evaluation B; demo-dataset verification C; subclaim decomposition A; privacy detection A (rule-based, 7 categories, redaction guardrail); What-If B; unified report A; history B; demo-vs-genuine flags A.
- App seeds 3 demo analyses on first load.
- `@google/genai` installed but unused; `.env.example` has stale GEMINI_API_KEY/APP_URL (AI Studio template residue).
- No auth, no caching/rate limiting on evidence proxy.
- **Phase 1 roadmap items completed and validated** (64/64 Vitest tests, lint clean, build 357 kB):
  1. Reset Demo data-loss fixed — preserves user-generated analyses, only refreshes demo state.
  2. Semantics fix: demo-dataset matches are always INFERRED, never CONFIRMED; explanations state fictional-record match; Methodology CONFIRMED definition updated to forbid this.
  3. Unified `isDemoContent` heuristic (DEMO DATA markers + `.example` domains) drives both report and history demo flags; replaced unreliable per-record detection.
  4. UI badges: "Demo dataset match — not real-world fact verification" in `ClaimVerificationView` and `UnifiedReportView`.
  5. Test suite added (`tests/`, Vitest as dev dependency only): 64 deterministic tests — claim 19, privacy 21, what-if 13, report 11; no network calls. Three initial test failures were wrong test expectations, not engine bugs.
- Remaining roadmap: Supabase persistence; NLI/LLM entailment upgrade behind server; propagation graph + Compare view; remove dead AI Studio config; optional auth/caching/URL content fetch.
- Constraints: never fabricate functionality or results; demo data excluded from any paper statistics; awaiting approval before Phase 2.
- Known residual limitations: claim evaluation still keyword-overlap + contradiction markers; dashboard "Latest Uncertainty Mix" may derive from a demo record (tag shown in table, not on stat card); WebSocket errors in sandbox diagnostics are Vite hot-reload noise.

## Open questions & assumptions

- Awaiting user review/approval of Phase 1 before starting Phase 2 (next: Supabase persistence per roadmap).
- Assumed Gemini dependency is dead weight — remove or use it (user to decide).
- Persistence design undecided: anonymous session IDs vs full Supabase auth.
- Whether URL inputs should fetch page content (currently keyword-only) is undecided.