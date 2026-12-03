<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Plane, ChevronDown } from 'lucide-svelte';
	import type { RestForm, PlanAirport, Advanced } from '$lib/rest';
	import { cardClass, inputClass } from './format';

	interface Props {
		form: RestForm;
		airports: (PlanAirport & { name: string })[];
	}

	let { form = $bindable(), airports }: Props = $props();

	let adding = $state<Record<string, string>>({});
	const known = (id: string) => airports.find((a) => a.id === id);

	/** Unknown airports are looked up and added, as the logbook's airport picker does. */
	const lookup = async (key: 'f' | 't') => {
		const id = form[key].trim().toUpperCase();
		form[key] = id;
		if (id === '' || known(id) !== undefined) {
			adding[key] = '';
			return;
		}
		if (id.length < 3 || id.length > 4) {
			adding[key] = 'Airport codes are 3 or 4 characters';
			return;
		}
		adding[key] = 'Looking up…';
		try {
			const r = await fetch(`/api/airports/${id}`, { method: 'POST' });
			const body = await r.json();
			if (body.ok === true) {
				adding[key] = '';
				await invalidateAll();
			} else {
				adding[key] = body.message ?? 'Airport not found';
			}
		} catch {
			adding[key] = 'Airport lookup failed';
		}
	};

	const ADV: { key: keyof Advanced; label: string; unit: string }[] = [
		{ key: 'rl', label: 'Show before departure, if no show time', unit: 'min' },
		{ key: 'lv', label: 'Travel to the airport', unit: 'min' },
		{ key: 'rel', label: 'Release after landing', unit: 'min' },
		{ key: 'tr', label: 'Travel to rest after release', unit: 'min' },
		{ key: 'cb', label: 'No rest until after takeoff', unit: 'min' },
		{ key: 'sl', label: 'Landing crew back in seat before landing', unit: 'min' },
		{ key: 'st', label: 'Settle-in at start of a break', unit: 'min' },
		{ key: 'wb', label: 'Wake-up at end of a break', unit: 'min' }
	];
	let advOpen = $state(false);
</script>

<section class={cardClass}>
	<h2 class="flex items-center gap-2 text-sm font-semibold"><Plane size={14} /> Flight</h2>

	<datalist id="rest-airports">
		{#each airports as a (a.id)}
			<option value={a.id}>{a.name} ({a.tz})</option>
		{/each}
	</datalist>

	<div class="mt-3 grid grid-cols-2 gap-3">
		{#each [{ key: 'f', label: 'From' }, { key: 't', label: 'To' }] as const as field}
			<label class="text-muted-foreground text-xs">
				{field.label}
				<input
					bind:value={form[field.key]}
					onchange={() => lookup(field.key)}
					list="rest-airports"
					maxlength="4"
					placeholder="ICAO"
					class="{inputClass} w-full font-mono uppercase"
				/>
				{#if adding[field.key]}
					<span class="mt-1 block text-amber-600 dark:text-amber-400">{adding[field.key]}</span>
				{:else if known(form[field.key])}
					<span class="mt-1 block truncate" title={known(form[field.key])?.name}>{known(form[field.key])?.tz}</span>
				{/if}
			</label>
		{/each}

		<label class="text-muted-foreground col-span-2 text-xs sm:col-span-1">
			Departure ({form.z ? 'Zulu' : 'local at origin'})
			<input type="datetime-local" bind:value={form.d} class="{inputClass} w-full" />
		</label>
		<label class="text-muted-foreground col-span-2 text-xs sm:col-span-1">
			Flight time (h:mm)
			<input bind:value={form.b} placeholder="6:45" inputmode="numeric" class="{inputClass} w-full font-mono" />
		</label>

		<label class="text-muted-foreground col-span-2 flex items-center gap-2 self-start pt-5 text-xs sm:col-span-1">
			<input type="checkbox" bind:checked={form.z} class="rounded border-input" />
			Enter times in Zulu
		</label>

		<label class="text-muted-foreground col-span-2 text-xs sm:col-span-1">
			Show time ({form.z ? 'Zulu' : 'local at origin'})
			<input type="time" bind:value={form.sh} class="{inputClass} w-full" />
			<span class="mt-1 block">
				{form.sh ? 'When the company requires you at the airport.' : `Blank: ${form.adv.rl ?? 60} min before departure.`}
			</span>
		</label>
	</div>

	<button
		type="button"
		onclick={() => (advOpen = !advOpen)}
		class="text-muted-foreground hover:text-foreground mt-3 flex cursor-pointer items-center gap-1 text-xs"
		aria-expanded={advOpen}
	>
		<ChevronDown size={14} class={advOpen ? 'rotate-180' : ''} /> Buffers and timing
	</button>
	{#if advOpen}
		<div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
			{#each ADV as a (a.key)}
				<label class="text-muted-foreground flex items-center justify-between gap-2 text-xs">
					<span>{a.label}</span>
					<span class="flex items-center gap-1">
						<input type="number" min="0" bind:value={form.adv[a.key]} class="{inputClass} mt-0 w-16 text-right" />
						{a.unit}
					</span>
				</label>
			{/each}
		</div>
	{/if}
</section>
