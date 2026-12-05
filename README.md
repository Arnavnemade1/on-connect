# Onconnect

Clear, sourced explanations of pediatric and adult cancer procedures, adapted to the reader. Onconnect is a prototype that helps patients, parents and caregivers understand what is happening, notices when someone is stressed or confused, and connects them with the people who can answer their questions.

> **Prototype.** Content is a draft pending clinician review. Onconnect is general education, not medical advice. It will not diagnose, give doses or discuss prognosis, and it is not a substitute for the care team.

## Who it is for

- **Adult patients**: sourced information about their own procedures and treatment.
- **Parents**: age-appropriate explanations for their child, and a way to share the child's record with the care team.
- **Physicians**: connect with a patient only when the patient accepts, and review the patient's record with consent.

## How it works

- Answers are produced by a language model, wrapped in safety rules that run before and after the model. Each answer says when it is general education only.
- The app works locally with no backend. Account sync and opt-in research sharing use Supabase.
- Research measurements are stored without answer text. Only the owner can read their own data.

## Getting started

Requirements: Node.js and npm.

```bash
npm install
cp .env.example .env.local   # then fill in the keys below
npm run dev                  # http://localhost:3000
```

### Environment variables

| Variable | Purpose |
|---|---|
| `LLM_PROVIDER` | Model provider: `gemini` or `openrouter`. |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_BASE` | Gemini provider settings. |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_BASE`, `OPENROUTER_REFERER`, `OPENROUTER_TTS_MODEL`, `OPENROUTER_STT_MODEL` | OpenRouter provider settings, including voice. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional. Account sync and research sharing. |

Without Supabase variables, the app runs in local-only mode. To set up Supabase, see [`supabase/README.md`](supabase/README.md).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server. |
| `npm run build` | Production build. |
| `npm start` | Run the production build. |
| `npm test` | Run the test suite (Vitest). |
| `npm run typecheck` | Type-check with `tsc --noEmit`. |
| `npm run check:sources` | Check the source references used in the content. |

## Project layout

- `app/`: Next.js App Router pages and API routes (`app/api/chat` is the answer pipeline).
- `components/`: shared UI.
- `lib/`: content, safety rules, the model pipeline, memory, evaluation and research tooling.
- `data/`: content and reference data.
- `supabase/`: database migrations and setup notes.
- `scripts/`: maintenance and checking scripts.
- `tests/`: unit tests.
- `DESIGN.md`: design system notes.

## Status and limits

- Content has not yet been reviewed by clinicians.
- Phase 1 evaluation is computational (scripted questions and rule-based scoring), not a study of real people.
- Any study involving children or other participants requires institutional review and consent before it begins.
