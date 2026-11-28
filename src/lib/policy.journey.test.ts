import { describe, expect, it } from "vitest";
import { heuristicShouldEnd, heuristicStar } from "./heuristic";
import { computeEndProb, decideTurn, needsFollowUp, shouldEndTurn } from "./policy";

const settings = { minPauseMs: 700, maxPauseMs: 4000 };

describe("shipped turn policy", () => {
  it("ends only when finished times one minus mid-sentence crosses the threshold", () => {
    const keep = computeEndProb(0.8, 0.25);
    expect(keep).toBeCloseTo(0.8 * (1 - 0.25), 10);
    expect(shouldEndTurn(keep, 0.75)).toBe(false);

    const end = computeEndProb(0.9, 0.1);
    expect(end).toBeCloseTo(0.81, 10);
    expect(shouldEndTurn(end, 0.75)).toBe(true);
    expect(shouldEndTurn(0.75, 0.75)).toBe(true);
  });

  it("keeps listening under the minimum pause and ends on the max-silence safety net", () => {
    expect(
      decideTurn({ wordsSoFar: 12, silenceMs: 400, inFlight: false, sinceLastCheck: 1000 }, settings),
    ).toEqual({ action: "wait" });

    expect(
      decideTurn({ wordsSoFar: 12, silenceMs: 800, inFlight: false, sinceLastCheck: 800 }, settings),
    ).toEqual({ action: "send_check" });

    expect(
      decideTurn({ wordsSoFar: 2, silenceMs: 4000, inFlight: true, sinceLastCheck: 0 }, settings),
    ).toEqual({ action: "end_turn", reason: "max_silence", endReason: "max_silence" });
  });

  it("heuristic end-of-turn rejects short answers, short silence, and trailing fillers", () => {
    expect(heuristicShouldEnd("I fixed the checkout bug today", 1600)).toBe(true);
    expect(heuristicShouldEnd("I fixed the checkout bug and", 1600)).toBe(false);
    expect(heuristicShouldEnd("I fixed it", 2000)).toBe(false);
    expect(heuristicShouldEnd("I fixed the checkout bug today", 1000)).toBe(false);
    expect(heuristicShouldEnd("I fixed the checkout bug um", 2000)).toBe(false);
  });
});

describe("shipped heuristic STAR policy", () => {
  it("asks a follow-up on a weak answer and moves on when every STAR part is present", () => {
    const weak = heuristicStar("Tell me about a bug you fixed.", "Things were fine.");
    expect(weak.situation?.score).toBe(0);
    expect(weak.task?.score).toBe(0);
    expect(weak.action?.score).toBe(0);
    expect(weak.result?.score).toBe(0);
    expect(needsFollowUp(weak, weak.answerType?.confidence, false)).toBe("situation");

    const strong = heuristicStar(
      "Tell me about a time you fixed a critical production bug.",
      "When I worked at the company last year we had an outage. I was responsible for the recovery. I built the patch and I decided to ship it. Errors reduced 12% and we shipped the fix the same night so the team could rest well.",
    );
    expect(strong.situation?.score).toBe(3);
    expect(strong.task?.score).toBe(2);
    expect(strong.action?.score).toBe(3);
    expect(strong.result?.score).toBe(3);
    expect(strong.answerType?.choice).toBe("real_example");
    expect(needsFollowUp(strong, strong.answerType?.confidence, false)).toBeNull();
    expect(needsFollowUp(weak, weak.answerType?.confidence, true)).toBeNull();
  });
});
