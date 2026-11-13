import { expect, it } from "vitest";
import { createKvStore, type Kv } from "./sessionStore";
import { DEFAULT_SETTINGS, type SessionConfig, type TurnCheck, type TurnState } from "./types";
import fs from "node:fs";

const file = process.env.VIC_DURABLE_FILE;

function fileKv(path: string): Kv {
  return {
    read: () => (fs.existsSync(path) ? fs.readFileSync(path, "utf8") : null),
    write: (value) => fs.writeFileSync(path, value),
  };
}

it.skipIf(!file)("writes the durable file the restart process reads", async () => {
  const config: SessionConfig = {
    role: "Software Engineer",
    seniority: "Mid-level",
    interviewType: "behavioral",
    jobDescription: "synthetic local interview",
    questionCount: 3,
    interviewerMode: "mock",
    voice: "browser",
    settings: DEFAULT_SETTINGS,
  };
  const turn: TurnState = {
    idx: 0,
    kind: "question",
    question: "Tell me about a time you fixed a critical production bug.",
    transcript: "When I worked on call we had a checkout bug. I was responsible for the rollback. I built the patch. Errors reduced 12%.",
    startedAt: 1_700_000_000_000,
    endedAt: 1_700_000_005_000,
    endReason: "jev",
    durationMs: 5000,
    wpm: 80,
    fillerCount: 0,
    composite: 40,
  };
  const check: TurnCheck = {
    tMs: 1600,
    words: 12,
    finishedP: 0.9,
    midSentenceP: 0.1,
    endProb: 0.81,
    latencyMs: 0,
    inputTokens: null,
    costUsd: null,
    decision: "end_turn",
  };
  const store = createKvStore(fileKv(file as string));
  const sessionId = await store.insertSession(config);
  const turnId = await store.insertTurn(sessionId as string, turn, [check]);
  fs.writeFileSync(
    `${file}.request.json`,
    JSON.stringify({ sessionId, turnId, question: turn.question, transcript: turn.transcript, decision: check.decision, endProb: check.endProb }),
  );
  expect(sessionId).toBeTruthy();
  expect(turnId).toBeTruthy();
});
