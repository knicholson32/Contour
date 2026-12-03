// Shared scenarios for the rest planner checks.
import type { CrewInput, Habits, PlanAirport, RestPlanInput } from '../src/lib/rest/types.ts';
import { zonedToUtc } from '../src/lib/rest/time.ts';

const ap = (id: string, tz: string, lat: number, lon: number): PlanAirport => ({ id, tz, lat, lon });
export const KTEB = ap('KTEB', 'America/New_York', 40.85, -74.06);
export const EGGW = ap('EGGW', 'Europe/London', 51.87, -0.37);
export const KLAS = ap('KLAS', 'America/Los_Angeles', 36.08, -115.15);
export const KPBI = ap('KPBI', 'America/New_York', 26.68, -80.1);
export const KVNY = ap('KVNY', 'America/Los_Angeles', 34.21, -118.49);
export const RJTT = ap('RJTT', 'Asia/Tokyo', 35.55, 139.78);

export const habits = (bodyTz: string): Habits => ({ bedtime: '22:30', wake: '06:30', bodyTz, caffeineCutoffH: 6 });

export const crew = (n: 2 | 3 | 4, over: Partial<CrewInput> = {}): CrewInput => {
	const labels = ['PIC', 'SIC', 'FO2', 'FO3'].slice(0, n);
	return {
		pilots: labels.map((label, i) => ({ id: `p${i}`, label })),
		you: 'p0',
		takeoff: ['p0', 'p1'],
		landing: ['p0', 'p1'],
		facility: 'berth',
		priority: 'landing',
		climbBufferMin: 30,
		seatLeadMin: 45,
		settleMin: 10,
		wakeBufferMin: 20,
		...over
	};
};

export const scenario = (
	from: PlanAirport,
	to: PlanAirport,
	date: string,
	time: string,
	blockMin: number,
	c: CrewInput,
	over: Partial<RestPlanInput> = {}
): RestPlanInput => ({
	from,
	to,
	departureUtc: zonedToUtc(date, time, from.tz),
	blockMin,
	reportLeadMin: 60,
	leaveForReportMin: 45,
	releaseMin: 30,
	transitMin: 30,
	nextReportUtc: null,
	minRestH: 10,
	mustBeUpByUtc: null,
	preShiftDays: 0,
	strategy: 'auto',
	crew: c,
	habits: habits(from.tz),
	...over
});

export const FIXTURES = {
	tebLtn: () => scenario(KTEB, EGGW, '2026-12-05', '22:00', 405, crew(3)),
	tebLtnEarly: () => scenario(KTEB, EGGW, '2026-12-05', '20:00', 405, crew(3)),
	lasTeb: () => scenario(KLAS, KTEB, '2026-12-05', '23:30', 285, crew(3, { facility: 'seat' })),
	twoPilot: () => scenario(KLAS, KTEB, '2026-12-05', '23:30', 285, crew(2)),
	fourPilot: () => scenario(KTEB, RJTT, '2026-12-05', '23:00', 720, crew(4)),
	tooShort: () => scenario(KTEB, KPBI, '2026-12-05', '23:00', 120, crew(3)),
	noTzChange: () => scenario(KTEB, KPBI, '2026-12-05', '23:30', 165, crew(2)),
	westbound: () => scenario(KTEB, KVNY, '2026-12-05', '21:00', 360, crew(3))
};
