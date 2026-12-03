/**
 * The day of the flight: the night before, the prophylactic nap, and the
 * optional pre-trip shift days.
 *
 * - Sleep in on the morning of the flight. Less time awake at landing.
 * - A long afternoon nap (90–120 min) before night duty improves overnight
 *   alertness. The post-lunch dip is the easiest time to fall asleep; the
 *   wake maintenance zone in the hours before habitual bedtime is the hardest.
 * - Naps end at least 60 min before leaving so sleep inertia clears.
 */
import { DAY, HOUR, MIN, prevBodyHour } from './time';
import { sleepDurationH, type HabitHours } from './propensity';

/** Night-before sleep is the last habitual bedtime at least this long before leaving. */
export const NIGHT_BEFORE_CLEARANCE_H = 8;
/** Sleep in by up to this much past habitual wake. */
export const SLEEP_IN_H = 2;
/** The nap must end this long before leaving for report. */
export const NAP_CLEARANCE_MIN = 60;
/** The nap cannot start sooner than this after waking. */
export const NAP_EARLIEST_AFTER_WAKE_H = 4;
export const NAP_LENGTHS_MIN = [120, 90, 30] as const;
export const NAP_STEP = 15 * MIN;

export interface Interval2 {
	startUtc: number;
	endUtc: number;
}

/**
 * Last habitual bedtime that leaves enough room before leaving for report,
 * and the sleep-in wake that follows it.
 */
export const nightBefore = (
	leaveAtUtc: number,
	bodyOffsetMin: number,
	h: HabitHours,
	mustBeUpByUtc: number | null
): Interval2 => {
	const startUtc = prevBodyHour(leaveAtUtc - NIGHT_BEFORE_CLEARANCE_H * HOUR, bodyOffsetMin, h.bed);
	let endUtc = startUtc + (sleepDurationH(h) + SLEEP_IN_H) * HOUR;
	// Never closer to leaving than a nap would be allowed.
	endUtc = Math.min(endUtc, leaveAtUtc - 2 * HOUR);
	if (mustBeUpByUtc !== null && mustBeUpByUtc > startUtc + 4 * HOUR) endUtc = Math.min(endUtc, mustBeUpByUtc);
	return { startUtc, endUtc };
};

/** Every nap the pilot could take between waking and leaving, longest first. */
export const napCandidates = (wakeUtc: number, leaveAtUtc: number): Interval2[] => {
	const out: Interval2[] = [];
	const earliest = Math.ceil((wakeUtc + NAP_EARLIEST_AFTER_WAKE_H * HOUR) / NAP_STEP) * NAP_STEP;
	for (const len of NAP_LENGTHS_MIN) {
		const latest = leaveAtUtc - (NAP_CLEARANCE_MIN + len) * MIN;
		for (let s = earliest; s <= latest; s += NAP_STEP) out.push({ startUtc: s, endUtc: s + len * MIN });
	}
	return out;
};

export interface PreShiftNight {
	startUtc: number;
	endUtc: number;
	/** Body clock offset in force for this night and the following day. */
	offsetMin: number;
}

/**
 * Pre-trip shift nights, earliest first. Each moves the body clock one step
 * toward the destination: 1 h/day to advance, 1.5 h/day to delay.
 *
 * @param nightBeforeStartUtc bedtime on the night before the flight
 * @param totalShiftMin signed minutes achieved by the end of pre-shifting
 */
export const preShiftNights = (
	nightBeforeStartUtc: number,
	days: number,
	offset0: number,
	totalShiftMin: number,
	h: HabitHours
): PreShiftNight[] => {
	if (days <= 0 || totalShiftMin === 0) return [];
	const inc = totalShiftMin / days;
	const out: PreShiftNight[] = [];
	for (let j = 1; j <= days; j++) {
		const offsetMin = offset0 + inc * j;
		// The habitual bedtime on that evening, under the shifted clock.
		const approx = nightBeforeStartUtc - (days - j + 1) * DAY + 12 * HOUR;
		const startUtc = prevBodyHour(approx, offsetMin, h.bed);
		out.push({ startUtc, endUtc: startUtc + sleepDurationH(h) * HOUR, offsetMin });
	}
	return out;
};
