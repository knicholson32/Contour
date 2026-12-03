<script lang="ts">
	import { browser } from '$app/environment';
	import { Activity } from 'lucide-svelte';
	import { VisXYContainer, VisLine, VisArea, VisAxis, VisCrosshair, VisTooltip } from '@unovis/svelte';
	import { MIN, type AlertnessSample, type RestPlanInput } from '$lib/rest';
	import { cardClass, fmtBody, fmtDayHeading, fmtTime, type TimeMode } from './format';

	interface Props {
		samples: AlertnessSample[];
		input: RestPlanInput;
		mode: TimeMode;
		bodyOffsetAt: (ms: number) => number;
		/** Fixed width while printing, so the chart is drawn to fit the page. */
		printWidth?: string | null;
	}

	let { samples, input, mode, bodyOffsetAt, printWidth = null }: Props = $props();

	const TOP = 18;
	const T = $derived(input.departureUtc);
	const L = $derived(T + input.blockMin * MIN);
	const tzAt = (t: number) => (t < T ? input.from.tz : input.to.tz);

	const x = (d: AlertnessSample) => d.t;
	const yPlan = (d: AlertnessSample) => Math.max(0, d.plan);
	const yBase = (d: AlertnessSample) => Math.max(0, d.baseline);
	const ySleep = (d: AlertnessSample) => (d.asleep ? TOP : 0);
	const yFlight = (d: AlertnessSample) => (d.t >= T && d.t <= L ? TOP : 0);
	const yRisk = () => 7;
	const yAlert = () => 10;

	const tickFormat = (t: number) => `${fmtTime(t, tzAt(t), mode)}`;
	const template = (d: AlertnessSample) =>
		`<div class="text-xs"><b>${fmtDayHeading(d.t, tzAt(d.t), mode)} ${fmtTime(d.t, tzAt(d.t), mode)}</b> · body ${fmtBody(d.t, bodyOffsetAt(d.t))}<br/>` +
		`Plan ${d.plan.toFixed(1)}${d.asleep ? ' (asleep)' : ''}<br/>Without plan ${d.baseline.toFixed(1)}</div>`;

	const PLAN = '#6366f1';
	const BASE = '#a1a1aa';

	let tooltipContainer: HTMLElement | undefined = $state(undefined);
	if (browser) tooltipContainer = document.body;
</script>

<section class="{cardClass} lg:col-span-3" data-print-keep>
	<h2 class="flex items-center gap-2 text-sm font-semibold"><Activity size={14} /> Predicted alertness</h2>
	<p class="text-muted-foreground mt-1 text-xs">
		Three-Process Model of Alertness (Åkerstedt et al., 2004). Above 10 is alert, below 7 is high fatigue risk. Caffeine is not
		modelled. A guide to compare plans, not a fitness-for-duty measure.
	</p>
	<div class="mt-3" style:width={printWidth}>
		<VisXYContainer data={samples} height={220} yDomain={[0, TOP]} padding={{ left: 5, right: 5, top: 5, bottom: 5 }}>
			<VisArea {x} y={yFlight} color="#0ea5e9" opacity={0.08} curveType="step" excludeFromDomainCalculation={true} />
			<VisArea {x} y={ySleep} color={PLAN} opacity={0.12} curveType="step" excludeFromDomainCalculation={true} />
			<VisLine {x} y={yRisk} color="#ef4444" lineDashArray={[3]} lineWidth={1} />
			<VisLine {x} y={yAlert} color="#f59e0b" lineDashArray={[3]} lineWidth={1} />
			<VisLine {x} y={yBase} color={BASE} lineDashArray={[6]} />
			<VisLine {x} y={yPlan} color={PLAN} lineWidth={2} />
			<VisAxis type="x" {tickFormat} numTicks={8} gridLine={false} />
			<VisAxis type="y" numTicks={4} gridLine={false} />
			<VisCrosshair {x} y={[yPlan, yBase]} {template} color={(_d: AlertnessSample, i: number) => [PLAN, BASE][i] ?? PLAN} />
			<VisTooltip container={tooltipContainer} />
		</VisXYContainer>
	</div>
	<div class="text-muted-foreground mt-2 flex flex-wrap gap-4 text-xs">
		<span class="flex items-center gap-1"><span class="inline-block h-0.5 w-4" style="background:{PLAN}"></span> With this plan</span>
		<span class="flex items-center gap-1"><span class="inline-block h-0.5 w-4 border-t border-dashed" style="border-color:{BASE}"></span> Without a plan</span>
		<span class="flex items-center gap-1"><span class="inline-block h-3 w-3 rounded-sm" style="background:{PLAN}22"></span> Asleep</span>
		<span class="flex items-center gap-1"><span class="inline-block h-3 w-3 rounded-sm" style="background:#0ea5e922"></span> Flight</span>
	</div>
</section>
