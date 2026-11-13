import type { FeedbackResult, StarResult } from "./types";

// Same bank and templates as supabase/functions/interviewer. Order is stable
// so a local run without the edge function still asks the documented questions.
const QUESTION_BANK: Record<string, string[]> = {
  behavioral: [
    "Tell me about a time you fixed a critical production bug.",
    "Describe a situation where you disagreed with a teammate. How did you resolve it?",
    "Tell me about a project you're most proud of. What was your role?",
    "Describe a time you had to learn something new quickly under deadline pressure.",
    "Tell me about a time you received hard feedback. What did you do with it?",
    "Describe a time when you had to prioritize between two urgent tasks.",
    "Tell me about a failure and what you learned from it.",
  ],
  frontend: [
    "Walk me through how you'd make a slow page load faster. Where do you start?",
    "Tell me about a time you had to refactor a messy component. How did you approach it?",
    "Describe how you'd design a complex form with many dynamic fields and validation.",
    "Tell me about a tricky cross-browser or accessibility issue you've solved.",
    "How would you decide what state belongs in a global store versus local component state?",
  ],
  pm: [
    "Tell me about a time you shipped a feature that didn't move the metric. What did you do next?",
    "How do you decide what NOT to build when everything seems important?",
    "Describe a time you aligned stakeholders who wanted conflicting things.",
    "Tell me about a time you used data to change a roadmap decision.",
    "How would you prioritize a bug fix against a revenue feature in the same sprint?",
  ],
  data: [
    "Tell me about an analysis you did that changed a decision. What made it convincing?",
    "Describe a time you found a data quality problem. How did you handle it?",
    "How would you design an experiment to know if a feature actually worked?",
    "Tell me about a time you had to explain a complex finding to a non-technical audience.",
  ],
};

const FOLLOW_UP_TEMPLATES: Record<string, string> = {
  situation: "Can you set the scene a bit more? What was going on, and why did it matter?",
  task: "What exactly were YOU responsible for in that situation?",
  action: "Walk me through the specific steps you took, and why those steps?",
  result: "What changed because of that, and how did you measure it?",
  relevance: "Let's tie this back to the question I asked — how does what you described answer it directly?",
};

const QUESTION_POOL_KEYS = ["behavioral", "frontend", "pm", "data"];

export function bankFor(interviewType: string): string[] {
  if (interviewType === "behavioral") return QUESTION_BANK.behavioral;
  if (interviewType === "frontend") return [...QUESTION_BANK.behavioral.slice(0, 2), ...QUESTION_BANK.frontend];
  if (interviewType === "pm") return [...QUESTION_BANK.behavioral.slice(0, 2), ...QUESTION_BANK.pm];
  if (interviewType === "data") return [...QUESTION_BANK.behavioral.slice(0, 2), ...QUESTION_BANK.data];
  return QUESTION_POOL_KEYS.flatMap((k) => QUESTION_BANK[k]);
}

export function localQuestions(interviewType: string, count: number, used: ReadonlySet<string>): string[] {
  const pool = bankFor(interviewType);
  const fresh = pool.filter((q) => !used.has(q));
  return (fresh.length ? fresh : pool).slice(0, Math.max(0, count));
}

export function localFollowUp(targetDimension: string): string {
  return FOLLOW_UP_TEMPLATES[targetDimension] ?? FOLLOW_UP_TEMPLATES.action;
}

const LABELS: Record<string, string> = {
  situation: "setting the situation",
  task: "stating your own responsibility",
  action: "describing concrete actions",
  result: "giving measured results",
};

export function localFeedback(
  turns: Array<{ question: string; composite?: number | null; star?: StarResult }>,
): FeedbackResult {
  const answered = turns.filter((t) => t.composite != null);
  if (answered.length === 0) {
    return { feedback: "No scored answers in this session.", source: "template" };
  }

  const strengths: string[] = [];
  const improvements: string[] = [];
  for (const label of Object.keys(LABELS)) {
    let total = 0;
    let n = 0;
    for (const t of answered) {
      const dim = t.star?.[label as "situation" | "task" | "action" | "result"];
      if (dim?.score != null) {
        total += dim.score;
        n++;
      }
    }
    if (n === 0) continue;
    const avg = total / n;
    if (avg >= 1.5) strengths.push(`${LABELS[label]} (avg ${avg.toFixed(1)}/3)`);
    else improvements.push(`${LABELS[label]} — scores averaged ${avg.toFixed(1)}/3, so interviewers heard too little here`);
  }

  const weakest = [...answered].sort((a, b) => (a.composite ?? 0) - (b.composite ?? 0))[0];
  const stronger = weakest
    ? `Stronger answer for "${weakest.question}": state the situation in one sentence, name what you personally owned, list 2–3 concrete actions with your reasoning, then close with a measured result (numbers, timeline, or who confirmed it). Your current answer scored ${weakest.composite?.toFixed(0)}/100 on the STAR composite.`
    : "";
  const parts = [
    `Strengths: ${strengths.length ? strengths.join("; ") : "none scored above the midpoint yet — keep practicing."}`,
    `Top improvements: ${improvements.length ? improvements.join("; ") + "." : "Refine timing — your structure is working, tighten delivery."}`,
    stronger,
  ];
  return { feedback: parts.filter(Boolean).join("\n\n"), source: "template" };
}
