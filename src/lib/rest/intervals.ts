/** Small helpers for [start, end) intervals in UTC ms. */

export type Interval = [number, number];

/** `a` with every interval in `cut` removed. Pieces shorter than `minLen` are dropped. */
export const subtract = (a: Interval, cut: Interval[], minLen = 0): Interval[] => {
	let out: Interval[] = [a];
	for (const [cs, ce] of cut) {
		const next: Interval[] = [];
		for (const [s, e] of out) {
			if (ce <= s || cs >= e) {
				next.push([s, e]);
				continue;
			}
			if (cs > s) next.push([s, cs]);
			if (ce < e) next.push([ce, e]);
		}
		out = next;
	}
	return out.filter(([s, e]) => e - s > minLen);
};

/** Intersection of two intervals, or null. */
export const clip = (a: Interval, b: Interval): Interval | null => {
	const s = Math.max(a[0], b[0]);
	const e = Math.min(a[1], b[1]);
	return e > s ? [s, e] : null;
};

export const overlapMs = (a: Interval, b: Interval): number => {
	const c = clip(a, b);
	return c === null ? 0 : c[1] - c[0];
};
