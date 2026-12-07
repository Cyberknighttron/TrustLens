# Project memory

## Product intent & audience

- **TrustLens**: web platform to evaluate online claims and understand privacy consequences of sharing personal data; final-year Computer Engineering project (research/demo use).
- Four capabilities: claim verification, privacy analysis, what-if disclosure simulation, unified trust report + history.
- Audience: examiners/academic evaluation; honesty about demo vs genuine results is a stated requirement.

## Brand personality & voice

- Honest, transparent, evidence-first tone; uncertainty is surfaced, never hidden.
- Clear distinction between demo data and genuine analysis throughout (labels like "DEMO DATA", `isDemo*` flags).

## Visual design & UX direction

- React 19 + TypeScript + Vite + Tailwind CSS 4, `lucide-react` icons, `motion` animations.
- Single-workspace app: no router; sections (Dashboard, Claim, Privacy, What-If, Report, Methodology) toggled via React state in `App.tsx` — deliberate design, no deep links.
- Loading skeletons used in Privacy view (artificial 300–360 ms delays — cosmetic only).
- Responsive by inspection; print-to-PDF via `window.print()` in report view.
- Preserve existing React + TS architecture and functionality per user instruction.

## Decisions, constraints & rationale

- Architecture: `server.ts` (Express + Vite middleware dev, serves `dist/` in prod) with one API: `POST /api/evidence/retrieve` proxying Wikipedia search/REST + DuckDuckGo Instant Answer (key-free, timeouts, dedup); `/api/health`.
- Client-side pure-TS engines: `claimVerifier.ts`, `privacyAnalyzer.ts`, `whatIfEngine.ts`, `reportBuilder.ts`; data in `src/data/sampleDataset.ts`.
- Persistence: localStorage only (`trustlens_prototype_state_v4`), 12-record cap; Supabase available in environment but unused.
- Audit classification (read-only, no code changes yet): evidence retrieval A; live claim evaluation B (keyword-overlap + 19-phrase contradiction list; topical alignment ≠ verification); demo-dataset verification C (4 fictional entities, correctly labelled); subclaim decomposition A; privacy detection A (rule-based, 7 categories, redaction guardrail for pasted real IDs); What-If B (fixed outcome templates, no propagation graph, no Compare view); unified report A; history B; demo-vs-genuine flags A.
- App seeds 3 demo analyses on first load; "Reset Demo" overwrites user history (data-loss defect).
- `@google/genai` installed but unused; `.env.example` has stale GEMINI_API_KEY/APP_URL (AI Studio template residue).
- No auth, no tests, no caching/rate limiting on evidence proxy.
- Agreed roadmap priority: (1) Supabase persistence, (2) fix reset data loss, (3) separate "dataset-match" vs "fact-confirmed" semantics, (4) NLI/LLM entailment upgrade behind server, (5) propagation graph + Compare view, (6) remove dead AI Studio config, (7) unit tests for pure engines, (8) optional auth/caching/URL content fetch.
- Constraints: no modifications/installs until user approves roadmap items; never fabricate functionality or results; demo data excluded from any paper statistics.
- Research-paper requirements: separate benchmark claim set with ground truth, inter-rater agreement for privacy labels, config comparisons (rule-based vs NLI), ablation of contradiction markers, honest system-boundary statement.

## Open questions & assumptions

- Awaiting user approval of which roadmap items to implement.
- Assumed Gemini dependency is dead weight — either remove it or actually use it (user to decide).
- Whether persistence should use anonymous session IDs or full Supabase auth is undecided.
- Whether URL inputs should fetch page content (currently keyword-only) is undecided.