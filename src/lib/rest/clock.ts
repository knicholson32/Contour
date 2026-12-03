/**
 * The pilot's body clock, as a UTC offset in minutes that steps as the pilot
 * shifts toward a new zone. It is not an IANA zone and has no DST.
 */
export class BodyClock {
	private steps: { from: number; offsetMin: number }[];

	constructor(initialOffsetMin: number) {
		this.steps = [{ from: -Infinity, offsetMin: initialOffsetMin }];
	}

	/** From `fromUtc` on, the body clock runs at `offsetMin`. Steps must be added in time order. */
	set(fromUtc: number, offsetMin: number): void {
		const last = this.steps[this.steps.length - 1];
		if (fromUtc < last.from) throw new Error('BodyClock steps must be added in time order');
		if (last.offsetMin === offsetMin) return;
		this.steps.push({ from: fromUtc, offsetMin });
	}

	/** Steps for serialising; the first starts at the earliest safe integer. */
	get list(): BodyClockStep[] {
		return this.steps.map((s, i) => ({ from: i === 0 ? Number.MIN_SAFE_INTEGER : s.from, offsetMin: s.offsetMin }));
	}

	at = (ms: number): number => {
		for (let i = this.steps.length - 1; i >= 0; i--) {
			if (this.steps[i].from <= ms) return this.steps[i].offsetMin;
		}
		return this.steps[0].offsetMin;
	};
}

export interface BodyClockStep {
	from: number;
	offsetMin: number;
}

/** Offset in force at `ms` for serialised steps. */
export const offsetFromSteps = (steps: BodyClockStep[], ms: number): number => {
	for (let i = steps.length - 1; i >= 0; i--) if (steps[i].from <= ms) return steps[i].offsetMin;
	return steps[0]?.offsetMin ?? 0;
};

/** A fixed body clock, for the do-nothing baseline. */
export const fixedClock = (offsetMin: number) => (): number => offsetMin;
