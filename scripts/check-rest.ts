// Checks for the red-eye rest planner: time zones, alertness model, strategy, planner.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
	HOUR,
	MIN,
	inZone,
	offsetMinutes,
	tzDeltaHours,
	zonedToUtc
} from '../src/lib/rest/time.ts';
import { alertnessOf, simulate, type SimContext, type SimState } from '../src/lib/rest/alertness.ts';
import { chooseStrategy } from '../src/lib/rest/strategy.ts';
import { buildRestPlan } from '../src/lib/rest/planner.ts';
import { formFromQuery, formToQuery, resolveForm } from '../src/lib/rest/query.ts';
import { FIXTURES, KTEB, EGGW, habits } from './rest-fixtures.ts';

// Host time zone regression: print a fingerprint and exit when asked.
if (process.env.REST_FINGERPRINT === '1') {
	const p = buildRestPlan(FIXTURES.tebLtn());
	console.log(JSON.stringify({ e: p.events.map((e) => [e.kind, e.startUtc, e.endUtc]), c: p.crew?.breaks, s: p.summary }));
	process.exit(0);
}

let pass = 0;
const fails: string[] = [];
const check = (n: string, ok: boolean, d = '') => {
	if (ok) pass++;
	else fails.push(`${n}${d ? ': ' + d : ''}`);
};

// time.ts -------------------------------------------------------------------------------------------
const jan = Date.UTC(2026, 0, 15, 12);
const jul = Date.UTC(2026, 6, 15, 12);
check('NY offset Jan', offsetMinutes('America/New_York', jan) === -300);
check('NY offset Jul', offsetMinutes('America/New_York', jul) === -240);
check('London offset Jul', offsetMinutes('Europe/London', jul) === 60);
check('Kolkata offset', offsetMinutes('Asia/Kolkata', jan) === 330);
check('St Johns offset', offsetMinutes('America/St_Johns', jan) === -210);

const gap = zonedToUtc('2026-03-08', '02:30', 'America/New_York');
check('spring-forward gap resolves', !Number.isNaN(gap) && inZone(gap, 'America/New_York').time === '03:30', inZone(gap, 'America/New_York').time);
const amb = zonedToUtc('2026-11-01', '01:30', 'America/New_York');
check('fall-back ambiguity picks earlier', amb === Date.UTC(2026, 10, 1, 5, 30), new Date(amb).toISOString());
check('plain conversion', zonedToUtc('2026-12-05', '22:00', 'America/New_York') === Date.UTC(2026, 11, 6, 3));
check('round trip', inZone(zonedToUtc('2026-07-04', '09:15', 'Europe/London'), 'Europe/London').time === '09:15');

check('LA to NY +3', tzDeltaHours('America/Los_Angeles', 'America/New_York', jan) === 3);
check('NY to Tokyo normalises', tzDeltaHours('America/New_York', 'Asia/Tokyo', jan) === -10);

// Host TZ independence
const here = fileURLToPath(import.meta.url);
const run = (tz: string) =>
	spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--import', './scripts/ts-register.mjs', here], {
		env: { ...process.env, TZ: tz, REST_FINGERPRINT: '1' },
		encoding: 'utf8'
	}).stdout;
const fpUtc = run('UTC');
const fpAkl = run('Pacific/Auckland');
check('host TZ does not change the plan', fpUtc.length > 100 && fpUtc === fpAkl);

// alertness.ts --------------------------------------------------------------------------------------
const ctx: SimContext = { bodyOffsetAt: () => -300, habits: { bed: 22.5, wake: 6.5 } };
const start: SimState = { t: Date.UTC(2026, 0, 1, 11, 30), S: 8, lastWakeUtc: null, awakeSince: Date.UTC(2026, 0, 1, 11, 30) };
const nights = [0, 1, 2, 3].map((k) => {
	const s = Date.UTC(2026, 0, 1 + k, 3, 30); // 22:30 EST the evening before
	return { startUtc: s, endUtc: s + 8 * HOUR, facility: 1, settleMin: 0, wakeBufferMin: 0 };
}).slice(1);
const samples: { t: number; a: number }[] = [];
simulate(start, nights, Date.UTC(2026, 0, 4, 3, 30), ctx, (t, a, asleep) => {
	if (!asleep) samples.push({ t, a });
});
const lastDay = samples.filter((s) => s.t >= Date.UTC(2026, 0, 3, 11, 30) && s.t < Date.UTC(2026, 0, 4, 3, 30));
const peak = lastDay.reduce((b, s) => (s.a > b.a ? s : b));
const peakLocal = Number(inZone(peak.t, 'America/New_York').time.slice(0, 2));
check('alertness peaks in the day', peakLocal >= 9 && peakLocal <= 18, String(peakLocal));

const after = (hours: number) => {
	const r = simulate(start, [], start.t + hours * HOUR, ctx);
	return r.state;
};
const s16 = after(16);
const s40 = after(40);
check('more hours awake, less alert (same body time)', alertnessOf(s40, ctx) < alertnessOf(s16, ctx));

const napped = simulate(start, [{ startUtc: start.t, endUtc: start.t + HOUR, facility: 1, settleMin: 0, wakeBufferMin: 0 }], start.t + HOUR + 5 * MIN, ctx).state;
const later = simulate(napped, [], start.t + 2 * HOUR, ctx).state;
const inertia5 = alertnessOf(napped, ctx) - (napped.S);
const inertia60 = alertnessOf(later, ctx) - later.S;
check('sleep inertia fades', inertia5 < inertia60 - 2, `${inertia5} vs ${inertia60}`);

// strategy.ts ---------------------------------------------------------------------------------------
check('LAS-TEB short layover stays', chooseStrategy(3, 30, 'auto').strategy === 'stay');
const ltn = chooseStrategy(5, 144, 'auto');
check('TEB-LTN 4 day layover is too short for a 5 h advance', chooseStrategy(5, 96, 'auto').strategy === 'stay');
check('TEB-LTN 6 day layover adapts by advancing', ltn.strategy === 'adapt' && ltn.shiftDirection === 'advance');
const tyo = chooseStrategy(10, null, 'auto');
check('large eastward shift solved as a delay', tyo.shiftDirection === 'delay' && tyo.antidromic);
check('no change stays', chooseStrategy(0, null, 'auto').strategy === 'stay');
check('small change stays', chooseStrategy(2, null, 'auto').strategy === 'stay');
check('westbound delays', chooseStrategy(-3, 200, 'adapt').shiftDirection === 'delay');

// planner.ts ----------------------------------------------------------------------------------------
for (const [name, make] of Object.entries(FIXTURES)) {
	const input = make();
	const plan = buildRestPlan(input);
	const leave = input.departureUtc - (input.reportLeadMin + input.leaveForReportMin) * MIN;
	const sorted = plan.events.every((e, i) => i === 0 || plan.events[i - 1].startUtc <= e.startUtc);
	check(`${name}: events sorted`, sorted);
	const nap = plan.events.find((e) => e.kind === 'nap' && e.startUtc < input.departureUtc);
	check(`${name}: nap ends ≥60 min before leaving`, nap === undefined || nap.endUtc! <= leave - 60 * MIN);
	const sleeps = plan.events.filter((e) => ['sleep', 'nap', 'rest-break'].includes(e.kind));
	const caffeine = plan.events.filter((e) => e.kind === 'caffeine');
	for (const c of caffeine) {
		const clash = sleeps.find((s) => s.startUtc > c.startUtc && s.startUtc - c.startUtc < input.habits.caffeineCutoffH * HOUR);
		// The pre-descent dose is the one deliberate exception, and it says so.
		const exception = c.title.includes('descent');
		check(`${name}: caffeine respects cutoff`, clash === undefined || exception, c.title);
	}
	check(`${name}: alertness series`, plan.alertness.length > 50 && plan.alertness.every((s) => Number.isFinite(s.plan) && Number.isFinite(s.baseline)));
	if (plan.summary.strategy === 'adapt') {
		const arrivalNap = plan.events.find((e) => e.kind === 'nap' && e.startUtc > input.departureUtc);
		check(`${name}: arrival nap ≤ 3 h`, arrivalNap !== undefined && arrivalNap.endUtc! - arrivalNap.startUtc <= 3 * HOUR);
	}
}

// Eastbound adapt: sunglasses from landing until body CBTmin, then light.
{
	const input = FIXTURES.tebLtnEarly();
	const plan = buildRestPlan(input);
	const L = input.departureUtc + input.blockMin * MIN;
	const avoid = plan.events.find((e) => e.kind === 'light-avoid' && e.startUtc >= L);
	check('east day 1 avoid-light starts at landing', avoid !== undefined && avoid.startUtc === L);
	const day1 = plan.days[0];
	check('east day 1 CBTmin ≈ 09:30 local', day1 !== undefined && inZone(day1.cbtMinUtc, 'Europe/London').time === '09:30', day1 && inZone(day1.cbtMinUtc, 'Europe/London').time);
	const seek = plan.events.find((e) => e.kind === 'light-seek' && e.startUtc >= L);
	check('east day 1 seek-light ends ≈ 13:30 local', seek !== undefined && inZone(seek.endUtc!, 'Europe/London').time === '13:30');
	check('adapt days shift CBTmin earlier', plan.days.length >= 2 && plan.days[1].cbtMinUtc - plan.days[0].cbtMinUtc < 24 * HOUR);
}

// No time change: stay, no adapt days.
{
	const plan = buildRestPlan(FIXTURES.noTzChange());
	check('no tz change stays', plan.summary.strategy === 'stay' && plan.days.length === 0);
}

// Next report too soon.
{
	const base = FIXTURES.lasTeb();
	const L = base.departureUtc + base.blockMin * MIN;
	const plan = buildRestPlan({ ...base, nextReportUtc: L + 8 * HOUR });
	check('short rest warns', plan.warnings.some((w) => w.severity === 'danger' && w.message.includes('Rest before')));
	check('short layover stays', plan.summary.strategy === 'stay');
}

// The plan beats the baseline at landing for a 3-pilot crew.
{
	const plan = buildRestPlan(FIXTURES.tebLtn());
	check('plan ≥ baseline at landing', plan.summary.landingAlertness >= plan.summary.baselineLandingAlertness - 0.05,
		`${plan.summary.landingAlertness} vs ${plan.summary.baselineLandingAlertness}`);
}

// query.ts ------------------------------------------------------------------------------------------
{
	const sp = new URLSearchParams('f=kteb&t=EGGW&d=2026-12-05T22:00&b=405&c=3&y=1&ld=1,2&fac=seat&adv=sl60.cb20');
	const form = formFromQuery(sp);
	check('query parses', form.f === 'KTEB' && form.b === '6:45' && form.y === 1 && form.ld.join() === '1,2' && form.adv.sl === 60 && form.adv.cb === 20);
	const again = formFromQuery(formToQuery(form));
	check('query round trips', JSON.stringify(again) === JSON.stringify(form));
	const airports = new Map([
		['KTEB', KTEB],
		['EGGW', EGGW]
	]);
	const r = resolveForm(form, airports, habits('America/New_York'));
	check('form resolves', r.input !== null && r.input.crew.you === 'p1' && r.input.blockMin === 405, r.errors.join('; '));
	const bad = resolveForm({ ...form, to: [0, 0] }, airports, habits('America/New_York'));
	check('duplicate crew rejected', bad.input === null && bad.errors.length > 0);
	const unknown = resolveForm({ ...form, t: 'ZZZZ' }, airports, habits('America/New_York'));
	check('unknown airport rejected', unknown.input === null && unknown.errors.some((e) => e.includes('ZZZZ')));
	// Show time: same day, previous day, Zulu, too early, and the fallback.
	const dep = { ...form, d: '2026-12-05T22:00', sh: '20:45' };
	const same = resolveForm(dep, airports, habits('America/New_York'));
	check('show time sets the lead', same.input?.reportLeadMin === 75, String(same.input?.reportLeadMin));
	check('show time round trips', formFromQuery(formToQuery(dep)).sh === '20:45');
	const overnight = resolveForm({ ...form, d: '2026-12-06T00:30', sh: '23:15' }, airports, habits('America/New_York'));
	check('show time before midnight for an after-midnight departure', overnight.input?.reportLeadMin === 75, String(overnight.input?.reportLeadMin));
	const zulu = resolveForm({ ...form, z: true, d: '2026-12-06T03:00', sh: '01:30' }, airports, habits('America/New_York'));
	check('show time in Zulu', zulu.input?.reportLeadMin === 90);
	const early = resolveForm({ ...form, d: '2026-12-05T22:00', sh: '22:30' }, airports, habits('America/New_York'));
	check('show more than 12 h early rejected', early.input === null && early.errors.some((e) => e.includes('Show time')));
	check('no show time falls back to the lead', resolveForm({ ...form, sh: '' }, airports, habits('America/New_York')).input?.reportLeadMin === 60);
	check('form plan adapts to the destination', same.input?.strategy === 'adapt' && same.input?.nextReportUtc === null);
	const shown = buildRestPlan(same.input!);
	const showEvent = shown.events.find((e) => e.kind === 'report');
	check('show event at the show time', showEvent !== undefined && inZone(showEvent.startUtc, 'America/New_York').time === '20:45');
	check('incomplete is not an error', resolveForm({ ...form, d: '' }, airports, habits('America/New_York')).incomplete);
}

console.log(`rest: ${pass} passed, ${fails.length} failed`);
for (const f of fails) console.log('  FAIL', f);
if (fails.length > 0) process.exit(1);
