import type { PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import prisma from '$lib/server/prisma';
import * as settings from '$lib/server/settings';
import { formFromQuery, hhmmToHours, isValidTz, type Facility, type Habits, type PlanAirport } from '$lib/rest';

const isFacility = (v: string): v is Facility => v === 'berth' || v === 'seat';

export const load: PageServerLoad = async ({ url }) => {
	const s = await settings.getMany(
		'rest.habits.bedtime',
		'rest.habits.wake',
		'rest.habits.bodyTz',
		'rest.habits.caffeineCutoffH',
		'rest.defaults.facility',
		'general.timezone',
		'general.prefers_utc'
	);

	const homeTz = s['general.timezone'];
	const habits: Habits = {
		bedtime: s['rest.habits.bedtime'],
		wake: s['rest.habits.wake'],
		// Empty means "follow the home time zone".
		bodyTz: s['rest.habits.bodyTz'] === '' ? homeTz : s['rest.habits.bodyTz'],
		caffeineCutoffH: s['rest.habits.caffeineCutoffH']
	};
	const facility = isFacility(s['rest.defaults.facility']) ? s['rest.defaults.facility'] : 'berth';

	// Airports are added on demand, so the table is small enough to ship whole.
	// Coordinates feed the daylight check at the destination.
	const rows = await prisma.airport.findMany({
		select: { id: true, name: true, timezone: true, latitude: true, longitude: true },
		orderBy: { id: 'asc' }
	});
	const airports: (PlanAirport & { name: string })[] = rows.map((a) => ({
		id: a.id,
		name: a.name,
		tz: a.timezone,
		lat: a.latitude,
		lon: a.longitude
	}));

	return {
		habits,
		bodyTzSetting: s['rest.habits.bodyTz'],
		homeTz,
		prefersUtc: s['general.prefers_utc'],
		airports,
		defaultFacility: facility,
		form: formFromQuery(url.searchParams, facility)
	};
};

export const actions = {
	saveHabits: async ({ request }) => {
		const data = await request.formData();
		const bedtime = String(data.get('bedtime') ?? '').trim();
		const wake = String(data.get('wake') ?? '').trim();
		const bodyTz = String(data.get('bodyTz') ?? '').trim();
		const cutoff = Number(data.get('caffeineCutoffH'));
		const facility = String(data.get('facility') ?? '');

		if (Number.isNaN(hhmmToHours(bedtime)) || Number.isNaN(hhmmToHours(wake))) {
			return fail(400, { message: 'Bedtime and wake must be HH:mm' });
		}
		if (bedtime === wake) return fail(400, { message: 'Bedtime and wake cannot be the same' });
		if (bodyTz !== '' && !isValidTz(bodyTz)) return fail(400, { message: `Unknown time zone "${bodyTz}"` });
		if (!Number.isInteger(cutoff) || cutoff < 0 || cutoff > 12) {
			return fail(400, { message: 'Caffeine cutoff is a whole number of hours, 0 to 12' });
		}

		await settings.set('rest.habits.bedtime', bedtime);
		await settings.set('rest.habits.wake', wake);
		await settings.set('rest.habits.bodyTz', bodyTz);
		await settings.set('rest.habits.caffeineCutoffH', cutoff);
		if (isFacility(facility)) await settings.set('rest.defaults.facility', facility);
		return { saved: true };
	}
};
