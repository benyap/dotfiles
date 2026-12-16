// This is the optional Firstmate v1 presentation contract, not a startup runner.
export const STARTUP_EVENT = "firstmate:startup-presentation:v1";
export const OUTCOME_ENTRY = "dotfiles-firstmate-startup-outcome";
export type Outcome = "ready" | "attention" | "unobserved" | "hidden";
export type Identity = {
  version: 1;
  sessionId: string;
  attemptId: string;
  source: "startup" | "clear" | "resume" | "fork" | "reload";
};
export type Snapshot = Identity & {
  phase: "pending" | "result";
  result: null | { kind: "ready"; raw: string } |
    { kind: "empty" | "failed" | "ineligible" | "cancelled" };
  ownership: "owned" | "missing" | "other";
  completed: boolean;
};

export function validIdentity(value: unknown): value is Identity {
  if (!value || typeof value !== "object") return false;
  const v = value as Identity;
  return v.version === 1 && typeof v.sessionId === "string" && !!v.sessionId &&
    typeof v.attemptId === "string" && !!v.attemptId &&
    ["startup", "clear", "resume", "fork", "reload"].includes(v.source);
}

export function validSnapshot(value: unknown, identity: Identity): value is Snapshot {
  if (!validIdentity(value)) return false;
  const v = value as Snapshot;
  if (v.sessionId !== identity.sessionId || v.attemptId !== identity.attemptId ||
      v.source !== identity.source || !["pending", "result"].includes(v.phase) ||
      !["owned", "missing", "other"].includes(v.ownership) || typeof v.completed !== "boolean") return false;
  if (v.phase === "pending") return v.result === null;
  if (v.result === null) return v.source === "reload";
  if (!v.result || typeof v.result !== "object") return false;
  return v.result.kind === "ready" ? typeof v.result.raw === "string" :
    ["empty", "failed", "ineligible", "cancelled"].includes(v.result.kind);
}

export function startupOutcome(snapshot: Snapshot, previous?: Outcome): Outcome {
  const result = snapshot.result;
  if (result?.kind === "ineligible" || result?.kind === "cancelled") return "hidden";
  // Completion records alone cannot prove a new attempt succeeded. Reload has
  // no new native result; only this session's previously observed outcome helps.
  if (result === null) {
    if (previous === "attention") return "attention";
    if (previous === "ready") return snapshot.ownership === "owned" && snapshot.completed ? "ready" : "attention";
    return "unobserved";
  }
  if (result.kind !== "ready" || !result.raw.trim() || snapshot.ownership !== "owned" || !snapshot.completed) return "attention";
  // Normal full and re-emitted digests mention these words in guidance. Only
  // actual banner lines from the digest and delivery owners mark truncation.
  return /^(?:●  STARTUP TRUNCATED\b|PI SESSION-START DELIVERY TRUNCATED\b)/m.test(result.raw)
    ? "attention" : "ready";
}

export function savedOutcome(entries: readonly unknown[], sessionId: string): Outcome | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i] as { type?: unknown; customType?: unknown; data?: { version?: unknown; sessionId?: unknown; outcome?: unknown } } | null;
    if (entry?.type !== "custom" || entry.customType !== OUTCOME_ENTRY) continue;
    const data = entry.data;
    if (data?.version === 1 && data.sessionId === sessionId &&
        (data.outcome === "ready" || data.outcome === "attention")) return data.outcome;
  }
  return undefined;
}
