# Voice Interview Coach

Local run without provider keys:

```text
npm test
npm run dev
```

The browser asks a bank question, scores with the heuristic STAR policy, asks a template follow-up or moves on, and writes the session report. Durable rows are Supabase `sessions`, `turns`, and `turn_checks` when the Vite Supabase env is set. Otherwise they are stored in `localStorage` under `voice-interview-coach.durable.v1` through `src/lib/sessionStore.ts`.
