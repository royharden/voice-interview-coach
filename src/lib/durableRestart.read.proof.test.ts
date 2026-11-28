import { expect, it } from "vitest";
import fs from "node:fs";
import { createKvStore, type Kv } from "./sessionStore";

const file = process.env.VIC_DURABLE_FILE;

function fileKv(path: string): Kv {
  return {
    read: () => fs.readFileSync(path, "utf8"),
    write: () => {
      throw new Error("restart reader must not write");
    },
  };
}

it.skipIf(!file)("reads the same session, turn, and turn check after process restart", async () => {
  const request = JSON.parse(fs.readFileSync(`${file}.request.json`, "utf8")) as {
    sessionId: string;
    turnId: string;
    question: string;
    transcript: string;
    decision: string;
    endProb: number;
  };
  const bundle = await createKvStore(fileKv(file as string)).readBundle(request.sessionId);
  expect(bundle?.session.id).toBe(request.sessionId);
  expect(bundle?.session.job_description).toBe("synthetic local interview");
  expect(bundle?.turns.map((t) => t.id)).toEqual([request.turnId]);
  expect(bundle?.turns[0].question).toBe(request.question);
  expect(bundle?.turns[0].transcript).toBe(request.transcript);
  expect(bundle?.turns[0].end_reason).toBe("jev");
  expect(bundle?.turn_checks).toHaveLength(1);
  expect(bundle?.turn_checks[0].turn_id).toBe(request.turnId);
  expect(bundle?.turn_checks[0].decision).toBe(request.decision);
  expect(bundle?.turn_checks[0].end_prob).toBe(request.endProb);
  expect(bundle?.turn_checks[0].finished_p).toBe(0.9);
});
