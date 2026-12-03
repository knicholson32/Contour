<script lang="ts">
	import {
		BedDouble,
		Car,
		ClipboardCheck,
		Coffee,
		Ban,
		Glasses,
		Info,
		Moon,
		Plane,
		PlaneLanding,
		Sun,
		Utensils,
		LogOut
	} from 'lucide-svelte';
	import type { EventKind, PlanEvent, RestPlanInput } from '$lib/rest';
	import { cardClass, dateKey, fmtBody, fmtDayHeading, fmtTime, tzFor, type TimeMode } from './format';

	interface Props {
		events: PlanEvent[];
		input: RestPlanInput;
		mode: TimeMode;
		bodyOffsetAt: (ms: number) => number;
	}

	let { events, input, mode, bodyOffsetAt }: Props = $props();

	const ICON: Record<EventKind, typeof Moon> = {
		sleep: Moon,
		nap: BedDouble,
		caffeine: Coffee,
		'caffeine-cutoff': Ban,
		'light-seek': Sun,
		'light-avoid': Glasses,
		report: ClipboardCheck,
		leave: Car,
		takeoff: Plane,
		'rest-break': BedDouble,
		landing: PlaneLanding,
		release: LogOut,
		meal: Utensils,
		note: Info
	};

	const TONE: Partial<Record<EventKind, string>> = {
		sleep: 'text-indigo-600 dark:text-indigo-400',
		nap: 'text-indigo-600 dark:text-indigo-400',
		'rest-break': 'text-emerald-600 dark:text-emerald-400',
		'light-seek': 'text-amber-500',
		'light-avoid': 'text-zinc-500',
		caffeine: 'text-orange-700 dark:text-orange-400',
		'caffeine-cutoff': 'text-orange-700 dark:text-orange-400',
		takeoff: 'text-primary',
		landing: 'text-primary'
	};

	const DAYLIGHT = { day: 'Daylight', night: 'Dark outside', mixed: 'Partly daylight' } as const;

	const days = $derived.by(() => {
		const out: { key: string; heading: string; items: { e: PlanEvent; tz: string }[] }[] = [];
		for (const e of events) {
			const tz = tzFor(e, input.from.tz, input.to.tz);
			const key = dateKey(e.startUtc, tz, mode);
			let day = out[out.length - 1];
			if (day === undefined || day.key !== key) {
				day = { key, heading: fmtDayHeading(e.startUtc, tz, mode), items: [] };
				out.push(day);
			}
			day.items.push({ e, tz });
		}
		return out;
	});

	const place = (e: PlanEvent) => (e.where === 'origin' ? input.from.id : e.where === 'air' ? 'In flight' : input.to.id);
</script>

<section class={cardClass}>
	<h2 class="text-sm font-semibold">Your plan</h2>
	<p class="text-muted-foreground mt-1 text-xs">
		Times are {mode === 'z' ? 'Zulu' : 'local to where you are'}. Body-clock time is shown alongside.
	</p>

	<div class="mt-3 space-y-4">
		{#each days as d (d.key)}
			<div data-print-keep>
				<h3 class="text-muted-foreground border-b pb-1 text-xs font-semibold tracking-wide uppercase">{d.heading}</h3>
				<ol class="mt-2 space-y-2">
					{#each d.items as { e, tz }, i (i)}
						{@const Icon = ICON[e.kind]}
						<li class="flex gap-3 text-sm">
							<div class="w-24 shrink-0 font-mono text-xs leading-5">
								{fmtTime(e.startUtc, tz, mode)}{#if e.endUtc !== undefined}–{fmtTime(e.endUtc, tz, mode)}{/if}
								<div class="text-muted-foreground">body {fmtBody(e.startUtc, bodyOffsetAt(e.startUtc))}</div>
							</div>
							<Icon size={16} class="mt-0.5 shrink-0 {TONE[e.kind] ?? 'text-muted-foreground'}" />
							<div class="min-w-0">
								<div class="font-medium">
									{e.title}
									<span class="text-muted-foreground text-xs font-normal">· {place(e)}</span>
									{#if e.daylight}
										<span class="bg-muted text-muted-foreground ml-1 rounded px-1.5 text-[10px] font-normal">{DAYLIGHT[e.daylight]}</span>
									{/if}
								</div>
								{#if e.detail}<div class="text-muted-foreground text-xs">{e.detail}</div>{/if}
							</div>
						</li>
					{/each}
				</ol>
			</div>
		{/each}
	</div>
</section>
