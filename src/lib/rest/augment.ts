/**
 * Augmented crew rest allocation.
 *
 * At every instant two pilots are on the flight deck and the rest are off.
 * The solver searches break orders and boundaries on a 15 minute grid and
 * ranks candidates lexicographically:
 *
 *   1. the lowest predicted alertness among the landing crew just before
 *      landing (higher is better; candidates within 0.25 are treated as equal)
 *   2. total effective in-flight sleep, weighted toward the landing crew
 *   3. the more even split
 *
 * The landing pilot is not forced into the last break. Survey data from
 * augmented US flights found break 2 at least as good as break 3 for landing
 * pilots, partly because break 3 leaves too little time to clear sleep inertia.
 */
import { MIN } from './time';
import { alertnessOf, simulate, type SimContext, type SimState, type SleepBout } from './alertness';
import type { CrewBreak, CrewInput, CrewPlan, PlanWarning } from './types';

export const GRID = 15 * MIN;
export const MIN_BREAK = 60 * MIN;
/** A pilot not in the takeoff crew can settle in once the climb is under way. */
export const CABIN_SETTLE_MIN = 15;
/** A pilot not in the landing crew only needs to be strapped in. */
export const CABIN_STRAP_IN_MIN = 20;
/** Alertness is scored this long before touchdown. */
export const LANDING_SCORE_LEAD_MIN = 10;
const TIE = 0.25;

export interface SolveArgs {
	crew: CrewInput;
	takeoffUtc: number;
	landingUtc: number;
	/** Every pilot's state at takeoff. The crew is assumed to share a pre-flight plan. */
	stateAtTakeoff: SimState;
	ctx: SimContext;
	/** Sleep efficiency of the rest facility. */
	facility: number;
}

export interface SolveResult extends CrewPlan {
	warnings: PlanWarning[];
}

type Seg = { pilots: string[]; start: number; end: number };

interface Candidate {
	segs: Seg[];
	landingMin: number;
	total: number;
	spread: number;
	landing: Record<string, number>;
	eff: Map<string, number[]>;
}

export const allowedStart = (crew: CrewInput, takeoffUtc: number, p: string): number =>
	takeoffUtc + (crew.takeoff.includes(p) ? crew.climbBufferMin : CABIN_SETTLE_MIN) * MIN;

export const allowedEnd = (crew: CrewInput, landingUtc: number, p: string): number =>
	landingUtc - (crew.landing.includes(p) ? crew.seatLeadMin : CABIN_STRAP_IN_MIN) * MIN;

const permutations = <T>(xs: T[]): T[][] =>
	xs.length <= 1
		? [xs]
		: xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));

const std = (xs: number[]): number => {
	const m = xs.reduce((a, b) => a + b, 0) / xs.length;
	return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};

/** Pilots who rest as pairs in a four-pilot crew: the takeoff crew and the other two. */
export const fourPilotPairs = (crew: CrewInput): [string[], string[]] => {
	const x = crew.pilots.filter((p) => crew.takeoff.includes(p.id)).map((p) => p.id);
	const y = crew.pilots.filter((p) => !crew.takeoff.includes(p.id)).map((p) => p.id);
	return [x, y];
};

/**
 * The naive allocation: equal breaks, non-landing pilots first. Used as the
 * fallback when nothing satisfies the minimum, and as the baseline the solver
 * is compared against.
 */
export const equalSplit = (crew: CrewInput, takeoffUtc: number, landingUtc: number): Seg[] => {
	const n = crew.pilots.length;
	if (n === 3) {
		const ids = crew.pilots.map((p) => p.id);
		const order = [...ids.filter((p) => !crew.landing.includes(p)), ...ids.filter((p) => crew.landing.includes(p))];
		const b0 = allowedStart(crew, takeoffUtc, order[0]);
		const b3 = allowedEnd(crew, landingUtc, order[2]);
		if (b3 <= b0) return [];
		const len = (b3 - b0) / 3;
		return order.map((p, i) => ({ pilots: [p], start: b0 + i * len, end: b0 + (i + 1) * len }));
	}
	if (n === 4) {
		const [x, y] = fourPilotPairs(crew);
		const b0 = Math.max(...y.map((p) => allowedStart(crew, takeoffUtc, p)));
		const b2 = Math.min(...x.map((p) => allowedEnd(crew, landingUtc, p)));
		if (b2 <= b0) return [];
		const mid = b0 + (b2 - b0) / 2;
		return [
			{ pilots: y, start: b0, end: mid },
			{ pilots: x, start: mid, end: b2 }
		];
	}
	return [];
};

const toBreaks = (segs: Seg[], eff: Map<string, number[]>): CrewBreak[] => {
	const used = new Map<string, number>();
	const out: CrewBreak[] = [];
	segs.forEach((s, i) => {
		for (const p of s.pilots) {
			const k = used.get(p) ?? 0;
			used.set(p, k + 1);
			out.push({
				pilot: p,
				startUtc: s.start,
				endUtc: s.end,
				effSleepMin: eff.get(p)?.[k] ?? 0,
				ordinal: i + 1
			});
		}
	});
	return out;
};

export const solveCrew = (args: SolveArgs): SolveResult => {
	const { crew, takeoffUtc, landingUtc, stateAtTakeoff, ctx, facility } = args;
	const ids = crew.pilots.map((p) => p.id);
	const n = ids.length;
	const scoreAt = landingUtc - LANDING_SCORE_LEAD_MIN * MIN;
	const warnings: PlanWarning[] = [];

	const memo = new Map<string, { a: number; eff: number[] }>();
	/** Alertness before landing and effective sleep, for a pilot with these breaks. */
	const evalBreaks = (breaks: [number, number][]): { a: number; eff: number[] } => {
		const key = breaks.map((b) => `${b[0]}-${b[1]}`).join('|');
		const hit = memo.get(key);
		if (hit !== undefined) return hit;
		const bouts: SleepBout[] = breaks.map(([s, e]) => ({
			startUtc: s,
			endUtc: e,
			facility,
			settleMin: crew.settleMin,
			wakeBufferMin: crew.wakeBufferMin
		}));
		const r = simulate(stateAtTakeoff, bouts, scoreAt, ctx);
		const out = { a: alertnessOf(r.state, ctx), eff: r.effMin };
		memo.set(key, out);
		return out;
	};

	const evaluate = (segs: Seg[]): Candidate => {
		const byPilot = new Map<string, [number, number][]>();
		for (const id of ids) byPilot.set(id, []);
		for (const s of segs) for (const p of s.pilots) byPilot.get(p)!.push([s.start, s.end]);
		const landing: Record<string, number> = {};
		const eff = new Map<string, number[]>();
		let total = 0;
		for (const id of ids) {
			const r = evalBreaks(byPilot.get(id)!);
			eff.set(id, r.eff);
			const sum = r.eff.reduce((a, b) => a + b, 0);
			const w = crew.priority === 'landing' && crew.landing.includes(id) ? 1.5 : 1;
			total += w * sum;
			if (crew.landing.includes(id)) landing[id] = r.a;
		}
		const landingMin = Math.min(...Object.values(landing));
		return { segs, landingMin, total, spread: std(segs.map((s) => s.end - s.start)), landing, eff };
	};

	const better = (a: Candidate, b: Candidate | null): boolean => {
		if (b === null) return true;
		if (a.landingMin > b.landingMin + TIE) return true;
		if (a.landingMin < b.landingMin - TIE) return false;
		if (a.total > b.total + 1) return true;
		if (a.total < b.total - 1) return false;
		return a.spread < b.spread;
	};

	const valid = (segs: Seg[]): boolean =>
		segs.every(
			(s) =>
				s.end - s.start >= MIN_BREAK &&
				s.pilots.every((p) => s.start >= allowedStart(crew, takeoffUtc, p) && s.end <= allowedEnd(crew, landingUtc, p))
		);

	const result = (best: Candidate, pattern: string, fallback: boolean): SolveResult => ({
		breaks: toBreaks(best.segs, best.eff),
		windowStartUtc: best.segs.length > 0 ? Math.min(...best.segs.map((s) => s.start)) : takeoffUtc,
		windowEndUtc: best.segs.length > 0 ? Math.max(...best.segs.map((s) => s.end)) : landingUtc,
		landingAlertness: best.landing,
		pattern,
		fallback,
		warnings
	});

	// Two pilots: both stay on the flight deck. US operators may not use
	// flight-deck controlled rest, so there is nothing to allocate.
	if (n === 2) return result(evaluate([]), 'No in-flight rest', false);

	let best: Candidate | null = null;
	let pattern = '';

	if (n === 3) {
		for (const order of permutations(ids)) {
			const b0 = allowedStart(crew, takeoffUtc, order[0]);
			const b3 = allowedEnd(crew, landingUtc, order[2]);
			for (let b1 = b0 + MIN_BREAK; b1 <= b3 - 2 * MIN_BREAK; b1 += GRID) {
				for (let b2 = b1 + MIN_BREAK; b2 <= b3 - MIN_BREAK; b2 += GRID) {
					const segs: Seg[] = [
						{ pilots: [order[0]], start: b0, end: b1 },
						{ pilots: [order[1]], start: b1, end: b2 },
						{ pilots: [order[2]], start: b2, end: b3 }
					];
					if (!valid(segs)) continue;
					const c = evaluate(segs);
					if (better(c, best)) {
						best = c;
						pattern = '3 breaks';
					}
				}
			}
		}
	} else if (n === 4) {
		const [x, y] = fourPilotPairs(crew);
		const startOf = (pair: string[]) => Math.max(...pair.map((p) => allowedStart(crew, takeoffUtc, p)));
		const endOf = (pair: string[]) => Math.min(...pair.map((p) => allowedEnd(crew, landingUtc, p)));

		// (a) one pair rests, then the other.
		for (const [first, second] of [
			[x, y],
			[y, x]
		]) {
			const b0 = startOf(first);
			const b2 = endOf(second);
			for (let b1 = b0 + MIN_BREAK; b1 <= b2 - MIN_BREAK; b1 += GRID) {
				const segs: Seg[] = [
					{ pilots: first, start: b0, end: b1 },
					{ pilots: second, start: b1, end: b2 }
				];
				if (!valid(segs)) continue;
				const c = evaluate(segs);
				if (better(c, best)) {
					best = c;
					pattern = '2 breaks, pairs swap once';
				}
			}
		}

		// (b) the second pair's rest is split around the first pair's.
		const b0 = startOf(y);
		const b3 = endOf(y);
		for (let b1 = b0 + MIN_BREAK; b1 <= b3 - 2 * MIN_BREAK; b1 += GRID) {
			for (let b2 = b1 + MIN_BREAK; b2 <= b3 - MIN_BREAK; b2 += GRID) {
				const segs: Seg[] = [
					{ pilots: y, start: b0, end: b1 },
					{ pilots: x, start: b1, end: b2 },
					{ pilots: y, start: b2, end: b3 }
				];
				if (!valid(segs)) continue;
				const c = evaluate(segs);
				if (better(c, best)) {
					best = c;
					pattern = '3 breaks, split around the landing crew';
				}
			}
		}
	}

	if (best === null) {
		const segs = equalSplit(crew, takeoffUtc, landingUtc);
		const per = segs.length > 0 ? Math.round((segs[0].end - segs[0].start) / MIN) : 0;
		warnings.push({
			severity: 'danger',
			message: `The rest window is too short for useful in-flight sleep (${per} min per break). Breaks are split evenly.`
		});
		return result(evaluate(segs), 'Equal split', true);
	}

	return result(best, pattern, false);
};
