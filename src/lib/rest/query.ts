/**
 * The scenario lives in the query string, like the Seam tool's bids, so a plan
 * can be bookmarked or shared without saving anything.
 *
 * Keys are short and stable. Values equal to their defaults are omitted.
 */
import { MIN, addDaysIso, hhmmToHours, isValidTz, utcFromParts, zonedToUtc } from './time';
import type { Facility, Habits, PlanAirport, Priority, RestPlanInput } from './types';

export const DEFAULT_LABELS = ['PIC', 'SIC', 'FO2', 'FO3'] as const;

export interface Advanced {
	/** Show before departure when no show time is given, min. */
	rl: number;
	/** Leave for report, min. */
	lv: number;
	/** Release after landing, min. */
	rel: number;
	/** Transit to rest, min. */
	tr: number;
	/** Climb buffer, min. */
	cb: number;
	/** Landing crew back in seat, min before landing. */
	sl: number;
	/** Settle at start of a break, min. */
	st: number;
	/** Wake buffer at end of a break, min. */
	wb: number;
}

export const DEFAULT_ADVANCED: Advanced = { rl: 60, lv: 45, rel: 30, tr: 30, cb: 30, sl: 45, st: 10, wb: 20 };
const ADV_LIMITS: Record<keyof Advanced, [number, number]> = {
	rl: [0, 240],
	lv: [0, 240],
	rel: [0, 240],
	tr: [0, 240],
	cb: [0, 120],
	sl: [10, 120],
	st: [0, 60],
	wb: [0, 60]
};

export interface RestForm {
	/** Origin ICAO. */
	f: string;
	/** Destination ICAO. */
	t: string;
	/** Departure 'YYYY-MM-DDTHH:mm', local at origin unless `z`. */
	d: string;
	/** Times entered in Zulu. */
	z: boolean;
	/** Block 'h:mm'. */
	b: string;
	/**
	 * Show time 'HH:mm', local at origin unless `z`: when the company requires
	 * you at the airport. The last such time at or before departure. Optional;
	 * without it, show is `adv.rl` minutes before departure.
	 */
	sh: string;
	/** Crew size. */
	c: 2 | 3 | 4;
	/** Pilot labels, always four; only the first `c` are used. */
	p: string[];
	/** Index of you. */
	y: number;
	/** Takeoff crew indexes. */
	to: [number, number];
	/** Landing crew indexes. */
	ld: [number, number];
	fac: Facility;
	pr: Priority;
	adv: Advanced;
}

export const defaultForm = (facility: Facility = 'berth'): RestForm => ({
	f: '',
	t: '',
	d: '',
	z: false,
	b: '',
	sh: '',
	c: 3,
	p: [...DEFAULT_LABELS],
	y: 0,
	to: [0, 1],
	ld: [0, 1],
	fac: facility,
	pr: 'landing',
	adv: { ...DEFAULT_ADVANCED }
});

/** 'h:mm', 'hmm' or plain minutes to minutes. NaN when malformed. */
export const parseBlock = (s: string): number => {
	const t = s.trim();
	let m = /^(\d{1,2}):(\d{2})$/.exec(t);
	if (m !== null) return Number(m[1]) * 60 + Number(m[2]);
	m = /^(\d{1,2})(\d{2})$/.exec(t);
	if (m !== null && t.length >= 3) return Number(m[1]) * 60 + Number(m[2]);
	return NaN;
};

export const fmtBlock = (min: number): string => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

const pair = (raw: string | null, n: number, fallback: [number, number]): [number, number] => {
	if (raw === null) return fallback;
	const xs = raw.split(',').map(Number);
	if (xs.length !== 2 || xs.some((x) => !Number.isInteger(x) || x < 0 || x >= n)) return fallback;
	return [xs[0], xs[1]];
};

const DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const formFromQuery = (sp: URLSearchParams, facility: Facility = 'berth'): RestForm => {
	const f = defaultForm(facility);
	f.f = (sp.get('f') ?? '').toUpperCase().slice(0, 4);
	f.t = (sp.get('t') ?? '').toUpperCase().slice(0, 4);
	const d = sp.get('d') ?? '';
	f.d = DT.test(d) ? d : '';
	const sh = sp.get('sh') ?? '';
	f.sh = /^\d{2}:\d{2}$/.test(sh) ? sh : '';
	f.z = sp.get('z') === '1';
	const b = Number(sp.get('b'));
	f.b = Number.isInteger(b) && b > 0 ? fmtBlock(b) : '';
	const c = Number(sp.get('c'));
	if (c === 2 || c === 3 || c === 4) f.c = c;
	const labels = (sp.get('p') ?? '').split(',');
	for (let i = 0; i < 4; i++) {
		const l = labels[i]?.trim().slice(0, 12);
		if (l) f.p[i] = l;
	}
	const y = Number(sp.get('y'));
	if (Number.isInteger(y) && y >= 0 && y < f.c) f.y = y;
	f.to = pair(sp.get('to'), f.c, f.to);
	f.ld = pair(sp.get('ld'), f.c, f.ld);
	const fac = sp.get('fac');
	if (fac === 'berth' || fac === 'seat') f.fac = fac;
	const pr = sp.get('pr');
	if (pr === 'landing' || pr === 'equal') f.pr = pr;
	for (const part of (sp.get('adv') ?? '').split('.')) {
		const m = /^([a-z]+)(\d+)$/.exec(part);
		if (m === null || !(m[1] in DEFAULT_ADVANCED)) continue;
		const key = m[1] as keyof Advanced;
		const v = Number(m[2]);
		const [lo, hi] = ADV_LIMITS[key];
		if (v >= lo && v <= hi) f.adv[key] = v;
	}
	return f;
};

export const formToQuery = (f: RestForm): URLSearchParams => {
	const sp = new URLSearchParams();
	const d = defaultForm(f.fac);
	if (f.f) sp.set('f', f.f);
	if (f.t) sp.set('t', f.t);
	if (f.d) sp.set('d', f.d);
	if (f.z) sp.set('z', '1');
	const b = parseBlock(f.b);
	if (b > 0) sp.set('b', String(b));
	if (f.sh) sp.set('sh', f.sh);
	if (f.c !== d.c) sp.set('c', String(f.c));
	const labels = f.p.slice(0, f.c);
	if (labels.some((l, i) => l !== DEFAULT_LABELS[i])) sp.set('p', labels.join(','));
	if (f.y !== 0) sp.set('y', String(f.y));
	if (f.to.join() !== '0,1') sp.set('to', f.to.join(','));
	if (f.ld.join() !== '0,1') sp.set('ld', f.ld.join(','));
	sp.set('fac', f.fac);
	if (f.pr !== 'landing') sp.set('pr', f.pr);
	const adv = (Object.keys(DEFAULT_ADVANCED) as (keyof Advanced)[])
		.filter((k) => Number.isInteger(f.adv[k]) && f.adv[k] !== DEFAULT_ADVANCED[k])
		.map((k) => `${k}${f.adv[k]}`);
	if (adv.length > 0) sp.set('adv', adv.join('.'));
	return sp;
};

export interface Resolved {
	input: RestPlanInput | null;
	errors: string[];
	/** True when required fields are simply not filled in yet (not an error). */
	incomplete: boolean;
}

/** Show can be at most this long before departure. */
export const MAX_SHOW_LEAD_H = 12;
const DEFAULT_MIN_REST_H = 10;

/**
 * The last time `hhmm` occurs at or before departure. A 23:15 show for a
 * 00:30 departure falls on the day before the departure date.
 */
export const showBefore = (depDate: string, hhmm: string, departureUtc: number, tz: string, zulu: boolean): number => {
	const at = (date: string) => (zulu ? utcFromParts(date, hhmm) : zonedToUtc(date, hhmm, tz));
	const same = at(depDate);
	return same <= departureUtc ? same : at(addDaysIso(depDate, -1));
};

const toUtc = (dt: string, tz: string, zulu: boolean): number => {
	const [date, time] = dt.split('T');
	return zulu ? utcFromParts(date, time) : zonedToUtc(date, time, tz);
};

export const resolveForm = (f: RestForm, airports: Map<string, PlanAirport>, habits: Habits): Resolved => {
	const errors: string[] = [];
	if (f.f === '' || f.t === '' || f.d === '' || f.b === '') return { input: null, errors, incomplete: true };

	const from = airports.get(f.f);
	const to = airports.get(f.t);
	if (from === undefined) errors.push(`Unknown airport ${f.f}. Add it with the airport picker.`);
	if (to === undefined) errors.push(`Unknown airport ${f.t}. Add it with the airport picker.`);
	const block = parseBlock(f.b);
	if (!(block >= 30 && block <= 20 * 60)) errors.push('Flight time must be between 0:30 and 20:00.');
	if (!isValidTz(habits.bodyTz)) errors.push(`Body clock time zone "${habits.bodyTz}" is not recognised.`);
	if (Number.isNaN(hhmmToHours(habits.bedtime)) || Number.isNaN(hhmmToHours(habits.wake))) {
		errors.push('Bedtime and wake must be HH:mm.');
	}

	// Number inputs report null while empty; fall back to defaults rather than NaN.
	const adv = { ...DEFAULT_ADVANCED };
	for (const k of Object.keys(DEFAULT_ADVANCED) as (keyof Advanced)[]) {
		const v = Number(f.adv[k]);
		const [lo, hi] = ADV_LIMITS[k];
		if (f.adv[k] !== null && Number.isFinite(v) && v >= lo && v <= hi) adv[k] = v;
	}

	const ids = f.p.slice(0, f.c).map((_, i) => `p${i}`);
	if (f.to[0] === f.to[1]) errors.push('Takeoff crew needs two different pilots.');
	if (f.ld[0] === f.ld[1]) errors.push('Landing crew needs two different pilots.');
	if ([...f.to, ...f.ld, f.y].some((i) => i >= f.c)) errors.push('Crew selection refers to a pilot not on this crew.');
	const labels = f.p.slice(0, f.c).map((l) => l.trim());
	if (new Set(labels).size !== labels.length || labels.some((l) => l === '')) errors.push('Pilot labels must be unique and not empty.');

	if (errors.length > 0 || from === undefined || to === undefined) return { input: null, errors, incomplete: false };

	const departureUtc = toUtc(f.d, from.tz, f.z);
	if (Number.isNaN(departureUtc)) errors.push('Departure time is not valid.');
	if (errors.length > 0) return { input: null, errors, incomplete: false };

	let reportLeadMin = adv.rl;
	if (f.sh !== '') {
		const showUtc = showBefore(f.d.split('T')[0], f.sh, departureUtc, from.tz, f.z);
		const lead = (departureUtc - showUtc) / MIN;
		if (Number.isNaN(showUtc)) errors.push('Show time is not valid.');
		else if (lead > MAX_SHOW_LEAD_H * 60) {
			errors.push(`Show time is ${Math.floor(lead / 60)} h before departure. It must be within ${MAX_SHOW_LEAD_H} h.`);
		} else reportLeadMin = lead;
	}
	if (errors.length > 0) return { input: null, errors, incomplete: false };

	const input: RestPlanInput = {
		from,
		to,
		departureUtc,
		blockMin: block,
		reportLeadMin,
		leaveForReportMin: adv.lv,
		releaseMin: adv.rel,
		transitMin: adv.tr,
		// Arrival sleep and light aim at the destination zone. The page shows only
		// the first day after arrival, but the plan behind it is the full shift.
		nextReportUtc: null,
		minRestH: DEFAULT_MIN_REST_H,
		mustBeUpByUtc: null,
		preShiftDays: 0,
		strategy: 'adapt',
		crew: {
			pilots: ids.map((id, i) => ({ id, label: labels[i] })),
			you: ids[f.y],
			takeoff: [ids[f.to[0]], ids[f.to[1]]],
			landing: [ids[f.ld[0]], ids[f.ld[1]]],
			facility: f.fac,
			priority: f.pr,
			climbBufferMin: adv.cb,
			seatLeadMin: adv.sl,
			settleMin: adv.st,
			wakeBufferMin: adv.wb
		},
		habits
	};
	return { input, errors, incomplete: false };
};
