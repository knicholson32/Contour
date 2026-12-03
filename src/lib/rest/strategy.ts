/**
 * Whether to stay on the body clock or adapt to the destination, and which way
 * to shift if adapting.
 *
 * Re-entrainment runs about 1 h/day for advances (eastward) and about
 * 1.5 h/day for delays (westward) with well-timed light (Eastman & Burgess
 * 2009). For a large eastward shift the clock often re-entrains by delaying
 * instead, so the direction that takes fewer days wins.
 */
import type { Strategy } from './types';

export const ADVANCE_PER_DAY_H = 1;
export const DELAY_PER_DAY_H = 1.5;

export interface StrategyResult {
	deltaH: number;
	direction: 'east' | 'west' | 'none';
	shiftDirection: 'advance' | 'delay' | 'none';
	/** Signed hours the body clock must move: + advance, − delay. */
	shiftH: number;
	daysToAdapt: number;
	strategy: 'stay' | 'adapt';
	reason: string;
	/** True when an eastbound trip is solved as a delay. */
	antidromic: boolean;
	/** True when auto assumed a long layover because no next report was given. */
	assumedLongLayover: boolean;
}

const fmtH = (h: number) => {
	const r = Math.round(Math.abs(h) * 10) / 10;
	return `${r} h`;
};

/**
 * @param deltaH destination minus body clock, (−12, +12]
 * @param layoverH hours from arrival to next report, or null if unknown
 */
export const chooseStrategy = (
	deltaH: number,
	layoverH: number | null,
	requested: Strategy
): StrategyResult => {
	const abs = Math.abs(deltaH);
	const direction = abs < 0.25 ? 'none' : deltaH > 0 ? 'east' : 'west';

	let shiftDirection: StrategyResult['shiftDirection'] = 'none';
	let shiftH = 0;
	let daysToAdapt = 0;
	let antidromic = false;

	if (direction === 'east') {
		const daysAdvance = abs / ADVANCE_PER_DAY_H;
		const daysDelay = (24 - abs) / DELAY_PER_DAY_H;
		if (daysDelay < daysAdvance) {
			shiftDirection = 'delay';
			shiftH = -(24 - abs);
			daysToAdapt = Math.ceil(daysDelay);
			antidromic = true;
		} else {
			shiftDirection = 'advance';
			shiftH = abs;
			daysToAdapt = Math.ceil(daysAdvance);
		}
	} else if (direction === 'west') {
		shiftDirection = 'delay';
		shiftH = -abs;
		daysToAdapt = Math.ceil(abs / DELAY_PER_DAY_H);
	}

	let strategy: 'stay' | 'adapt';
	let reason: string;
	let assumedLongLayover = false;

	if (requested === 'stay') {
		strategy = 'stay';
		reason = 'You chose to stay on your body clock.';
	} else if (requested === 'adapt') {
		strategy = direction === 'none' ? 'stay' : 'adapt';
		reason =
			direction === 'none'
				? 'There is no time change, so there is nothing to adapt to.'
				: `You chose to adapt. Expect about ${daysToAdapt} day${daysToAdapt === 1 ? '' : 's'} to shift ${fmtH(shiftH)}.`;
	} else if (abs < 3) {
		strategy = 'stay';
		reason =
			direction === 'none'
				? 'There is no time change, so the plan only optimises rest.'
				: `A ${fmtH(deltaH)} change is small enough to absorb without shifting your clock.`;
	} else if (layoverH !== null && layoverH < 48) {
		strategy = 'stay';
		reason = `A ${Math.round(layoverH)} h layover is too short to adapt, so stay on your body clock.`;
	} else if (layoverH !== null && daysToAdapt > layoverH / 24) {
		strategy = 'stay';
		reason = `Adapting takes about ${daysToAdapt} days, longer than the ${Math.round(layoverH)} h layover.`;
	} else {
		strategy = 'adapt';
		assumedLongLayover = layoverH === null;
		reason = assumedLongLayover
			? `No next report given, so this assumes a long layover and adapts over about ${daysToAdapt} days.`
			: `The layover is long enough to adapt, which takes about ${daysToAdapt} days.`;
	}

	return {
		deltaH,
		direction,
		shiftDirection,
		shiftH,
		daysToAdapt,
		strategy,
		reason,
		antidromic,
		assumedLongLayover
	};
};
