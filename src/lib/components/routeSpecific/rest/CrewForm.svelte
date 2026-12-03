<script lang="ts">
	import { Users } from 'lucide-svelte';
	import type { RestForm } from '$lib/rest';
	import { cardClass, inputClass } from './format';

	interface Props {
		form: RestForm;
	}

	let { form = $bindable() }: Props = $props();

	const indexes = $derived(Array.from({ length: form.c }, (_, i) => i));

	const setSize = (c: 2 | 3 | 4) => {
		form.c = c;
		const clamp = (i: number) => (i < c ? i : 0);
		form.y = clamp(form.y);
		form.to = [clamp(form.to[0]), form.to[1] < c ? form.to[1] : 1];
		form.ld = [clamp(form.ld[0]), form.ld[1] < c ? form.ld[1] : 1];
	};
</script>

<section class={cardClass}>
	<h2 class="flex items-center gap-2 text-sm font-semibold"><Users size={14} /> Crew</h2>

	<div class="mt-3 inline-flex overflow-hidden rounded-md border text-sm" role="group" aria-label="Crew size">
		{#each [2, 3, 4] as const as c}
			<button
				type="button"
				onclick={() => setSize(c)}
				class="cursor-pointer px-3 py-1.5 {form.c === c ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'}"
				aria-pressed={form.c === c}
			>
				{c} pilots
			</button>
		{/each}
	</div>

	<div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
		{#each indexes as i (i)}
			<label class="text-muted-foreground text-xs">
				Pilot {i + 1}
				<input bind:value={form.p[i]} maxlength="12" class="{inputClass} w-full" />
			</label>
		{/each}
	</div>

	<div class="mt-3 grid grid-cols-2 gap-3">
		<label class="text-muted-foreground col-span-2 text-xs">
			You are
			<select bind:value={form.y} class="{inputClass} w-full">
				{#each indexes as i (i)}<option value={i}>{form.p[i]}</option>{/each}
			</select>
		</label>
		{#each [{ key: 'to', label: 'Takeoff crew' }, { key: 'ld', label: 'Landing crew' }] as const as g}
			<fieldset class="text-muted-foreground col-span-2 text-xs sm:col-span-1">
				<legend>{g.label}</legend>
				<div class="flex gap-2">
					{#each [0, 1] as const as slot}
						<select bind:value={form[g.key][slot]} class="{inputClass} w-full" aria-label="{g.label} seat {slot + 1}">
							{#each indexes as i (i)}<option value={i}>{form.p[i]}</option>{/each}
						</select>
					{/each}
				</div>
			</fieldset>
		{/each}
		<label class="text-muted-foreground text-xs">
			Rest facility
			<select bind:value={form.fac} class="{inputClass} w-full">
				<option value="berth">Lie-flat berth or divan</option>
				<option value="seat">Reclining seat</option>
			</select>
		</label>
		<label class="text-muted-foreground text-xs">
			Priority
			<select bind:value={form.pr} class="{inputClass} w-full">
				<option value="landing">Landing crew first</option>
				<option value="equal">Equal</option>
			</select>
		</label>
		{#if form.c === 2}
			<p class="text-muted-foreground col-span-2 text-xs">
				Two pilots: both stay on the flight deck. US operators may not use controlled rest, so the plan focuses on sleep before
				the flight.
			</p>
		{/if}
	</div>
</section>
