/**
 * DST-correct time zone helpers.
 *
 * The helpers in `$lib/helpers` use `rawOffsetInMinutes` from `@vvo/tzdb`,
 * which ignores daylight saving. A red-eye across a DST change, or to Europe in
 * late March or October, would come out an hour wrong, so this module derives
 * offsets from `Intl` at the instant in question.
 *
 * Nothing here reads the host's local zone. The server container and the
 * browser can disagree, and the plan must not.
 */

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
const abbrFormatters = new Map<string, Intl.DateTimeFormat>();

const partsFormatter = (tz: string): Intl.DateTimeFormat => {
	let f = partsFormatters.get(tz);
	if (f === undefined) {
		f = new Intl.DateTimeFormat('en-US', {
			timeZone: tz,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			weekday: 'short'
		});
		partsFormatters.set(tz, f);
	}
	return f;
};

interface WallParts {
	y: number;
	m: number;
	d: number;
	h: number;
	mi: number;
	s: number;
	weekday: string;
}

const wall = (ms: number, tz: string): WallParts => {
	const out: Record<string, string> = {};
	for (const p of partsFormatter(tz).formatToParts(new Date(ms))) out[p.type] = p.value;
	return {
		y: Number(out.year),
		m: Number(out.month),
		d: Number(out.day),
		// Some engines still render midnight as 24 under h23.
		h: Number(out.hour) % 24,
		mi: Number(out.minute),
		s: Number(out.second),
		weekday: out.weekday
	};
};

/** True if `tz` is an IANA zone this runtime understands. */
export const isValidTz = (tz: string): boolean => {
	try {
		partsFormatter(tz);
		return true;
	} catch {
		return false;
	}
};

/** Offset in minutes (local − UTC) of `tz` at instant `ms`. */
export const offsetMinutes = (tz: string, ms: number): number => {
	const w = wall(ms, tz);
	const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
	return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / MIN);
};

const parseDateTime = (date: string, time: string): number | null => {
	const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	const tm = /^(\d{1,2}):(\d{2})$/.exec(time);
	if (dm === null || tm === null) return null;
	const h = Number(tm[1]);
	const mi = Number(tm[2]);
	if (h > 23 || mi > 59) return null;
	const naive = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), h, mi);
	return Number.isNaN(naive) ? null : naive;
};

/**
 * Wall time `date` 'YYYY-MM-DD' + `time` 'HH:mm' in `tz` to UTC ms.
 *
 * An ambiguous time (the repeated hour when clocks fall back) resolves to the
 * earlier instant. A time that does not exist (the hour skipped when clocks
 * spring forward) resolves to the instant that many minutes past the jump, so
 * 02:30 on a spring-forward night becomes 03:30 local.
 */
export const zonedToUtc = (date: string, time: string, tz: string): number => {
	const naive = parseDateTime(date, time);
	if (naive === null) return NaN;
	const before = offsetMinutes(tz, naive - DAY);
	const after = offsetMinutes(tz, naive + DAY);
	const candidates = [...new Set([naive - before * MIN, naive - after * MIN])];
	const valid = candidates.filter((c) => naive - offsetMinutes(tz, c) * MIN === c);
	if (valid.length > 0) return Math.min(...valid);
	return naive - before * MIN;
};

/** UTC 'YYYY-MM-DD' + 'HH:mm' to ms. */
export const utcFromParts = (date: string, time: string): number => parseDateTime(date, time) ?? NaN;

export interface ZonedParts {
	date: string;
	time: string;
	abbr: string;
	weekday: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Short zone name at an instant, e.g. 'EST' or 'GMT+1'. */
export const zoneAbbr = (ms: number, tz: string): string => {
	let f = abbrFormatters.get(tz);
	if (f === undefined) {
		f = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' });
		abbrFormatters.set(tz, f);
	}
	return f.formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value ?? tz;
};

export const inZone = (ms: number, tz: string): ZonedParts => {
	const w = wall(ms, tz);
	return {
		date: `${w.y}-${pad(w.m)}-${pad(w.d)}`,
		time: `${pad(w.h)}:${pad(w.mi)}`,
		abbr: zoneAbbr(ms, tz),
		weekday: w.weekday
	};
};

/** Zulu wall time. */
export const inUtc = (ms: number): ZonedParts => {
	const d = new Date(ms);
	return {
		date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
		time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
		abbr: 'Z',
		weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]
	};
};

/** Signed hours of `toTz` − `fromTz` at `ms`, normalised to (−12, +12]. */
export const tzDeltaHours = (fromTz: string, toTz: string, ms: number): number => {
	let d = (offsetMinutes(toTz, ms) - offsetMinutes(fromTz, ms)) / 60;
	while (d > 12) d -= 24;
	while (d <= -12) d += 24;
	return d;
};

export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Hour of day [0, 24) on a body clock that runs at a fixed UTC offset. */
export const bodyHour = (ms: number, bodyOffsetMin: number): number =>
	mod(ms / HOUR + bodyOffsetMin / 60, 24);

/** First instant at or after `fromMs` when the body clock reads `hour`. */
export const nextBodyHour = (fromMs: number, bodyOffsetMin: number, hour: number): number => {
	const now = bodyHour(fromMs, bodyOffsetMin);
	return fromMs + mod(hour - now, 24) * HOUR;
};

/** Last instant at or before `fromMs` when the body clock reads `hour`. */
export const prevBodyHour = (fromMs: number, bodyOffsetMin: number, hour: number): number => {
	const now = bodyHour(fromMs, bodyOffsetMin);
	return fromMs - mod(now - hour, 24) * HOUR;
};

/** 'HH:mm' to hours, e.g. '22:30' -> 22.5. NaN when malformed. */
export const hhmmToHours = (s: string): number => {
	const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
	if (m === null) return NaN;
	const h = Number(m[1]);
	const mi = Number(m[2]);
	if (h > 23 || mi > 59) return NaN;
	return h + mi / 60;
};

/** Hours [0, 24) to 'HH:mm'. */
export const hoursToHhmm = (h: number): string => {
	const total = Math.round(mod(h, 24) * 60) % 1440;
	return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

/** Minutes as 'h:mm'. */
export const fmtDuration = (min: number): string => {
	const m = Math.max(0, Math.round(min));
	return `${Math.floor(m / 60)}:${pad(m % 60)}`;
};

/** Add whole days to a 'YYYY-MM-DD' string. */
export const addDaysIso = (date: string, n: number): string => {
	const [y, m, d] = date.split('-').map(Number);
	const t = new Date(Date.UTC(y, m - 1, d + n));
	return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

/** Round `ms` down to a multiple of `step` ms. */
export const floorTo = (ms: number, step: number): number => Math.floor(ms / step) * step;
export const ceilTo = (ms: number, step: number): number => Math.ceil(ms / step) * step;
