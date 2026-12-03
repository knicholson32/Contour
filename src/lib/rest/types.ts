/**
 * Types for the red-eye rest planner.
 *
 * Every instant is UTC epoch milliseconds. Wall-clock times only exist at the
 * edges (form input and display) and always travel with an explicit IANA zone.
 */

export type Strategy = 'auto' | 'stay' | 'adapt';
/** berth = lie-flat divan or bunk; seat = recliner (≥40°). */
export type Facility = 'berth' | 'seat';
export type Priority = 'landing' | 'equal';

export interface Habits {
	/** Habitual bedtime, 'HH:mm' on the body clock. */
	bedtime: string;
	/** Habitual wake, 'HH:mm' on the body clock. */
	wake: string;
	/** IANA zone the pilot is acclimated to. */
	bodyTz: string;
	/** No caffeine within this many hours of planned sleep. */
	caffeineCutoffH: number;
}

export interface Pilot {
	id: string;
	label: string;
}

export interface PlanAirport {
	id: string;
	name?: string;
	tz: string;
	lat: number | null;
	lon: number | null;
}

export interface CrewInput {
	/** Two to four pilots. */
	pilots: Pilot[];
	/** Id of the pilot using the tool. */
	you: string;
	takeoff: [string, string];
	landing: [string, string];
	facility: Facility;
	priority: Priority;
	/** No rest before takeoff + this. */
	climbBufferMin: number;
	/** Landing crew back in seat at least this long before landing. */
	seatLeadMin: number;
	/** Start of a break not counted as sleep. */
	settleMin: number;
	/** End of a break not counted as sleep (inertia, washing up, brief). */
	wakeBufferMin: number;
}

export interface RestPlanInput {
	from: PlanAirport;
	to: PlanAirport;
	/** Takeoff. Off-block and takeoff are treated as the same instant. */
	departureUtc: number;
	blockMin: number;
	reportLeadMin: number;
	/** Hotel or home to the FBO. */
	leaveForReportMin: number;
	releaseMin: number;
	/** FBO to hotel. */
	transitMin: number;
	nextReportUtc: number | null;
	minRestH: number;
	mustBeUpByUtc: number | null;
	preShiftDays: 0 | 1 | 2 | 3;
	strategy: Strategy;
	crew: CrewInput;
	habits: Habits;
}

export type EventKind =
	| 'sleep'
	| 'nap'
	| 'caffeine'
	| 'caffeine-cutoff'
	| 'light-seek'
	| 'light-avoid'
	| 'report'
	| 'leave'
	| 'takeoff'
	| 'rest-break'
	| 'landing'
	| 'release'
	| 'meal'
	| 'note';

export type Where = 'origin' | 'air' | 'destination';
export type Daylight = 'day' | 'night' | 'mixed';

export interface PlanEvent {
	kind: EventKind;
	startUtc: number;
	endUtc?: number;
	title: string;
	detail: string;
	where: Where;
	forPilot?: string;
	daylight?: Daylight;
}

export interface CrewBreak {
	pilot: string;
	startUtc: number;
	endUtc: number;
	effSleepMin: number;
	/** 1-based position of this break in the sequence. */
	ordinal: number;
}

export interface CrewPlan {
	breaks: CrewBreak[];
	windowStartUtc: number;
	windowEndUtc: number;
	/** Predicted alertness of each landing pilot ten minutes before landing. */
	landingAlertness: Record<string, number>;
	/** Short description of the chosen pattern, e.g. "3 breaks". */
	pattern: string;
	fallback: boolean;
}

export interface AdaptDay {
	dateLocal: string;
	bodyOffsetMin: number;
	cbtMinUtc: number;
	sleep: { startUtc: number; endUtc: number };
	seekLight: [number, number][];
	avoidLight: [number, number][];
	sunrise: number | null;
	sunset: number | null;
	remainingShiftH: number;
}

export type Severity = 'info' | 'warn' | 'danger';

export interface PlanWarning {
	severity: Severity;
	message: string;
}

export interface AlertnessSample {
	t: number;
	plan: number;
	baseline: number;
	/** True while the plan has the pilot asleep. */
	asleep: boolean;
}

export interface RestPlan {
	summary: {
		deltaH: number;
		direction: 'east' | 'west' | 'none';
		strategy: 'stay' | 'adapt';
		strategyReason: string;
		shiftDirection: 'advance' | 'delay' | 'none';
		daysToAdapt: number;
		takeoffBodyHour: number;
		landingBodyHour: number;
		woclOverlapMin: number;
		arrivalUtc: number;
		bodyTz: string;
		landingAlertness: number;
		baselineLandingAlertness: number;
	};
	events: PlanEvent[];
	crew: CrewPlan | null;
	alertness: AlertnessSample[];
	days: AdaptDay[];
	warnings: PlanWarning[];
	/** Body clock offset over time; read with `offsetFromSteps`. */
	bodyClock: { from: number; offsetMin: number }[];
}
