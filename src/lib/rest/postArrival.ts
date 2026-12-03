/**
 * From release at the destination until the pilot is adapted or reports again.
 *
 * Light is the main lever. Relative to the core body temperature minimum
 * (CBTmin, about two hours before habitual wake):
 *   - light in the ~4 h before CBTmin delays the clock (helps westbound)
 *   - light in the ~4 h after CBTmin advances it (helps eastbound)
 *
 * After a big eastward shift, arrival-morning light often falls before body
 * CBTmin and pushes the clock the wrong way, so the plan says to wear
 * sunglasses until then.
 */
import SunCalc from 'suncalc';
import {
	DAY,
	HOUR,
	MIN,
	addDaysIso,
	bodyHour,
	hoursToHhmm,
	inZone,
	mod,
	nextBodyHour,
	zonedToUtc
} from './time';
import { cbtMinHour, sleepDurationH, type HabitHours } from './propensity';
import { subtract, clip, type Interval } from './intervals';
import { ADVANCE_PER_DAY_H, DELAY_PER_DAY_H } from './strategy';
import type { BodyClock } from './clock';
import type { AdaptDay, Daylight, PlanAirport } from './types';

/** Longest arrival nap when adapting, so the first night still comes easily. */
export const ARRIVAL_NAP_MAX_MIN = 180;
/** Shortest arrival nap: one sleep cycle. */
export const ARRIVAL_NAP_MIN_MIN = 90;
/** The arrival nap ends at least this long before the first night's bedtime. */
export const ARRIVAL_NAP_CLEARANCE_H = 7;
/** Bedtime moves at most this far from local habit while still shifting. */
export const BEDTIME_SHIFT_CAP_H = 3;
/** Light window either side of CBTmin. */
export const LIGHT_WINDOW_H = 4;
/** Sleep before a report must end at least this long before it. */
export const PRE_REPORT_CLEARANCE_MIN = 90;
export const MAX_ADAPT_DAYS = 7;

export interface GroundSleep {
	startUtc: number;
	endUtc: number;
	kind: 'sleep' | 'nap';
	title: string;
	detail: string;
}

export interface LightWindow {
	kind: 'light-seek' | 'light-avoid';
	startUtc: number;
	endUtc: number;
	daylight?: Daylight;
}

export interface PostArrivalResult {
	sleeps: GroundSleep[];
	light: LightWindow[];
	days: AdaptDay[];
	/** Offset reached by the end of the plan. */
	finalOffsetMin: number;
}

export interface PostArrivalArgs {
	landingUtc: number;
	atRestUtc: number;
	to: PlanAirport;
	habits: HabitHours;
	clock: BodyClock;
	strategy: 'stay' | 'adapt';
	/** Signed minutes the body clock still has to move on arrival: + advance, − delay. */
	remainingMin: number;
	nextReportUtc: number | null;
}

const sunTimes = (date: string, to: PlanAirport): { sunrise: number | null; sunset: number | null; polar: Daylight | null } => {
	if (to.lat === null || to.lon === null) return { sunrise: null, sunset: null, polar: null };
	const noon = zonedToUtc(date, '12:00', to.tz);
	const t = SunCalc.getTimes(new Date(noon), to.lat, to.lon);
	const sr = t.sunrise.getTime();
	const ss = t.sunset.getTime();
	if (Number.isNaN(sr) || Number.isNaN(ss)) {
		const up = SunCalc.getPosition(new Date(noon), to.lat, to.lon).altitude > 0;
		return { sunrise: null, sunset: null, polar: up ? 'day' : 'night' };
	}
	return { sunrise: sr, sunset: ss, polar: null };
};

/** Whether a window falls in daylight at the destination. Undefined without coordinates. */
export const daylightOf = (w: Interval, to: PlanAirport): Daylight | undefined => {
	if (to.lat === null || to.lon === null) return undefined;
	const date = inZone(w[0], to.tz).date;
	const { sunrise, sunset, polar } = sunTimes(date, to);
	if (polar !== null) return polar;
	if (sunrise === null || sunset === null) return undefined;
	const inDay = clip(w, [sunrise, sunset]);
	if (inDay === null) return 'night';
	if (inDay[0] === w[0] && inDay[1] === w[1]) return 'day';
	return 'mixed';
};

/** Cut sleeps so each ends before the next report; drop any left too short. */
const fitBeforeReport = (sleeps: GroundSleep[], nextReportUtc: number | null): GroundSleep[] => {
	if (nextReportUtc === null) return sleeps;
	const limit = nextReportUtc - PRE_REPORT_CLEARANCE_MIN * MIN;
	return sleeps
		.map((s) => ({ ...s, endUtc: Math.min(s.endUtc, limit) }))
		.filter((s) => s.endUtc - s.startUtc >= 30 * MIN);
};

const stayPlan = (a: PostArrivalArgs): PostArrivalResult => {
	const { atRestUtc, habits: h, clock } = a;
	const off = clock.at(atRestUtc);
	const dur = sleepDurationH(h);
	const sleeps: GroundSleep[] = [];

	const sinceBed = mod(bodyHour(atRestUtc, off) - h.bed, 24);
	if (sinceBed < dur) {
		const wake = nextBodyHour(atRestUtc, off, h.wake);
		sleeps.push({
			startUtc: atRestUtc,
			endUtc: Math.min(wake + 1.5 * HOUR, atRestUtc + 6 * HOUR),
			kind: 'sleep',
			title: 'Sleep',
			detail: 'It is still night on your body clock. Sleep now; dark room, phone away.'
		});
	} else if (sinceBed < dur + 2) {
		sleeps.push({
			startUtc: atRestUtc,
			endUtc: atRestUtc + 3 * HOUR,
			kind: 'nap',
			title: 'Recovery sleep (3 h)',
			detail: 'Set an alarm. Longer will make tonight harder.'
		});
	} else {
		sleeps.push({
			startUtc: atRestUtc,
			endUtc: atRestUtc + 90 * MIN,
			kind: 'nap',
			title: 'Recovery nap (90 min)',
			detail: 'One sleep cycle. Set an alarm and save the rest for your body-clock night.'
		});
	}

	// Body-clock nights until the next report, or two nights out.
	const horizon = a.nextReportUtc ?? atRestUtc + 48 * HOUR;
	let bed = nextBodyHour(sleeps[0].endUtc + 4 * HOUR, off, h.bed);
	while (bed < horizon - 4 * HOUR) {
		sleeps.push({
			startUtc: bed,
			endUtc: bed + dur * HOUR,
			kind: 'sleep',
			title: 'Sleep',
			detail: `Your normal ${hoursToHhmm(h.bed)}–${hoursToHhmm(h.wake)} on body-clock time.`
		});
		bed += DAY;
	}

	const fitted = fitBeforeReport(sleeps, a.nextReportUtc);

	// Keep body-clock night dark while awake: sunglasses after landing, dim evenings.
	const light: LightWindow[] = [];
	let nightStart = nextBodyHour(a.landingUtc - dur * HOUR, off, h.bed);
	while (nightStart < horizon) {
		const night: Interval = [Math.max(nightStart, a.landingUtc), nightStart + dur * HOUR];
		if (night[1] > night[0]) {
			for (const w of subtract(night, fitted.map((s) => [s.startUtc, s.endUtc] as Interval), 20 * MIN)) {
				light.push({ kind: 'light-avoid', startUtc: w[0], endUtc: w[1], daylight: daylightOf(w, a.to) });
			}
		}
		nightStart += DAY;
	}

	return { sleeps: fitted, light, days: [], finalOffsetMin: off };
};

const adaptPlan = (a: PostArrivalArgs): PostArrivalResult => {
	const { atRestUtc, landingUtc, habits: h, clock, to } = a;
	const dur = sleepDurationH(h);
	const cbtH = cbtMinHour(h);
	let off = clock.at(atRestUtc);
	let remaining = a.remainingMin;
	const sign = Math.sign(remaining);
	const rateMin = (sign > 0 ? ADVANCE_PER_DAY_H : DELAY_PER_DAY_H) * 60;

	/** Local bedtime on the evening of `date`, nudged toward the body clock. */
	const bedFor = (date: string, rem: number): number => {
		const shiftH = Math.max(-BEDTIME_SHIFT_CAP_H, Math.min(BEDTIME_SHIFT_CAP_H, rem / 60));
		const localH = h.bed + shiftH;
		const day = Math.floor(localH / 24);
		return zonedToUtc(addDaysIso(date, day), hoursToHhmm(localH), to.tz);
	};

	const arrivalDate = inZone(atRestUtc, to.tz).date;
	let bed = bedFor(arrivalDate, remaining);
	if (bed < atRestUtc + 3 * HOUR) bed = bedFor(addDaysIso(arrivalDate, 1), remaining);

	const napLen = Math.max(
		ARRIVAL_NAP_MIN_MIN * MIN,
		Math.min(ARRIVAL_NAP_MAX_MIN * MIN, bed - ARRIVAL_NAP_CLEARANCE_H * HOUR - atRestUtc)
	);
	const sleeps: GroundSleep[] = [
		{
			startUtc: atRestUtc,
			endUtc: atRestUtc + napLen,
			kind: 'nap',
			title: `Recovery nap (${Math.round(napLen / MIN)} min)`,
			detail: 'Set an alarm. Capped so you can still sleep tonight at the new local time.'
		}
	];

	const days: AdaptDay[] = [];
	const light: LightWindow[] = [];
	const horizon = a.nextReportUtc ?? Infinity;
	let cbt = nextBodyHour(landingUtc - 6 * HOUR, off, cbtH);

	for (let k = 1; k <= MAX_ADAPT_DAYS; k++) {
		if (bed >= horizon - 4 * HOUR) break;
		const night: GroundSleep = {
			startUtc: bed,
			endUtc: bed + dur * HOUR,
			kind: 'sleep',
			title: 'Sleep',
			detail:
				Math.abs(remaining) >= 60
					? `Shifted ${Math.round(Math.abs(remaining) / 6) / 10} h ${sign > 0 ? 'later' : 'earlier'} than your usual local bedtime while your clock catches up.`
					: 'Your usual bedtime, now on local time.'
		};
		sleeps.push(night);

		const before: Interval = [cbt - LIGHT_WINDOW_H * HOUR, cbt];
		const after: Interval = [cbt, cbt + LIGHT_WINDOW_H * HOUR];
		const [seekRaw, avoidRaw] = sign > 0 ? [after, before] : [before, after];
		const asleep = sleeps.map((s) => [s.startUtc, s.endUtc] as Interval);
		const awake = (w: Interval): Interval[] => {
			const c = clip(w, [landingUtc, horizon]);
			return c === null ? [] : subtract(c, asleep, 15 * MIN);
		};
		const seek = awake(seekRaw);
		const avoid = awake(avoidRaw);
		for (const w of seek) light.push({ kind: 'light-seek', startUtc: w[0], endUtc: w[1], daylight: daylightOf(w, to) });
		for (const w of avoid) light.push({ kind: 'light-avoid', startUtc: w[0], endUtc: w[1], daylight: daylightOf(w, to) });

		const dateLocal = inZone(cbt, to.tz).date;
		const sun = sunTimes(dateLocal, to);
		days.push({
			dateLocal,
			bodyOffsetMin: off,
			cbtMinUtc: cbt,
			sleep: { startUtc: night.startUtc, endUtc: night.endUtc },
			seekLight: seek,
			avoidLight: avoid,
			sunrise: sun.sunrise,
			sunset: sun.sunset,
			remainingShiftH: remaining / 60
		});

		// A day of good light timing moves the clock one step, without overshooting.
		const step = sign * Math.min(rateMin, Math.abs(remaining));
		off += step;
		remaining -= step;
		clock.set(night.startUtc, off);

		if (Math.abs(remaining) < 60) break;
		cbt = nextBodyHour(cbt + 12 * HOUR, off, cbtH);
		const evening = inZone(bed - 6 * HOUR, to.tz).date;
		bed = bedFor(addDaysIso(evening, 1), remaining);
	}

	return { sleeps: fitBeforeReport(sleeps, a.nextReportUtc), light, days, finalOffsetMin: off };
};

export const buildPostArrival = (a: PostArrivalArgs): PostArrivalResult =>
	a.strategy === 'adapt' && a.remainingMin !== 0 ? adaptPlan(a) : stayPlan(a);
