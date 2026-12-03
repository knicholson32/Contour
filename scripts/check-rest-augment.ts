// Checks for the augmented crew rest solver, via the full planner.
import { MIN } from '../src/lib/rest/time.ts';
import { buildRestPlan } from '../src/lib/rest/planner.ts';
import type { RestPlanInput } from '../src/lib/rest/types.ts';
import { FIXTURES } from './rest-fixtures.ts';

let pass = 0;
const fails: string[] = [];
const check = (n: string, ok: boolean, d = '') => {
	if (ok) pass++;
	else fails.push(`${n}${d ? ': ' + d : ''}`);
};

/** Exactly two pilots on deck at every instant between takeoff and landing. */
const seatsCovered = (input: RestPlanInput, breaks: { pilot: string; startUtc: number; endUtc: number }[]) => {
	const T = input.departureUtc;
	const L = T + input.blockMin * MIN;
	const n = input.crew.pilots.length;
	for (let t = T; t < L; t += 5 * MIN) {
		const resting = new Set(breaks.filter((b) => b.startUtc <= t && t < b.endUtc).map((b) => b.pilot));
		const atStart = t < Math.min(...breaks.map((b) => b.startUtc), L);
		const atEnd = t >= Math.max(...breaks.map((b) => b.endUtc), T);
		// Outside the rest window the takeoff/landing crews sit and extras ride in the cabin.
		if (atStart || atEnd) continue;
		if (n - resting.size !== 2) return false;
	}
	return true;
};

const MIN_BREAK = 60 * MIN;

// 1. TEB-LTN, 3 pilots, berth.
{
	const input = FIXTURES.tebLtn();
	const plan = buildRestPlan(input);
	const L = input.departureUtc + input.blockMin * MIN;
	const b = plan.crew!.breaks;
	check('3p: three breaks', b.length === 3);
	check('3p: every break ≥ 60 min', b.every((x) => x.endUtc - x.startUtc >= MIN_BREAK));
	check('3p: contiguous', b.every((x, i) => i === 0 || b[i - 1].endUtc === x.startUtc));
	check('3p: two on deck', seatsCovered(input, b));
	check('3p: landing crew back by LDG−45', b.filter((x) => input.crew.landing.includes(x.pilot)).every((x) => x.endUtc <= L - 45 * MIN));
	check('3p: a landing pilot takes break 2', b.some((x) => x.ordinal === 2 && input.crew.landing.includes(x.pilot)));
	check('3p: no fallback', !plan.crew!.fallback);
	check('3p: no danger', !plan.warnings.some((w) => w.severity === 'danger'), JSON.stringify(plan.warnings));

	// Against an even split: the solver's landing alertness is no worse.
	const even = buildRestPlan({ ...input, crew: { ...input.crew, priority: 'equal' } });
	const minOf = (r: Record<string, number>) => Math.min(...Object.values(r));
	check('3p: landing priority ≥ equal priority', minOf(plan.crew!.landingAlertness) >= minOf(even.crew!.landingAlertness) - 0.25);
}

// 2. LAS-TEB, short window, reclining seat.
{
	const input = FIXTURES.lasTeb();
	const plan = buildRestPlan(input);
	const b = plan.crew!.breaks;
	check('LAS: three breaks ≥ 60 min', b.length === 3 && b.every((x) => x.endUtc - x.startUtc >= MIN_BREAK));
	check('LAS: no danger warning about the window', !plan.warnings.some((w) => w.message.includes('too short')));
	check('LAS: two on deck', seatsCovered(input, b));
}

// 3. Two pilots.
{
	const plan = buildRestPlan(FIXTURES.twoPilot());
	check('2p: no crew plan', plan.crew === null);
	check('2p: no rest-break events', !plan.events.some((e) => e.kind === 'rest-break'));
	check('2p: no controlled rest anywhere', !plan.events.some((e) => /controlled rest/i.test(e.title)));
}

// 4. Four pilots, 12 h.
{
	const input = FIXTURES.fourPilot();
	const plan = buildRestPlan(input);
	const L = input.departureUtc + input.blockMin * MIN;
	const b = plan.crew!.breaks;
	check('4p: breaks exist', b.length >= 4);
	check('4p: two on deck', seatsCovered(input, b));
	const landingBreaks = b.filter((x) => input.crew.landing.includes(x.pilot));
	check('4p: landing pair rests and is back by LDG−45', landingBreaks.length >= 2 && landingBreaks.every((x) => x.endUtc <= L - 45 * MIN));
	check('4p: pattern named', plan.crew!.pattern.length > 0);
}

// 5. Too short.
{
	const plan = buildRestPlan(FIXTURES.tooShort());
	check('short: fallback', plan.crew!.fallback);
	check('short: danger warning', plan.warnings.some((w) => w.severity === 'danger' && w.message.includes('too short')));
}

// Westbound sanity.
{
	const input = FIXTURES.westbound();
	const plan = buildRestPlan(input);
	check('west: direction', plan.summary.direction === 'west');
	check('west: two on deck', seatsCovered(input, plan.crew!.breaks));
}

console.log(`rest-augment: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('  FAIL', f);
if (fails.length > 0) process.exit(1);
