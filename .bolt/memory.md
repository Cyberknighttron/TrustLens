# Project memory

## Product intent & audience

- **TrustLens**: web platform to evaluate online claims and understand privacy consequences of sharing personal data; final-year Computer Engineering project.
- Four capabilities: claim verification, privacy analysis, what-if disclosure simulation, unified trust report + history.
- Audience: examiners/academic evaluation; honesty about demo vs genuine results is a stated requirement.

## Brand personality & voice

- Honest, transparent, evidence-first tone; uncertainty is surfaced, never hidden.
- New analyses use live evidence retrieval and a single real workspace. Historical demo reports retain explicit provenance labels.

## Visual design & UX direction

- React 19 + TypeScript + Vite + Tailwind CSS 4, `lucide-react` icons, `motion` animations.
- Single-workspace app: no router; sections (Dashboard, Claim, Privacy, What-If, Report, Methodology) toggled via React state in `App.tsx` — deliberate design, no deep links.
- Loading skeletons in Privacy view (artificial 300–360 ms delays — cosmetic only).
- Responsive by inspection; print-to-PDF via `window.print()` in report view.
- Legacy demo reports are displayed from their existing localStorage workspace; that storage key is read-only.

## Decisions, constraints & rationale

- Architecture: `server.ts` (Express + Vite middleware dev, serves `dist/` in prod) with one API: `POST /api/evidence/retrieve` proxying Wikipedia search/REST + DuckDuckGo Instant Answer (key-free, timeouts, dedup); `/api/health`.
- Client-side pure-TS engines: `claimVerifier.ts`, `privacyAnalyzer.ts`, `whatIfEngine.ts`, `reportBuilder.ts`; uncertainty definitions in `src/data/uncertaintyDefinitions.ts`.
- Persistence: one active real workspace in localStorage (`trustlens_prototype_state_v4`); legacy demo reports remain readable from `trustlens_demo_state_v1`.
- Search failures and empty results are inconclusive; failed retrieval is surfaced as unavailable and never falls back to fictional evidence.
- `@google/genai` installed but unused; `.env.example` has stale GEMINI_API_KEY/APP_URL (AI Studio template residue).
- No auth, no caching/rate limiting on evidence proxy.
- The former demo workspace, canned claims/evidence, and fictional retrieval fallback have been removed. Existing demo reports remain accessible with their original provenance.
- Remaining roadmap: Supabase persistence; NLI/LLM entailment upgrade behind server; propagation graph + Compare view; remove dead AI Studio config; optional auth/caching/URL content fetch.
- Constraints: never fabricate functionality or results; historical demo provenance must not be reclassified as real analysis.
- Known residual limitations: claim evaluation uses keyword overlap for topical relevance and does not infer semantic support or contradiction; WebSocket errors in sandbox diagnostics are Vite hot-reload noise.

## Open questions & assumptions

- Awaiting user review/approval of Phase 1 before starting Phase 2 (next: Supabase persistence per roadmap).
- Assumed Gemini dependency is dead weight — remove or use it (user to decide).
- Persistence design undecided: anonymous session IDs vs full Supabase auth.
- Whether URL inputs should fetch page content (currently keyword-only) is undecided.