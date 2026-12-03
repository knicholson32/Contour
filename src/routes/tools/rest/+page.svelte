<script lang="ts">
	import OneColumn from '$lib/components/scrollFrames/OneColumn.svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import { AlertTriangle, Printer, RotateCcw } from 'lucide-svelte';
	import { MIN, addDaysIso, buildRestPlan, defaultForm, formFromQuery, inZone, zonedToUtc, formToQuery, offsetFromSteps, resolveForm, type RestForm } from '$lib/rest';
	import FlightForm from '$lib/components/routeSpecific/rest/FlightForm.svelte';
	import CrewForm from '$lib/components/routeSpecific/rest/CrewForm.svelte';
	import HabitsForm from '$lib/components/routeSpecific/rest/HabitsForm.svelte';
	import PlanSummary from '$lib/components/routeSpecific/rest/PlanSummary.svelte';
	import CrewGantt from '$lib/components/routeSpecific/rest/CrewGantt.svelte';
	import PlanTimeline from '$lib/components/routeSpecific/rest/PlanTimeline.svelte';
	import AlertnessChart from '$lib/components/routeSpecific/rest/AlertnessChart.svelte';
	import ScienceNotes from '$lib/components/routeSpecific/rest/ScienceNotes.svelte';
	import type { TimeMode } from '$lib/components/routeSpecific/rest/format';

	interface Props {
		data: import('./$types').PageData;
		form: import('./$types').ActionData;
	}

	let { data, form: action }: Props = $props();

	// The form is the source of truth once the page is up. Reloads of `data`
	// (after saving habits or adding an airport) must not reset what is typed.
	let form = $state<RestForm>(untrack(() => structuredClone(data.form)));
	let mode = $state<TimeMode>(untrack(() => (data.prefersUtc ? 'z' : 'local')));

	/** The last flight entered, as the same query string the URL carries. */
	const STORAGE_KEY = 'contour.rest.lastFlight';

	// A shared or bookmarked link wins. With a bare URL, pick up the last flight.
	onMount(() => {
		if (page.url.search !== '') return;
		try {
			const cached = localStorage.getItem(STORAGE_KEY);
			if (cached) form = formFromQuery(new URLSearchParams(cached), data.defaultFacility);
		} catch {
			// Storage can be unavailable (private browsing, quota); start blank.
		}
	});

	// Scenario lives in the URL, so it can be bookmarked or shared like Seam
	// bids, and in browser storage so it is still there next visit.
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const qs = formToQuery(form).toString();
		clearTimeout(timer);
		timer = setTimeout(() => {
			if (`?${qs}` !== page.url.search) replaceState(`${page.url.pathname}?${qs}`, page.state);
			try {
				localStorage.setItem(STORAGE_KEY, qs);
			} catch {
				// Not fatal: the URL still holds the scenario.
			}
		}, 300);
	});

	/*
	 * Printing. The page lives inside fixed-height scroll containers, which
	 * the print CSS below lifts. Dark mode is switched off while printing, and
	 * the chart (drawn at screen width) is redrawn at page width first.
	 */
	const PRINT_WIDTH = '6.75in';
	let printing = $state(false);
	let wasDark = false;

	onMount(() => {
		const before = () => {
			wasDark = document.documentElement.classList.contains('dark');
			document.documentElement.classList.remove('dark');
			printing = true;
		};
		const after = () => {
			if (wasDark) document.documentElement.classList.add('dark');
			printing = false;
		};
		window.addEventListener('beforeprint', before);
		window.addEventListener('afterprint', after);
		return () => {
			window.removeEventListener('beforeprint', before);
			window.removeEventListener('afterprint', after);
		};
	});

	/** Give the chart time to redraw at page width before the print dialog opens. */
	const print = async () => {
		printing = true;
		await new Promise((r) => setTimeout(r, 400));
		window.print();
	};

	/** Back to a blank form, and forget the cached flight. */
	const clear = () => {
		form = defaultForm(data.defaultFacility);
		try {
			localStorage.removeItem(STORAGE_KEY);
		} catch {
			// Ignore; the save effect overwrites it with the blank form anyway.
		}
	};

	const airportMap = $derived(new Map(data.airports.map((a) => [a.id, a])));
	const resolved = $derived(resolveForm(form, airportMap, data.habits));
	const result = $derived.by(() => {
		if (resolved.input === null) return null;
		try {
			return { plan: buildRestPlan(resolved.input), input: resolved.input, error: null };
		} catch (e) {
			console.error(e);
			return { plan: null, input: resolved.input, error: e instanceof Error ? e.message : String(e) };
		}
	});
	/**
	 * The tool is about fatigue during the flight. Show through the end of the
	 * day after arrival (local at the destination); later days are out of scope.
	 */
	const focus = $derived.by(() => {
		if (!result?.plan) return null;
		const { plan, input } = result;
		const L = input.departureUtc + input.blockMin * MIN;
		const until = zonedToUtc(addDaysIso(inZone(L, input.to.tz).date, 2), '00:00', input.to.tz);
		return {
			events: plan.events.filter((e) => e.startUtc < until),
			samples: plan.alertness.filter((a) => a.t <= until)
		};
	});

	const bodyOffsetAt = $derived.by(() => {
		const steps = result?.plan?.bodyClock ?? [];
		return (ms: number) => offsetFromSteps(steps, ms);
	});

</script>

<OneColumn>
	<div id="rest-print-root" class="mx-auto w-full max-w-[120rem] space-y-4 px-4 py-6 xl:px-6">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div>
				<h1 class="text-xl font-semibold">Red-Eye Rest</h1>
				<p class="text-muted-foreground text-sm">
					Plan sleep, naps, caffeine, light and crew rest breaks for an overnight flight.
				</p>
			</div>
			<div class="flex items-center gap-2 print:hidden">
				<div class="inline-flex overflow-hidden rounded-md border text-xs" role="group" aria-label="Time display">
					<button type="button" class="cursor-pointer px-2.5 py-1 {mode === 'local' ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'}" onclick={() => (mode = 'local')}>Local</button>
					<button type="button" class="cursor-pointer px-2.5 py-1 {mode === 'z' ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'}" onclick={() => (mode = 'z')}>Zulu</button>
				</div>
				<button type="button" onclick={clear} class="hover:bg-accent flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-xs">
					<RotateCcw size={12} /> Clear
				</button>
				{#if result?.plan}
					<button type="button" onclick={print} class="hover:bg-accent flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-xs">
						<Printer size={12} /> Print
					</button>
				{/if}
			</div>
		</div>

		<div class="grid gap-4 lg:grid-cols-3 lg:items-start print:hidden">
			<FlightForm bind:form airports={data.airports} />
			<CrewForm bind:form />
			<HabitsForm
				habits={data.habits}
				bodyTzSetting={data.bodyTzSetting}
				homeTz={data.homeTz}
				facility={form.fac}
				fromTz={airportMap.get(form.f)?.tz ?? null}
				message={action && 'message' in action ? (action.message ?? null) : null}
				saved={action !== null && action !== undefined && 'saved' in action}
			/>
		</div>

		{#if resolved.errors.length > 0}
			<div class="space-y-1 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
				{#each resolved.errors as e (e)}<div class="flex items-center gap-2"><AlertTriangle size={14} /> {e}</div>{/each}
			</div>
		{/if}

		{#if result?.error}
			<div class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
				Could not build a plan: {result.error}
			</div>
		{/if}

		{#if result?.plan && focus}
			{@const plan = result.plan}
			{@const input = result.input}
			<div class="grid gap-4 lg:grid-cols-3 lg:items-start">
				<PlanSummary {plan} {input} {mode} />
				{#if plan.crew !== null && plan.crew.breaks.length > 0}
					<CrewGantt crew={plan.crew} {input} {mode} bodyOffsetMin={bodyOffsetAt(input.departureUtc)} />
				{/if}
				<AlertnessChart samples={focus.samples} {input} {mode} {bodyOffsetAt} printWidth={printing ? PRINT_WIDTH : null} />
				<div class="lg:col-span-3">
					<PlanTimeline events={focus.events} {input} {mode} {bodyOffsetAt} />
				</div>
				<ScienceNotes />
			</div>
		{:else if resolved.incomplete}
			<section class="bg-card text-card-foreground rounded-lg border p-6 text-sm shadow-xs">
				<p>
					Enter where and when you're flying, your show time, and who's on the crew. You'll get a plan for the night before, the
					pre-flight nap and caffeine, in-flight rest breaks for the whole crew, and sleep through the day after you land.
				</p>
			</section>
			<ScienceNotes />
		{/if}
	</div>
</OneColumn>

<style>
	/*
	 * Print. On screen every ancestor of this page is a fixed-height scroll box,
	 * so a printout would stop at one screen. Each rule is keyed to this page's
	 * root, so other pages print as before even after this CSS has loaded.
	 *
	 * The app shell wraps everything in a position: fixed div (app.html), and
	 * browsers print a fixed element on the first page only, so it is made
	 * static. app.css sets a zero page margin for every page; the named page
	 * below gives this one real margins without touching the others.
	 */
	@page rest {
		margin: 0.5in;
	}
	@media print {
		:global(html:has(#rest-print-root)),
		:global(body:has(#rest-print-root)) {
			height: auto !important;
			overflow: visible !important;
			background: white !important;
		}
		:global(div:has(#rest-print-root)) {
			position: static !important;
			inset: auto !important;
			height: auto !important;
			max-height: none !important;
			overflow: visible !important;
			transform: none !important;
		}
		:global(div:has(> #rest-print-root) > img) {
			display: none !important;
		}
		#rest-print-root {
			page: rest;
			max-width: none !important;
			padding: 0 !important;
			-webkit-print-color-adjust: exact;
			print-color-adjust: exact;
		}
		#rest-print-root :global(section) {
			box-shadow: none !important;
		}
		#rest-print-root :global([data-print-keep]) {
			break-inside: avoid;
		}
		/* Nothing may push the page wider than the paper. */
		#rest-print-root :global(.grid > *) {
			min-width: 0;
		}
		#rest-print-root :global(svg) {
			max-width: 100%;
		}
	}
</style>
