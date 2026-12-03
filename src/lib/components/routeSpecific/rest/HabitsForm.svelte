<script lang="ts">
	import { enhance } from '$app/forms';
	import { Moon, Check } from 'lucide-svelte';
	import type { Habits, Facility } from '$lib/rest';
	import { cardClass, inputClass } from './format';

	interface Props {
		habits: Habits;
		/** The saved body clock zone; '' follows the home zone. */
		bodyTzSetting: string;
		homeTz: string;
		facility: Facility;
		fromTz: string | null;
		message: string | null;
		saved: boolean;
	}

	let { habits, bodyTzSetting, homeTz, facility, fromTz, message, saved }: Props = $props();

	const zones: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
	let bodyTz = $state(bodyTzSetting);
	$effect(() => {
		bodyTz = bodyTzSetting;
	});
</script>

<section class={cardClass}>
	<h2 class="flex items-center gap-2 text-sm font-semibold"><Moon size={14} /> Your sleep</h2>
	<p class="text-muted-foreground mt-1 text-xs">Saved for next time. Times are on your body clock.</p>

	<form method="POST" action="?/saveHabits" use:enhance class="mt-3 grid grid-cols-2 gap-3">
		<label class="text-muted-foreground text-xs">
			Usual bedtime
			<input name="bedtime" type="time" value={habits.bedtime} required class="{inputClass} w-full" />
		</label>
		<label class="text-muted-foreground text-xs">
			Usual wake
			<input name="wake" type="time" value={habits.wake} required class="{inputClass} w-full" />
		</label>
		<label class="text-muted-foreground col-span-2 text-xs">
			Body clock time zone
			<input name="bodyTz" bind:value={bodyTz} list="rest-zones" placeholder={`Home (${homeTz})`} class="{inputClass} w-full" />
			<datalist id="rest-zones">
				{#each zones as z (z)}<option value={z}></option>{/each}
			</datalist>
			<span class="mt-1 flex flex-wrap gap-2">
				<button type="button" class="hover:text-foreground cursor-pointer underline" onclick={() => (bodyTz = '')}>Home</button>
				{#if fromTz}
					<button type="button" class="hover:text-foreground cursor-pointer underline" onclick={() => (bodyTz = fromTz)}>Origin ({fromTz})</button>
				{/if}
				<span>Use the zone you've been living on for the last few days.</span>
			</span>
		</label>
		<label class="text-muted-foreground text-xs">
			No caffeine within
			<span class="flex items-center gap-1">
				<input name="caffeineCutoffH" type="number" min="0" max="12" value={habits.caffeineCutoffH} class="{inputClass} w-16 text-right" />
				h of sleep
			</span>
		</label>
		<label class="text-muted-foreground text-xs">
			Default facility
			<select name="facility" value={facility} class="{inputClass} w-full">
				<option value="berth">Berth or divan</option>
				<option value="seat">Reclining seat</option>
			</select>
		</label>
		<div class="col-span-2 flex items-center gap-3">
			<button class="bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium">
				Save
			</button>
			{#if message}
				<span class="text-xs text-red-600 dark:text-red-400">{message}</span>
			{:else if saved}
				<span class="text-muted-foreground flex items-center gap-1 text-xs"><Check size={12} /> Saved</span>
			{/if}
		</div>
	</form>
</section>
