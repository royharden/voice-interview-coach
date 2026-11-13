# Voice Interview Coach

Product source for SoftwareFactory project `bolt-voice-interview-coach`. The private wrapper one level up holds `START.md`, `CURRENT.md`, `SLOTS.md`, and `.chatexports`. Read that `START.md` for release 0.1.1, service `http://127.0.0.1:24308` epoch 3, and continuation commands.

Local run without provider keys:

```text
npm test
npm run dev
```

The browser asks a bank question, scores with the heuristic STAR policy, asks a template follow-up or moves on, and writes the session report. Durable rows are Supabase `sessions`, `turns`, and `turn_checks` when the Vite Supabase env is set. Otherwise they are stored in `localStorage` under `voice-interview-coach.durable.v1` through `src/lib/sessionStore.ts`.
