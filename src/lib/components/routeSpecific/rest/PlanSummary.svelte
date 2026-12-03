<script lang="ts">
	import { AlertTriangle, Info, OctagonAlert } from 'lucide-svelte';
	import { MIN, hoursToHhmm, fmtDuration, type RestPlan, type RestPlanInput } from '$lib/rest';
	import { cardClass, fmtTimeAbbr, type TimeMode } from './format';

	interface Props {
		plan: RestPlan;
		input: RestPlanInput;
		mode: TimeMode;
	}

	let { plan, input, mode }: Props = $props();
	const s = $derived(plan.summary);

	const deltaText = $derived(
		s.direction === 'none' ? 'No time change' : `${s.deltaH > 0 ? '+' : ''}${s.deltaH} h ${s.direction}bound`
	);
	const fmtA = (a: number) => (Number.isFinite(a) ? a.toFixed(1) : '–');
	const band = (a: number) =>
		a < 7 ? 'text-red-600 dark:text-red-400' : a < 10 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400';

	const SEV = {
		danger: { icon: OctagonAlert, cls: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300' },
		warn: { icon: AlertTriangle, cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
		info: { icon: Info, cls: 'bg-muted text-muted-foreground' }
	} as const;
</script>

<section class="{cardClass} lg:col-span-3" data-print-keep>
	<div class="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
		<div>
			<div class="text-muted-foreground text-xs">Departs {input.from.id}</div>
			<div class="font-mono">{fmtTimeAbbr(input.departureUtc, input.from.tz, mode)}</div>
			<div class="text-muted-foreground text-xs">Body clock {hoursToHhmm(s.takeoffBodyHour)}</div>
		</div>
		<div>
			<div class="text-muted-foreground text-xs">Arrives {input.to.id} after {fmtDuration(input.blockMin)}</div>
			<div class="font-mono">{fmtTimeAbbr(s.arrivalUtc, input.to.tz, mode)}</div>
			<div class="text-muted-foreground text-xs">Body clock {hoursToHhmm(s.landingBodyHour)}</div>
		</div>
		<div>
			<div class="text-muted-foreground text-xs">Time change</div>
			<div>{deltaText}</div>
			<div class="text-muted-foreground text-xs">{s.woclOverlapMin} min in your circadian low (02:00–05:59 body)</div>
		</div>
		<div>
			<div class="text-muted-foreground text-xs">Show at the airport</div>
			<div class="font-mono">{fmtTimeAbbr(input.departureUtc - input.reportLeadMin * MIN, input.from.tz, mode)}</div>
			<div class="text-muted-foreground text-xs">{fmtDuration(input.reportLeadMin)} before departure</div>
		</div>
		<div>
			<div class="text-muted-foreground text-xs">Your predicted alertness at landing</div>
			<div class="font-mono {band(s.landingAlertness)}">{fmtA(s.landingAlertness)}</div>
			<div class="text-muted-foreground text-xs">{fmtA(s.baselineLandingAlertness)} without a plan. Below 7 is high fatigue risk.</div>
		</div>
	</div>

	{#if plan.warnings.length > 0}
		<ul class="mt-4 space-y-1.5">
			{#each plan.warnings as w, i (i)}
				{@const v = SEV[w.severity]}
				<li class="flex items-start gap-2 rounded-md px-3 py-2 text-sm {v.cls}">
					<v.icon size={14} class="mt-0.5 shrink-0" />
					<span>{w.message}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>
