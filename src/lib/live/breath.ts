// Paced breathing for Breathe (`/breathe`): the paces and the phase clock that the label, the vibration cues and the
// circle all read from one start time. From Pulse Mobile's src/live/breath.ts, itself ported from noop's analytics/
// BreathPacer.kt, BreathProtocol.kt and BreathProtocolCatalog.kt (© 2026 NoopApp, PolyForm Noncommercial 1.0.0); the
// physiological sigh follows Balban et al., Cell Reports Medicine 2023. Pure.

export type BreathStage = {
  phase: "inhale" | "hold" | "exhale";
  ms: number;
  /** What the screen says during it; PHASE_LABEL by default. */
  label?: string;
  /** The circle's size at the end of the stage: 0 empty … 1 full. It eases there from the previous stage's. */
  level: number;
};

export const PROTOCOL_IDS = ["resonance", "box", "478", "sigh"] as const;
export type BreathProtocolId = (typeof PROTOCOL_IDS)[number];

export type BreathProtocol = { id: BreathProtocolId; title: string; subtitle: string; edu: string; caution?: string; stages: BreathStage[] };

const PHASE_LABEL = { inhale: "Breathe in", hold: "Hold", exhale: "Breathe out" };

export const PROTOCOLS: readonly BreathProtocol[] = [
  {
    id: "resonance",
    title: "Resonance",
    subtitle: "5.5 breaths a minute · even in and out",
    edu: "Slow, even breathing at about 5.5 breaths a minute, close to most people’s resonance pace: the heart speeds up as you breathe in and slows as you breathe out, and at this pace that swing is at its largest. A steady way to settle.",
    stages: [
      { phase: "inhale", ms: 5_455, level: 1 },
      { phase: "exhale", ms: 5_454, level: 0 },
    ],
  },
  {
    id: "box",
    title: "Box 4-4-4-4",
    subtitle: "Square breath · steady focus",
    edu: "Box (square) breathing: inhale, hold, exhale, hold, each for 4 seconds. A structured rhythm often used for focus and settling under stress. Sit comfortably and keep the counts even.",
    stages: [
      { phase: "inhale", ms: 4_000, level: 1 },
      { phase: "hold", ms: 4_000, level: 1 },
      { phase: "exhale", ms: 4_000, level: 0 },
      { phase: "hold", ms: 4_000, level: 0 },
    ],
  },
  {
    id: "478",
    title: "4-7-8",
    subtitle: "Inhale 4 · hold 7 · exhale 8",
    edu: "Classic 4-7-8: a quiet nasal inhale for 4, hold for 7, a long mouth exhale for 8. Often used to wind down. Start with a few cycles; stop if you feel light-headed.",
    caution: "If you feel dizzy or uncomfortable, stop and breathe normally.",
    stages: [
      { phase: "inhale", ms: 4_000, level: 1 },
      { phase: "hold", ms: 7_000, level: 1 },
      { phase: "exhale", ms: 8_000, level: 0 },
    ],
  },
  {
    id: "sigh",
    title: "Physiological sigh",
    subtitle: "Two inhales · one long exhale",
    edu: "Breathe in through the nose, take a second short sip of air to fill the lungs, then let it all go slowly through the mouth. Five minutes of this cyclic sighing a day lowered stress and resting breathing rate in a Stanford study (Balban et al., 2023).",
    stages: [
      { phase: "inhale", ms: 3_000, level: 0.78 },
      { phase: "inhale", ms: 1_000, label: "Top up", level: 1 },
      { phase: "exhale", ms: 6_000, label: "Breathe out slowly", level: 0 },
    ],
  },
];

export const protocolById = (id: string) => PROTOCOLS.find((p) => p.id === id);

/** The session lengths offered, minutes. */
export const DURATIONS = [1, 3, 5] as const;

/** A session stopped sooner than this is not kept. */
export const MIN_SESSION_MS = 30_000;

/** Vibration cues: one light pulse on an inhale, two longer ones on an exhale, none on a hold. */
export const CUE = { inhale: [30], hold: null, exhale: [60, 140, 60] } as const;

const cycleMs = (stages: readonly BreathStage[]): number => stages.reduce((a, s) => a + s.ms, 0);

/**
 * A session of about `minutes`, rounded to whole breaths so it ends on an exhale (or its hold) rather than mid-breath:
 * 1 min of box is 4 breaths (64 s), 1 min of 4-7-8 is 3 (57 s). At least one breath.
 */
export function planSession(stages: readonly BreathStage[], minutes: number): { cycles: number; durationMs: number } {
  const c = cycleMs(stages);
  const cycles = Math.max(1, Math.round((minutes * 60_000) / c));
  return { cycles, durationMs: cycles * c };
}

/** Where `t` ms into the session falls: the stage's index, and the session ms it starts and ends at. */
export type PhaseAt = { stage: number; start: number; end: number };

export function phaseAt(stages: readonly BreathStage[], t: number): PhaseAt {
  const c = cycleMs(stages);
  let start = Math.floor(Math.max(0, t) / c) * c;
  for (let i = 0; ; i++) {
    const end = start + stages[i].ms;
    if (t < end || i === stages.length - 1) return { stage: i, start, end };
    start = end;
  }
}

/** Whole seconds left in the stage at `t` (4, 3, 2, 1), for the count inside the circle. */
export const secondsLeft = (p: PhaseAt, t: number): number => Math.max(1, Math.ceil((p.end - t) / 1000));

export const stageLabel = (s: BreathStage): string => s.label ?? PHASE_LABEL[s.phase];

/** "1:05" (m:ss), or "1:02:05" past an hour. */
export function clockDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
