/**
 * Three-Process Model of Alertness (TPMA).
 *
 * Åkerstedt, Folkard & Portin (2004), "Predictions from the three-process
 * model of alertness", Aviat Space Environ Med 75(3 Suppl):A75–83.
 *
 *   C = 2.5 · cos(2π (bodyHour − 16.8) / 24)          circadian
 *   S awake:  S → 2.4  + (S − 2.4)  · e^(−0.0353 h)  homeostatic decay
 *   S asleep: S → 14.3 − (14.3 − S) · e^(−0.381 h)   recovery
 *   W = −5.72 · e^(−1.51 h since wake)                sleep inertia
 *   A = S + C + W
 *
 * Recovery is scaled by the sleep efficiency of each slice, so a break in a
 * reclining seat during the wake maintenance zone restores far less than the
 * same minutes in a hotel bed at night. The original model's linear recovery
 * past a breakpoint is omitted. Caffeine is not modelled.
 *
 * Bands, approximate: A ≥ 10 alert, 7–10 reduced, < 7 high fatigue risk
 * (about KSS 7 or worse).
 */
import { HOUR, MIN, bodyHour } from './time';
import { SLEEP_LATENCY_MIN, propensity, type HabitHours } from './propensity';

export const S_LOWER = 2.4;
export const S_UPPER = 14.3;
export const WAKE_RATE = 0.0353;
export const SLEEP_RATE = 0.381;
export const C_AMPLITUDE = 2.5;
export const C_PEAK = 16.8;
export const INERTIA_AMPLITUDE = -5.72;
export const INERTIA_RATE = 1.51;

export const ALERT_THRESHOLD = 10;
export const RISK_THRESHOLD = 7;

/** Simulation step. */
export const STEP = 5 * MIN;

export interface SleepBout {
	startUtc: number;
	endUtc: number;
	/** Efficiency multiplier for where the sleep happens (see FACILITY_EFFICIENCY). */
	facility: number;
	/** Minutes at the start spent settling, not asleep. */
	settleMin: number;
	/** Minutes at the end spent waking up, not asleep. */
	wakeBufferMin: number;
}

export interface SimState {
	t: number;
	S: number;
	/** End of the last sleep long enough to cause inertia; null if none yet. */
	lastWakeUtc: number | null;
	/** When the pilot last woke, for the homeostatic propensity bonus. */
	awakeSince: number;
}

export interface SimContext {
	/** Body clock offset (minutes from UTC) in force at an instant. */
	bodyOffsetAt: (ms: number) => number;
	habits: HabitHours;
}

export const circadian = (bodyH: number): number =>
	C_AMPLITUDE * Math.cos((2 * Math.PI * (bodyH - C_PEAK)) / 24);

export const inertia = (hoursSinceWake: number): number =>
	INERTIA_AMPLITUDE * Math.exp(-INERTIA_RATE * hoursSinceWake);

/** Alertness for a state at its own instant. */
export const alertnessOf = (state: SimState, ctx: SimContext): number => {
	const c = circadian(bodyHour(state.t, ctx.bodyOffsetAt(state.t)));
	const w = state.lastWakeUtc === null ? 0 : inertia((state.t - state.lastWakeUtc) / HOUR);
	return state.S + c + w;
};

/** The part of a bout counted as actual sleep. */
export const countedWindow = (b: SleepBout): [number, number] => [
	b.startUtc + (b.settleMin + SLEEP_LATENCY_MIN) * MIN,
	b.endUtc - b.wakeBufferMin * MIN
];

export interface SimResult {
	state: SimState;
	/** Effective sleep minutes credited to each bout, same order as given. */
	effMin: number[];
}

/**
 * Advance `state` to `toUtc` through `bouts`. Bouts may be in any order but
 * must not overlap. `onSample` sees every step after the update.
 */
export const simulate = (
	start: SimState,
	bouts: SleepBout[],
	toUtc: number,
	ctx: SimContext,
	onSample?: (t: number, a: number, asleep: boolean) => void
): SimResult => {
	const order = bouts
		.map((b, i) => ({ b, i, w: countedWindow(b) }))
		.filter((x) => x.w[1] > x.w[0])
		.sort((a, b) => a.w[0] - b.w[0]);
	const effMin = bouts.map(() => 0);

	let { t, S, lastWakeUtc, awakeSince } = start;
	let k = 0;
	// Hours awake when the current bout began, for the propensity bonus.
	let awakeAtBoutStart = 0;
	let wasAsleep = false;
	let sleptThisBout = 0;

	while (t < toUtc) {
		const dt = Math.min(STEP, toUtc - t);
		const mid = t + dt / 2;
		while (k < order.length && order[k].w[1] <= mid) k++;
		const cur = k < order.length && order[k].w[0] <= mid ? order[k] : null;

		const dh = dt / HOUR;
		if (cur !== null) {
			if (!wasAsleep) {
				awakeAtBoutStart = (cur.w[0] - awakeSince) / HOUR;
				sleptThisBout = 0;
			}
			const off = ctx.bodyOffsetAt(mid);
			const eff = cur.b.facility * propensity(bodyHour(mid, off), ctx.habits, awakeAtBoutStart);
			S = S_UPPER - (S_UPPER - S) * Math.exp(-SLEEP_RATE * dh * eff);
			effMin[cur.i] += (dt / MIN) * eff;
			sleptThisBout += dt;
			wasAsleep = true;
		} else {
			if (wasAsleep) {
				// Waking. Short dozes are too brief to leave meaningful inertia.
				if (sleptThisBout >= 10 * MIN) lastWakeUtc = t;
				awakeSince = t;
				wasAsleep = false;
			}
			S = S_LOWER + (S - S_LOWER) * Math.exp(-WAKE_RATE * dh);
		}
		t += dt;
		if (onSample !== undefined) {
			const c = circadian(bodyHour(t, ctx.bodyOffsetAt(t)));
			const w = wasAsleep || lastWakeUtc === null ? 0 : inertia((t - lastWakeUtc) / HOUR);
			onSample(t, S + c + w, wasAsleep);
		}
	}
	if (wasAsleep) {
		// Ended mid-sleep: treat the end as the wake, which is what callers want
		// when they stop exactly at a bout's end.
		if (sleptThisBout >= 10 * MIN) lastWakeUtc = t;
		awakeSince = t;
	}
	return { state: { t, S, lastWakeUtc, awakeSince }, effMin };
};

/** Run a simulation and return only the alertness at its end. */
export const alertnessAfter = (
	start: SimState,
	bouts: SleepBout[],
	at: number,
	ctx: SimContext
): { a: number; effMin: number[]; minA: number } => {
	let minA = Infinity;
	const r = simulate(start, bouts, at, ctx, (_t, a, asleep) => {
		if (!asleep && a < minA) minA = a;
	});
	return { a: alertnessOf(r.state, ctx), effMin: r.effMin, minA };
};
