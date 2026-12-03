/**
 * How easily sleep comes at a given body-clock time.
 *
 * A deliberately simple, explainable table relative to habitual bedtime (Bt)
 * and wake (Wk). It captures the features that matter when placing sleep:
 * the biological night, the post-lunch dip, and the wake maintenance zone
 * ("forbidden zone") in the hours before habitual bedtime.
 */
import { mod } from './time';
import type { Facility } from './types';

export interface HabitHours {
	/** Habitual bedtime, body hours [0, 24). */
	bed: number;
	/** Habitual wake, body hours [0, 24). */
	wake: number;
}

/** Sleep efficiency multiplier for where the sleep happens. */
export const FACILITY_EFFICIENCY: Record<Facility | 'ground', number> = {
	berth: 0.9,
	seat: 0.65,
	ground: 1
};

/** Minutes to fall asleep once settled. */
export const SLEEP_LATENCY_MIN = 15;

/** Hours of habitual sleep. */
export const sleepDurationH = (h: HabitHours): number => {
	const d = mod(h.wake - h.bed, 24);
	return d === 0 ? 8 : d;
};

/** Core body temperature minimum, about two hours before habitual wake. */
export const cbtMinHour = (h: HabitHours): number => mod(h.wake - 2, 24);

/**
 * Circadian sleep propensity [0, 1] at body hour `bodyH`.
 * `hoursAwake` adds a small homeostatic bonus after a long day.
 */
export const propensity = (bodyH: number, h: HabitHours, hoursAwake = 0): number => {
	const sinceBed = mod(bodyH - h.bed, 24);
	const night = sleepDurationH(h);
	const beforeBed = 24 - sinceBed;

	let f: number;
	if (sinceBed < night) f = 0.95;
	else if (sinceBed < night + 4) f = 0.55;
	else if (beforeBed <= 1) f = 0.6;
	else if (beforeBed <= 4) f = 0.3;
	else if (beforeBed > 6 && beforeBed <= 9) f = 0.75;
	else f = 0.5;

	if (hoursAwake >= 16) f += 0.1;
	return Math.min(f, 0.98);
};

/** True if `bodyH` lies in the wake maintenance zone (1 to 4 h before bedtime). */
export const inWakeMaintenanceZone = (bodyH: number, h: HabitHours): boolean => {
	const beforeBed = 24 - mod(bodyH - h.bed, 24);
	return beforeBed > 1 && beforeBed <= 4;
};
