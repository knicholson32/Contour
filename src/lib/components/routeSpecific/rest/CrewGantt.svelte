<script lang="ts">
	import { BedDouble } from 'lucide-svelte';
	import { HOUR, MIN, fmtDuration, type CrewPlan, type RestPlanInput } from '$lib/rest';
	import { cardClass, fmtBody, fmtTime, type TimeMode } from './format';

	interface Props {
		crew: CrewPlan;
		input: RestPlanInput;
		mode: TimeMode;
		bodyOffsetMin: number;
	}

	let { crew, input, mode, bodyOffsetMin }: Props = $props();

	const T = $derived(input.departureUtc);
	const L = $derived(T + input.blockMin * MIN);
	const pct = (t: number) => ((t - T) / (L - T)) * 100;
	const labelOf = (id: string) => input.crew.pilots.find((p) => p.id === id)?.label ?? id;

	type State = 'deck' | 'rest' | 'cabin';
	interface Seg {
		state: State;
		start: number;
		end: number;
	}

	/**
	 * Where each pilot is through the flight. Resting pilots are in their
	 * breaks; of the rest, two are on deck: the takeoff crew before the first
	 * break, the landing crew after the last, otherwise whoever is not resting.
	 */
	const rows = $derived.by(() => {
		const ids = input.crew.pilots.map((p) => p.id);
		const firstStart = Math.min(...crew.breaks.map((b) => b.startUtc), L);
		const stateAt = (id: string, t: number): State => {
			if (crew.breaks.some((b) => b.pilot === id && b.startUtc <= t && t < b.endUtc)) return 'rest';
			const awake = ids.filter((p) => !crew.breaks.some((b) => b.pilot === p && b.startUtc <= t && t < b.endUtc));
			if (awake.length <= 2) return 'deck';
			const seated = t < firstStart ? input.crew.takeoff : input.crew.landing;
			return seated.includes(id) ? 'deck' : 'cabin';
		};
		return ids.map((id) => {
			const segs: Seg[] = [];
			for (let t = T; t < L; t += 5 * MIN) {
				const st = stateAt(id, t);
				const last = segs[segs.length - 1];
				if (last !== undefined && last.state === st) last.end = Math.min(t + 5 * MIN, L);
				else segs.push({ state: st, start: t, end: Math.min(t + 5 * MIN, L) });
			}
			return { id, segs };
		});
	});

	const ticks = $derived.by(() => {
		const out: number[] = [];
		for (let t = Math.ceil(T / HOUR) * HOUR; t < L; t += HOUR) out.push(t);
		return out;
	});

	const SEG_CLASS: Record<State, string> = {
		deck: 'bg-primary/80',
		rest: 'bg-emerald-500/70',
		cabin: 'bg-muted'
	};

	const sorted = $derived([...crew.breaks].sort((a, b) => a.startUtc - b.startUtc || a.pilot.localeCompare(b.pilot)));
	const sleepPct = (startUtc: number, endUtc: number) => {
		const s = startUtc + (input.crew.settleMin + 15) * MIN;
		const e = endUtc - input.crew.wakeBufferMin * MIN;
		return e > s ? { left: pct(s), width: pct(e) - pct(s) } : null;
	};
</script>

<section class="{cardClass} lg:col-span-3" data-print-keep>
	<h2 class="flex items-center gap-2 text-sm font-semibold"><BedDouble size={14} /> Crew rest allocation</h2>
	<p class="text-muted-foreground mt-1 text-xs">
		{crew.pattern}. Chosen to keep the landing crew most alert, then to maximise usable sleep. The darker green is the part counted
		as sleep, after settling in and before waking up.
	</p>

	<div class="mt-4 space-y-2 overflow-x-auto">
		<div class="min-w-[36rem]">
			{#each rows as r (r.id)}
				<div class="flex items-center gap-3 py-1">
					<div class="w-16 shrink-0 text-right text-xs {r.id === input.crew.you ? 'font-semibold' : 'text-muted-foreground'}">
						{labelOf(r.id)}{r.id === input.crew.you ? ' (you)' : ''}
					</div>
					<div class="relative h-6 grow overflow-hidden rounded {r.id === input.crew.you ? 'ring-2 ring-amber-400' : ''}">
						{#each r.segs as s, i (i)}
							<div class="absolute inset-y-0 {SEG_CLASS[s.state]}" style="left:{pct(s.start)}%;width:{pct(s.end) - pct(s.start)}%"></div>
						{/each}
						{#each crew.breaks.filter((b) => b.pilot === r.id) as b, i (i)}
							{@const sp = sleepPct(b.startUtc, b.endUtc)}
							{#if sp}
								<div class="absolute inset-y-1 rounded-sm bg-emerald-700/80" style="left:{sp.left}%;width:{sp.width}%"></div>
							{/if}
						{/each}
					</div>
				</div>
			{/each}

			<!-- Hour ticks: origin and destination local, or Zulu. -->
			{#each mode === 'z' ? [{ tz: 'UTC', label: 'Z' }] : [{ tz: input.from.tz, label: input.from.id }, { tz: input.to.tz, label: input.to.id }] as row (row.label)}
				<div class="flex items-center gap-3">
					<div class="text-muted-foreground w-16 shrink-0 text-right text-[10px]">{row.label}</div>
					<div class="relative h-4 grow">
						{#each ticks as t (t)}
							<span class="text-muted-foreground absolute -translate-x-1/2 font-mono text-[10px]" style="left:{pct(t)}%">
								{fmtTime(t, row.tz, mode).slice(0, 2)}
							</span>
						{/each}
					</div>
				</div>
			{/each}

			<div class="text-muted-foreground mt-2 flex flex-wrap gap-4 pl-[4.75rem] text-xs">
				<span class="flex items-center gap-1"><span class="bg-primary/80 inline-block h-3 w-3 rounded-sm"></span> On the flight deck</span>
				<span class="flex items-center gap-1"><span class="inline-block h-3 w-3 rounded-sm bg-emerald-500/70"></span> Resting</span>
				<span class="flex items-center gap-1"><span class="bg-muted inline-block h-3 w-3 rounded-sm border"></span> In the cabin</span>
			</div>
		</div>
	</div>

	<div class="mt-4 overflow-x-auto">
		<table class="w-full text-sm">
			<thead class="text-muted-foreground text-xs">
				<tr class="border-b text-left">
					<th class="py-1.5 pr-3 font-medium">Break</th>
					<th class="py-1.5 pr-3 font-medium">Pilot</th>
					{#if mode === 'z'}
						<th class="py-1.5 pr-3 font-medium">Zulu</th>
					{:else}
						<th class="py-1.5 pr-3 font-medium">{input.from.id} local</th>
						<th class="py-1.5 pr-3 font-medium">{input.to.id} local</th>
					{/if}
					<th class="py-1.5 pr-3 font-medium">Body clock</th>
					<th class="py-1.5 pr-3 font-medium">Length</th>
					<th class="py-1.5 pr-3 font-medium">Likely sleep</th>
					<th class="py-1.5 font-medium">Alertness at landing</th>
				</tr>
			</thead>
			<tbody>
				{#each sorted as b, i (i)}
					<tr class="border-b last:border-0 {b.pilot === input.crew.you ? 'font-medium' : ''}">
						<td class="py-1.5 pr-3">{b.ordinal}</td>
						<td class="py-1.5 pr-3">{labelOf(b.pilot)}{b.pilot === input.crew.you ? ' (you)' : ''}</td>
						{#if mode === 'z'}
							<td class="py-1.5 pr-3 font-mono">{fmtTime(b.startUtc, 'UTC', 'z')}–{fmtTime(b.endUtc, 'UTC', 'z')}</td>
						{:else}
							<td class="py-1.5 pr-3 font-mono">{fmtTime(b.startUtc, input.from.tz, 'local')}–{fmtTime(b.endUtc, input.from.tz, 'local')}</td>
							<td class="py-1.5 pr-3 font-mono">{fmtTime(b.startUtc, input.to.tz, 'local')}–{fmtTime(b.endUtc, input.to.tz, 'local')}</td>
						{/if}
						<td class="text-muted-foreground py-1.5 pr-3 font-mono">{fmtBody(b.startUtc, bodyOffsetMin)}–{fmtBody(b.endUtc, bodyOffsetMin)}</td>
						<td class="py-1.5 pr-3 font-mono">{fmtDuration((b.endUtc - b.startUtc) / MIN)}</td>
						<td class="py-1.5 pr-3 font-mono">{fmtDuration(b.effSleepMin)}</td>
						<td class="py-1.5 font-mono">
							{#if crew.landingAlertness[b.pilot] !== undefined}{crew.landingAlertness[b.pilot].toFixed(1)}{:else}<span class="text-muted-foreground">–</span>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>
