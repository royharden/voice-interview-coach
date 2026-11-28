import { describe, expect, it } from "vitest";
import { heuristicStar } from "./heuristic";
import { computeComposite, needsFollowUp } from "./policy";
import { createKvStore, parseDurableDb, type Kv } from "./sessionStore";
import { DEFAULT_SETTINGS, type SessionConfig, type TurnCheck, type TurnState } from "./types";

function memoryKv(initial: string | null = null): Kv & { raw: () => string | null } {
  let value = initial;
  return {
    read: () => value,
    write: (next) => {
      value = next;
    },
    raw: () => value,
  };
}

const config: SessionConfig = {
  role: "Software Engineer",
  seniority: "Mid-level",
  interviewType: "behavioral",
  jobDescription: "",
  questionCount: 3,
  interviewerMode: "mock",
  voice: "browser",
  settings: DEFAULT_SETTINGS,
};

describe("shipped durable session store", () => {
  it("writes a session, turn, and turn check that a new store reads back", () => {
    const kv = memoryKv();
    const writer = createKvStore(kv);
    const question = "Tell me about a time you fixed a critical production bug.";
    const transcript =
      "When I worked at the company last year we had an outage. I was responsible for the recovery. I built the patch and I decided to ship it. Errors reduced 12% and we shipped the fix the same night.";
    const star = heuristicStar(question, transcript);
    const composite = computeComposite(star, DEFAULT_SETTINGS.weights).composite;
    const check: TurnCheck = {
      tMs: 1400,
      words: 8,
      finishedP: 0.1,
      midSentenceP: 0.1,
      endProb: 0.09,
      latencyMs: 0,
      inputTokens: null,
      costUsd: null,
      decision: "keep_listening",
    };
    const turn: TurnState = {
      idx: 0,
      kind: "question",
      question,
      transcript,
      startedAt: 1_700_000_000_000,
      endedAt: 1_700_000_004_000,
      endReason: "manual",
      durationMs: 4000,
      wpm: 90,
      fillerCount: 1,
      star,
      composite: composite ?? undefined,
      targetDimension: needsFollowUp(star, star.answerType?.confidence, false),
    };

    return writer.insertSession(config).then(async (sessionId) => {
      expect(sessionId).toBeTruthy();
      const turnId = await writer.insertTurn(sessionId as string, turn, [check]);
      expect(turnId).toBeTruthy();

      const reader = createKvStore(memoryKv(kv.raw()));
      const bundle = await reader.readBundle(sessionId as string);
      expect(bundle?.session.role).toBe("Software Engineer");
      expect(bundle?.session.interviewer_mode).toBe("mock");
      expect(bundle?.session.overall_score).toBeNull();
      expect(bundle?.turns).toHaveLength(1);
      expect(bundle?.turns[0].question).toBe(question);
      expect(bundle?.turns[0].transcript).toBe(transcript);
      expect(bundle?.turns[0].end_reason).toBe("manual");
      expect(bundle?.turns[0].composite).toBe(composite);
      expect(bundle?.turn_checks).toHaveLength(1);
      expect(bundle?.turn_checks[0].turn_id).toBe(turnId);
      expect(bundle?.turn_checks[0].decision).toBe("keep_listening");
      expect(bundle?.turn_checks[0].end_prob).toBe(0.09);
      expect(parseDurableDb(kv.raw()).turn_checks[0].words).toBe(8);
    });
  });
});
