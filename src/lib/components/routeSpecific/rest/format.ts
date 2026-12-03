import { inUtc, inZone, hoursToHhmm, bodyHour, type PlanEvent } from '$lib/rest';

/** 'local' shows the wall time where the pilot is; 'z' shows Zulu. */
export type TimeMode = 'local' | 'z';

export const fmtTime = (ms: number, tz: string, mode: TimeMode): string =>
	mode === 'z' ? `${inUtc(ms).time}Z` : inZone(ms, tz).time;

export const fmtTimeAbbr = (ms: number, tz: string, mode: TimeMode): string =>
	mode === 'z' ? `${inUtc(ms).time}Z` : `${inZone(ms, tz).time} ${inZone(ms, tz).abbr}`;

export const fmtDayHeading = (ms: number, tz: string, mode: TimeMode): string => {
	const p = mode === 'z' ? inUtc(ms) : inZone(ms, tz);
	const [y, m, d] = p.date.split('-').map(Number);
	const month = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' });
	return `${p.weekday} ${d} ${month}`;
};

export const dateKey = (ms: number, tz: string, mode: TimeMode): string =>
	mode === 'z' ? inUtc(ms).date : inZone(ms, tz).date;

export const fmtBody = (ms: number, offsetMin: number): string => hoursToHhmm(bodyHour(ms, offsetMin));

/** Zone the pilot is in for an event. */
export const tzFor = (e: Pick<PlanEvent, 'where' | 'kind'>, fromTz: string, toTz: string): string =>
	e.where === 'origin' || (e.where === 'air' && e.kind === 'takeoff') ? fromTz : toTz;

export const inputClass = 'mt-1 block rounded-md border-input bg-background border px-2 py-1.5 text-sm';
export const cardClass = 'bg-card text-card-foreground rounded-lg border p-4 shadow-xs';
