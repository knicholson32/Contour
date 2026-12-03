/**
 * Builds a complete red-eye rest plan from flight, crew and habit inputs.
 *
 * Order of work (the nap and the crew allocation depend on each other):
 *   1. habits, strategy, pre-shift nights and the night before
 *   2. the nap, assuming the pilot's equal-split in-flight break
 *   3. the crew solver, given that pre-flight history
 *   4. the nap again with the pilot's actual break; re-solve if it changed
 *      (at most twice; in practice it settles immediately)
 *   5. arrival through adaptation or next report
 *   6. alertness for the plan and for a do-nothing baseline
 */
import {
	DAY,
	HOUR,
	MIN,
	addDaysIso,
	bodyHour,
	fmtDuration,
	hhmmToHours,
	hoursToHhmm,
	inZone,
	offsetMinutes,
	prevBodyHour,
	zonedToUtc
} from './time';
import { FACILITY_EFFICIENCY, sleepDurationH, type HabitHours } from './propensity';
import { RISK_THRESHOLD, simulate, type SimContext, type SimState, type SleepBout } from './alertness';
import { ADVANCE_PER_DAY_H, DELAY_PER_DAY_H, chooseStrategy } from './strategy';
import { equalSplit, solveCrew, type SolveResult } from './augment';
import { napCandidates, nightBefore, preShiftNights, type Interval2 } from './preflight';
import { PRE_REPORT_CLEARANCE_MIN, buildPostArrival, daylightOf } from './postArrival';
import { BodyClock, fixedClock } from './clock';
import type { AlertnessSample, PlanEvent, PlanWarning, RestPlan, RestPlanInput, Where } from './types';

export const BURN_IN_NIGHTS = 3;
const CHART_STEP = 15 * MIN;

const ground = (startUtc: number, endUtc: number): SleepBout => ({
	startUtc,
	endUtc,
	facility: FACILITY_EFFICIENCY.ground,
	settleMin: 0,
	wakeBufferMin: 0
});

const normaliseH = (h: number): number => {
	let d = h;
	while (d > 12) d -= 24;
	while (d <= -12) d += 24;
	return d;
};

export const buildRestPlan = (input: RestPlanInput): RestPlan => {
	const { crew, habits } = input;
	const h: HabitHours = { bed: hhmmToHours(habits.bedtime), wake: hhmmToHours(habits.wake) };
	const dur = sleepDurationH(h);
	const T = input.departureUtc;
	const L = T + input.blockMin * MIN;
	const reportAt = T - input.reportLeadMin * MIN;
	const leaveAt = reportAt - input.leaveForReportMin * MIN;
	const releaseAt = L + input.releaseMin * MIN;
	const atRest = releaseAt + input.transitMin * MIN;
	const n = crew.pilots.length;
	const youLabel = crew.pilots.find((p) => p.id === crew.you)?.label ?? 'You';
	const labelOf = (id: string) => crew.pilots.find((p) => p.id === id)?.label ?? id;

	const warnings: PlanWarning[] = [];
	const events: PlanEvent[] = [];
	const where = (t: number): Where => (t < T ? 'origin' : t < L ? 'air' : 'destination');
	const tzAt = (t: number) => (t < T ? input.from.tz : input.to.tz);
	const localHhmm = (t: number) => inZone(t, tzAt(t)).time;
	const add = (e: Omit<PlanEvent, 'where'> & { where?: Where }) => events.push({ where: where(e.startUtc), ...e });

	// 1. Strategy -----------------------------------------------------------------------------------
	const offset0 = offsetMinutes(habits.bodyTz, T);
	const deltaH = normaliseH((offsetMinutes(input.to.tz, L) - offset0) / 60);
	const layoverH = input.nextReportUtc === null ? null : (input.nextReportUtc - L) / HOUR;
	const strat = chooseStrategy(deltaH, layoverH, input.strategy);

	const clock = new BodyClock(offset0);
	let preShiftMin = 0;
	if (strat.strategy === 'adapt' && input.preShiftDays > 0) {
		const rate = (strat.shiftDirection === 'advance' ? ADVANCE_PER_DAY_H : DELAY_PER_DAY_H) * 60;
		preShiftMin = Math.sign(strat.shiftH) * Math.min(input.preShiftDays * rate, Math.abs(strat.shiftH) * 60);
	}
	const offPre = offset0 + preShiftMin;
	const nb = nightBefore(leaveAt, offPre, h, input.mustBeUpByUtc);
	const pre = preShiftNights(nb.startUtc, input.preShiftDays, offset0, preShiftMin, h);
	for (const night of pre) clock.set(night.startUtc - 6 * HOUR, night.offsetMin);
	clock.set(nb.startUtc - 6 * HOUR, offPre);

	const ctx: SimContext = { bodyOffsetAt: clock.at, habits: h };

	// Burn-in: habitual nights before anything changes, so S starts at steady state.
	const firstNight = pre.length > 0 ? pre[0].startUtc : nb.startUtc;
	const burn: SleepBout[] = [];
	for (let k = BURN_IN_NIGHTS; k >= 1; k--) {
		const s = prevBodyHour(firstNight - k * DAY + 6 * HOUR, offset0, h.bed);
		burn.push(ground(s, s + dur * HOUR));
	}
	const t0 = Math.floor((burn[0].startUtc - 16 * HOUR) / CHART_STEP) * CHART_STEP;
	const simStart: SimState = { t: t0, S: 8, lastWakeUtc: null, awakeSince: t0 };
	const preBouts: SleepBout[] = [...burn, ...pre.map((p) => ground(p.startUtc, p.endUtc)), ground(nb.startUtc, nb.endUtc)];
	const atWake = simulate(simStart, preBouts, nb.endUtc, ctx).state;

	// 2–4. Nap and crew allocation -------------------------------------------------------------------
	const facility = FACILITY_EFFICIENCY[crew.facility];
	const breakBout = ([s, e]: [number, number]): SleepBout => ({
		startUtc: s,
		endUtc: e,
		facility,
		settleMin: crew.settleMin,
		wakeBufferMin: crew.wakeBufferMin
	});
	const equalBreaks: [number, number][] =
		n >= 3
			? equalSplit(crew, T, L)
					.filter((s) => s.pilots.includes(crew.you))
					.map((s) => [s.start, s.end])
			: [];

	const scoreNap = (nap: Interval2 | null, breaks: [number, number][]): number => {
		let minA = Infinity;
		const bouts = [...(nap === null ? [] : [ground(nap.startUtc, nap.endUtc)]), ...breaks.map(breakBout)];
		simulate(atWake, bouts, L, ctx, (t, a, asleep) => {
			if (t >= T && !asleep && a < minA) minA = a;
		});
		return minA;
	};
	const candidates = napCandidates(nb.endUtc, leaveAt);
	const chooseNap = (breaks: [number, number][]): Interval2 | null => {
		let best: Interval2 | null = null;
		let bestScore = -Infinity;
		// Candidates come longest first, so a near-tie keeps the longer nap.
		for (const c of candidates) {
			const s = scoreNap(c, breaks);
			if (s > bestScore + 0.01) {
				best = c;
				bestScore = s;
			}
		}
		return best;
	};
	const solve = (nap: Interval2 | null): SolveResult => {
		const st = simulate(atWake, nap === null ? [] : [ground(nap.startUtc, nap.endUtc)], T, ctx).state;
		return solveCrew({ crew, takeoffUtc: T, landingUtc: L, stateAtTakeoff: st, ctx, facility });
	};
	const yours = (r: SolveResult): [number, number][] =>
		r.breaks.filter((b) => b.pilot === crew.you).map((b) => [b.startUtc, b.endUtc]);

	let nap = chooseNap(equalBreaks);
	let crewRes = solve(nap);
	for (let i = 0; i < 2; i++) {
		const again = chooseNap(yours(crewRes));
		if (again?.startUtc === nap?.startUtc && again?.endUtc === nap?.endUtc) break;
		nap = again;
		crewRes = solve(nap);
	}
	const userBreaks = yours(crewRes);
	warnings.push(...crewRes.warnings);

	if (nap === null) {
		warnings.push({
			severity: 'danger',
			message: 'There is no room for a pre-flight nap between waking and leaving for report.'
		});
	} else if (nap.endUtc - nap.startUtc < 90 * MIN) {
		warnings.push({
			severity: 'warn',
			message: `The best pre-flight nap is only ${Math.round((nap.endUtc - nap.startUtc) / MIN)} min. A 90–120 min nap helps most before a night duty.`
		});
	}

	// 5. Arrival ------------------------------------------------------------------------------------
	const remainingMin = strat.shiftH * 60 - preShiftMin;
	const post = buildPostArrival({
		landingUtc: L,
		atRestUtc: atRest,
		to: input.to,
		habits: h,
		clock,
		strategy: strat.strategy,
		remainingMin,
		nextReportUtc: input.nextReportUtc
	});

	// 6. Alertness: plan vs baseline ---------------------------------------------------------------
	const lastSleepEnd = Math.max(atRest, ...post.sleeps.map((s) => s.endUtc));
	const endUtc = Math.min(input.nextReportUtc ?? lastSleepEnd + 8 * HOUR, atRest + 8 * DAY);
	const chartFrom = nb.startUtc - 2 * HOUR;

	const planBouts: SleepBout[] = [
		...preBouts,
		...(nap === null ? [] : [ground(nap.startUtc, nap.endUtc)]),
		...userBreaks.map(breakBout),
		...post.sleeps.map((s) => ground(s.startUtc, s.endUtc))
	];

	// Baseline: habitual sleep at home, no sleep-in, no nap, an even in-flight
	// split, then bed at the usual local time at the destination.
	const baseBouts: SleepBout[] = [...burn];
	for (const night of [...pre, nb]) {
		const s = prevBodyHour(night.startUtc + 6 * HOUR, offset0, h.bed);
		baseBouts.push(ground(s, Math.min(s + dur * HOUR, leaveAt)));
	}
	baseBouts.push(...equalBreaks.map(breakBout));
	const arrivalDate = inZone(atRest, input.to.tz).date;
	let baseBed = zonedToUtc(arrivalDate, habits.bedtime, input.to.tz);
	if (baseBed < atRest + HOUR) baseBed = zonedToUtc(addDaysIso(arrivalDate, 1), habits.bedtime, input.to.tz);
	const reportLimit = input.nextReportUtc === null ? Infinity : input.nextReportUtc - PRE_REPORT_CLEARANCE_MIN * MIN;
	for (let b = baseBed; b < endUtc; b += DAY) {
		const e = Math.min(b + dur * HOUR, reportLimit);
		if (e - b > 30 * MIN) baseBouts.push(ground(b, e));
	}

	const series = new Map<number, AlertnessSample>();
	simulate(simStart, planBouts, endUtc, ctx, (t, a, asleep) => {
		if (t >= chartFrom && (t - t0) % CHART_STEP === 0) series.set(t, { t, plan: a, baseline: NaN, asleep });
	});
	simulate(simStart, baseBouts, endUtc, { bodyOffsetAt: fixedClock(offset0), habits: h }, (t, a) => {
		const s = series.get(t);
		if (s !== undefined) s.baseline = a;
	});
	const alertness = [...series.values()];
	const nearest = (t: number) =>
		alertness.reduce((best, s) => (Math.abs(s.t - t) < Math.abs(best.t - t) ? s : best), alertness[0]);
	const landingSample = nearest(L - 10 * MIN);

	// Events ----------------------------------------------------------------------------------------
	const advancing = strat.strategy === 'adapt' && strat.shiftDirection === 'advance';
	for (const night of pre) {
		const s = night.startUtc;
		const e = night.endUtc;
		add({
			kind: 'sleep',
			startUtc: s,
			endUtc: e,
			title: `Shift sleep: bed at ${localHhmm(s)}`,
			detail: `Pre-trip shift toward ${input.to.id}. Go to bed and get up ${advancing ? 'earlier' : 'later'} than usual.`
		});
		if (advancing) {
			add({ kind: 'light-seek', startUtc: e, endUtc: e + 3 * HOUR, title: 'Get bright light', detail: 'Outside or by a window right after waking.' });
			add({ kind: 'light-avoid', startUtc: s - 3 * HOUR, endUtc: s, title: 'Keep the evening dim', detail: 'Low lights, screens dimmed.' });
		} else {
			add({ kind: 'light-seek', startUtc: s - 4 * HOUR, endUtc: s - HOUR, title: 'Get bright light', detail: 'Bright evening light pushes your clock later.' });
			add({ kind: 'light-avoid', startUtc: e, endUtc: e + 3 * HOUR, title: 'Avoid morning light', detail: 'Sunglasses outdoors until mid-morning.' });
		}
	}

	add({
		kind: 'sleep',
		startUtc: nb.startUtc,
		endUtc: nb.endUtc,
		title: 'Sleep in. No early alarm',
		detail: `Go to bed at your usual time and sleep until ${localHhmm(nb.endUtc)} if you can. Every extra hour now is an hour less awake at landing.`
	});

	if (nap !== null) {
		const len = Math.round((nap.endUtc - nap.startUtc) / MIN);
		add({
			kind: 'nap',
			startUtc: nap.startUtc,
			endUtc: nap.endUtc,
			title: `Nap ${len} min`,
			detail: `Dark, cool room. Set an alarm for ${localHhmm(nap.endUtc)}. It ends ${Math.round((leaveAt - nap.endUtc) / MIN)} min before you leave so grogginess can clear.`
		});
		add({ kind: 'meal', startUtc: nap.startUtc - 45 * MIN, title: 'Light meal', detail: 'Eat lightly before the nap. Avoid a heavy meal.' });
		const cutoff = nap.startUtc - habits.caffeineCutoffH * HOUR;
		if (cutoff > nb.endUtc) {
			add({
				kind: 'caffeine-cutoff',
				startUtc: cutoff,
				title: 'Last caffeine before the nap',
				detail: `Caffeine within ${habits.caffeineCutoffH} h of sleep cuts sleep even when you don't notice it.`
			});
		} else {
			add({
				kind: 'caffeine-cutoff',
				startUtc: nb.endUtc,
				title: 'No caffeine before the nap',
				detail: `The nap is less than ${habits.caffeineCutoffH} h after you wake.`
			});
		}
	}

	add({ kind: 'meal', startUtc: leaveAt - 45 * MIN, title: 'Light meal before leaving', detail: 'Something light. A heavy meal makes the WOCL harder.' });
	add({ kind: 'leave', startUtc: leaveAt, title: 'Leave for the airport', detail: `${input.leaveForReportMin} min to the FBO.` });
	add({ kind: 'report', startUtc: reportAt, title: 'Show at the airport', detail: `${fmtDuration(input.reportLeadMin)} before departure.` });

	// Caffeine at report only if the next planned sleep is far enough away.
	const plannedSleeps = [...userBreaks.map(([s]) => s), ...post.sleeps.map((s) => s.startUtc)].filter((s) => s > reportAt);
	const nextSleep = plannedSleeps.length > 0 ? Math.min(...plannedSleeps) : Infinity;
	if (nextSleep - reportAt >= habits.caffeineCutoffH * HOUR) {
		add({ kind: 'caffeine', startUtc: reportAt, title: 'Caffeine OK', detail: 'Your next planned sleep is far enough away.' });
	} else {
		add({
			kind: 'note',
			startUtc: reportAt,
			title: 'Skip caffeine at report',
			detail: `Your next sleep starts at ${localHhmm(nextSleep)}, within ${habits.caffeineCutoffH} h.`
		});
	}

	add({ kind: 'takeoff', startUtc: T, title: `Takeoff from ${input.from.id}`, detail: `${fmtDuration(input.blockMin)} to ${input.to.id}.`, where: 'air' });

	if (n === 2) {
		add({
			kind: 'note',
			startUtc: T + crew.climbBufferMin * MIN,
			title: 'No in-flight sleep on a two-pilot crew',
			detail: 'Keep the flight deck bright, stay hydrated, talk, and move when you can.',
			where: 'air'
		});
	}
	for (const [s, e] of userBreaks) {
		add({
			kind: 'rest-break',
			startUtc: s,
			endUtc: e,
			forPilot: crew.you,
			title: `Your rest break (${fmtDuration((e - s) / MIN)})`,
			detail: `Eye mask and earplugs. Up ${crew.wakeBufferMin} min before the end to wake and brief.`,
			where: 'air'
		});
	}

	// Bright light before body CBTmin pushes the clock later: the wrong way when flying east.
	if (advancing) {
		add({
			kind: 'note',
			startUtc: T,
			title: 'Flight deck light',
			detail: 'Bright light keeps you alert but nudges your clock later. On duty, alertness wins. Keep it bright.',
			where: 'air'
		});
	}

	const youLand = crew.landing.includes(crew.you);
	if (youLand && landingSample.plan < 8) {
		add({
			kind: 'caffeine',
			startUtc: L - 60 * MIN,
			title: 'Small caffeine dose before descent',
			detail: 'Predicted alertness at landing is low. This will shorten your sleep after arrival.',
			where: 'air'
		});
	}

	add({ kind: 'landing', startUtc: L, title: `Land at ${input.to.id}`, detail: '', where: 'destination' });
	add({ kind: 'release', startUtc: releaseAt, title: 'Released', detail: `${input.transitMin} min to rest.` });

	for (const s of post.sleeps) add({ kind: s.kind, startUtc: s.startUtc, endUtc: s.endUtc, title: s.title, detail: s.detail });
	for (const w of post.light) {
		const seek = w.kind === 'light-seek';
		add({
			kind: w.kind,
			startUtc: w.startUtc,
			endUtc: w.endUtc,
			daylight: w.daylight,
			title: seek ? 'Get bright light' : 'Avoid bright light',
			detail: seek
				? w.daylight === 'night'
					? 'It is dark outside. Use bright indoor light.'
					: 'Go outside. Daylight is the strongest signal.'
				: 'Sunglasses outdoors, dim lights indoors.'
		});
	}
	events.sort((a, b) => a.startUtc - b.startUtc);

	// Warnings --------------------------------------------------------------------------------------
	for (const [id, a] of Object.entries(crewRes.landingAlertness)) {
		if (a < RISK_THRESHOLD) {
			warnings.push({
				severity: 'danger',
				message: `Predicted alertness at landing is in the high-fatigue range for ${id === crew.you ? `you (${youLabel})` : labelOf(id)}.`
			});
		}
	}
	if (input.nextReportUtc !== null) {
		const restH = (input.nextReportUtc - releaseAt) / HOUR;
		if (restH < input.minRestH) {
			warnings.push({
				severity: 'danger',
				message: `Rest before the next report is ${restH.toFixed(1)} h, shorter than the ${input.minRestH} h you entered.`
			});
		}
		const longSleep = post.sleeps.some(
			(s) => s.endUtc - s.startUtc >= 7 * HOUR && s.endUtc <= input.nextReportUtc! - PRE_REPORT_CLEARANCE_MIN * MIN
		);
		if (!longSleep) {
			warnings.push({ severity: 'warn', message: 'There is no 7 h sleep opportunity before the next report.' });
		}
	}
	if (strat.antidromic && strat.strategy === 'adapt') {
		warnings.push({
			severity: 'info',
			message: `A ${Math.abs(deltaH)} h eastward change adjusts faster by shifting later (${Math.round(Math.abs(strat.shiftH) * 10) / 10} h at about 1.5 h/day) than earlier.`
		});
	}
	if (strat.assumedLongLayover) {
		warnings.push({ severity: 'info', message: 'No next report entered, so this assumes a long layover. Enter it for a tailored plan.' });
	}
	const dstFrom = offsetMinutes(input.from.tz, T - DAY) !== offsetMinutes(input.from.tz, T + DAY);
	const dstTo = offsetMinutes(input.to.tz, L - DAY) !== offsetMinutes(input.to.tz, L + 2 * DAY);
	if (dstFrom || dstTo) {
		warnings.push({ severity: 'info', message: 'Clocks change for daylight saving around this trip. Times shown already account for it.' });
	}
	const order = { danger: 0, warn: 1, info: 2 } as const;
	warnings.sort((a, b) => order[a.severity] - order[b.severity]);

	// Summary ---------------------------------------------------------------------------------------
	let wocl = 0;
	for (let t = T; t < L; t += 5 * MIN) {
		const bh = bodyHour(t, clock.at(t));
		if (bh >= 2 && bh < 6) wocl += 5;
	}

	return {
		summary: {
			deltaH,
			direction: strat.direction,
			strategy: strat.strategy,
			strategyReason: strat.reason,
			shiftDirection: strat.strategy === 'adapt' ? strat.shiftDirection : 'none',
			daysToAdapt: strat.strategy === 'adapt' ? strat.daysToAdapt : 0,
			takeoffBodyHour: bodyHour(T, clock.at(T)),
			landingBodyHour: bodyHour(L, clock.at(L)),
			woclOverlapMin: wocl,
			arrivalUtc: L,
			bodyTz: habits.bodyTz,
			landingAlertness: landingSample.plan,
			baselineLandingAlertness: landingSample.baseline
		},
		events,
		crew: n >= 3 ? crewRes : null,
		alertness,
		days: post.days,
		warnings,
		bodyClock: clock.list
	};
};

/** Body-clock hour as 'HH:mm'. */
export const fmtBodyHour = (h: number): string => hoursToHhmm(h);
export { daylightOf };
