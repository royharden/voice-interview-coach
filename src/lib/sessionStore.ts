import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionConfig, TurnCheck, TurnState } from "./types";
import { supabase } from "./supabaseClient";

export const DURABLE_STORAGE_KEY = "voice-interview-coach.durable.v1";

const LIMITS = {
  role: 200,
  seniority: 40,
  interviewType: 40,
  jobDescription: 2000,
  question: 1000,
  transcript: 20_000,
  settingsBytes: 4096,
  starBytes: 16384,
};

export interface SessionRow {
  id: string;
  role: string;
  seniority: string;
  interview_type: string;
  job_description: string | null;
  settings: SessionConfig["settings"] | null;
  interviewer_mode: "live" | "mock";
  overall_score: null;
  feedback: null;
  created_at: string;
}

export interface TurnRow {
  id: string;
  session_id: string;
  idx: number;
  kind: "question" | "follow_up";
  question: string;
  transcript: string | null;
  started_at: string | null;
  ended_at: string | null;
  end_reason: "jev" | "max_silence" | "manual" | null;
  duration_ms: number | null;
  wpm: number | null;
  filler_count: number | null;
  star: TurnState["star"] | null;
  composite: number | null;
  jev_response: unknown;
  created_at: string;
}

export interface CheckRow {
  id: string;
  turn_id: string;
  t_ms: number;
  words: number;
  finished_p: number;
  mid_sentence_p: number;
  end_prob: number;
  latency_ms: number;
  input_tokens: number | null;
  cost_usd: number | null;
  decision: TurnCheck["decision"];
  created_at: string;
}

export interface DurableDb {
  sessions: SessionRow[];
  turns: TurnRow[];
  turn_checks: CheckRow[];
}

export interface SessionBundle {
  session: SessionRow;
  turns: TurnRow[];
  turn_checks: CheckRow[];
}

export interface SessionStore {
  insertSession(config: SessionConfig): Promise<string | null>;
  insertTurn(sessionId: string, turn: TurnState, checks: TurnCheck[]): Promise<string | null>;
  readBundle(sessionId: string): Promise<SessionBundle | null>;
}

export interface Kv {
  read(): string | null;
  write(value: string): void;
}

function emptyDb(): DurableDb {
  return { sessions: [], turns: [], turn_checks: [] };
}

export function parseDurableDb(raw: string | null): DurableDb {
  if (!raw) return emptyDb();
  const parsed = JSON.parse(raw) as DurableDb;
  if (!parsed || !Array.isArray(parsed.sessions) || !Array.isArray(parsed.turns) || !Array.isArray(parsed.turn_checks)) {
    throw new Error("durable session store is corrupt");
  }
  return parsed;
}

function bytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function requireRange(name: string, value: number, min: number, max: number) {
  if (value < min || value > max) throw new Error(`${name} out of range`);
}

function clip(text: string, max: number): string {
  return text.slice(0, max);
}

export function createKvStore(kv: Kv): SessionStore {
  const load = () => parseDurableDb(kv.read());
  const save = (db: DurableDb) => kv.write(JSON.stringify(db));

  return {
    async insertSession(config) {
      const role = clip(config.role, LIMITS.role);
      const seniority = clip(config.seniority, LIMITS.seniority);
      const interviewType = clip(config.interviewType, LIMITS.interviewType);
      if (!role || !seniority || !interviewType) throw new Error("session fields required");
      if (config.interviewerMode !== "live" && config.interviewerMode !== "mock") {
        throw new Error("interviewer_mode rejected");
      }
      const job = config.jobDescription ? clip(config.jobDescription, LIMITS.jobDescription) : null;
      if (config.settings && bytes(config.settings) > LIMITS.settingsBytes) throw new Error("settings too large");
      const row: SessionRow = {
        id: crypto.randomUUID(),
        role,
        seniority,
        interview_type: interviewType,
        job_description: job,
        settings: config.settings ?? null,
        interviewer_mode: config.interviewerMode,
        overall_score: null,
        feedback: null,
        created_at: new Date().toISOString(),
      };
      const db = load();
      db.sessions.push(row);
      save(db);
      return row.id;
    },

    async insertTurn(sessionId, turn, checks) {
      const db = load();
      if (!db.sessions.some((s) => s.id === sessionId)) throw new Error("unknown session");
      requireRange("idx", turn.idx, 0, 200);
      if (turn.kind !== "question" && turn.kind !== "follow_up") throw new Error("kind rejected");
      const question = clip(turn.question, LIMITS.question);
      if (!question) throw new Error("question required");
      const transcript = turn.transcript ? clip(turn.transcript, LIMITS.transcript) : null;
      if (turn.endReason && !["jev", "max_silence", "manual"].includes(turn.endReason)) {
        throw new Error("end_reason rejected");
      }
      if (turn.wpm != null) requireRange("wpm", turn.wpm, 0, 1_000_000);
      if (turn.composite != null) requireRange("composite", turn.composite, 0, 100);
      if (turn.star && bytes(turn.star) > LIMITS.starBytes) throw new Error("star too large");
      const jev = (turn.star?.raw as object) ?? null;
      if (jev && bytes(jev) > LIMITS.starBytes) throw new Error("jev_response too large");
      const turnRow: TurnRow = {
        id: crypto.randomUUID(),
        session_id: sessionId,
        idx: turn.idx,
        kind: turn.kind,
        question,
        transcript,
        started_at: new Date(turn.startedAt).toISOString(),
        ended_at: turn.endedAt ? new Date(turn.endedAt).toISOString() : null,
        end_reason: turn.endReason ?? null,
        duration_ms: turn.durationMs ?? null,
        wpm: turn.wpm ?? null,
        filler_count: turn.fillerCount ?? null,
        star: turn.star ?? null,
        composite: turn.composite ?? null,
        jev_response: jev,
        created_at: new Date().toISOString(),
      };
      const checkRows: CheckRow[] = checks.map((c) => {
        requireRange("finished_p", c.finishedP, 0, 1);
        requireRange("mid_sentence_p", c.midSentenceP, 0, 1);
        requireRange("end_prob", c.endProb, 0, 1);
        if (c.costUsd != null) requireRange("cost_usd", c.costUsd, 0, 100);
        if (!["keep_listening", "end_turn", "stale", "aborted"].includes(c.decision)) {
          throw new Error("decision rejected");
        }
        return {
          id: crypto.randomUUID(),
          turn_id: turnRow.id,
          t_ms: Math.round(c.tMs),
          words: c.words,
          finished_p: c.finishedP,
          mid_sentence_p: c.midSentenceP,
          end_prob: c.endProb,
          latency_ms: c.latencyMs,
          input_tokens: c.inputTokens,
          cost_usd: c.costUsd,
          decision: c.decision,
          created_at: new Date().toISOString(),
        };
      });
      db.turns.push(turnRow);
      db.turn_checks.push(...checkRows);
      save(db);
      return turnRow.id;
    },

    async readBundle(sessionId) {
      const db = load();
      const session = db.sessions.find((s) => s.id === sessionId);
      if (!session) return null;
      const turns = db.turns.filter((t) => t.session_id === sessionId);
      const turnIds = new Set(turns.map((t) => t.id));
      return {
        session,
        turns,
        turn_checks: db.turn_checks.filter((c) => turnIds.has(c.turn_id)),
      };
    },
  };
}

export function browserSessionStore(): SessionStore {
  return createKvStore({
    read: () => localStorage.getItem(DURABLE_STORAGE_KEY),
    write: (value) => localStorage.setItem(DURABLE_STORAGE_KEY, value),
  });
}

export function supabaseSessionStore(client: SupabaseClient): SessionStore {
  return {
    async insertSession(config) {
      const { data, error } = await client
        .from("sessions")
        .insert({
          role: config.role.slice(0, LIMITS.role),
          seniority: config.seniority.slice(0, LIMITS.seniority),
          interview_type: config.interviewType.slice(0, LIMITS.interviewType),
          job_description: config.jobDescription.slice(0, LIMITS.jobDescription) || null,
          settings: config.settings,
          interviewer_mode: config.interviewerMode,
        })
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data?.id ?? null;
    },

    async insertTurn(sessionId, turn, checks) {
      const { data, error } = await client
        .from("turns")
        .insert({
          session_id: sessionId,
          idx: turn.idx,
          kind: turn.kind,
          question: turn.question.slice(0, LIMITS.question),
          transcript: turn.transcript.slice(0, LIMITS.transcript) || null,
          started_at: new Date(turn.startedAt).toISOString(),
          ended_at: turn.endedAt ? new Date(turn.endedAt).toISOString() : null,
          end_reason: turn.endReason ?? null,
          duration_ms: turn.durationMs ?? null,
          wpm: turn.wpm ?? null,
          filler_count: turn.fillerCount ?? null,
          star: turn.star ?? null,
          composite: turn.composite ?? null,
          jev_response: (turn.star?.raw as object) ?? null,
        })
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data?.id) return null;
      if (checks.length) {
        const rows = checks.map((c) => ({
          turn_id: data.id,
          t_ms: Math.round(c.tMs),
          words: c.words,
          finished_p: c.finishedP,
          mid_sentence_p: c.midSentenceP,
          end_prob: c.endProb,
          latency_ms: c.latencyMs,
          input_tokens: c.inputTokens,
          cost_usd: c.costUsd,
          decision: c.decision,
        }));
        const inserted = await client.from("turn_checks").insert(rows);
        if (inserted.error) throw new Error(inserted.error.message);
      }
      return data.id;
    },

    async readBundle(sessionId) {
      const sessionRes = await client.from("sessions").select("*").eq("id", sessionId).maybeSingle();
      if (sessionRes.error) throw new Error(sessionRes.error.message);
      if (!sessionRes.data) return null;
      const turnsRes = await client.from("turns").select("*").eq("session_id", sessionId).order("idx");
      if (turnsRes.error) throw new Error(turnsRes.error.message);
      const turns = (turnsRes.data ?? []) as TurnRow[];
      const ids = turns.map((t) => t.id);
      let checks: CheckRow[] = [];
      if (ids.length) {
        const checksRes = await client.from("turn_checks").select("*").in("turn_id", ids);
        if (checksRes.error) throw new Error(checksRes.error.message);
        checks = (checksRes.data ?? []) as CheckRow[];
      }
      return { session: sessionRes.data as SessionRow, turns, turn_checks: checks };
    },
  };
}

export function openAppStore(): SessionStore | null {
  if (supabase) return supabaseSessionStore(supabase);
  if (typeof localStorage !== "undefined") return browserSessionStore();
  return null;
}
