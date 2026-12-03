<script lang="ts">
	import { BookOpen, ChevronDown } from 'lucide-svelte';
	import { cardClass } from './format';

	let open = $state(false);

	const SOURCES = [
		['NASA cockpit napping study (Graeber, Rosekind et al.)', 'https://ntrs.nasa.gov/citations/19950006379'],
		['Eastman & Burgess, How to Travel the World Without Jet Lag (2009)', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2829880'],
		['Burgess et al., preflight advance with morning light', 'https://pubmed.ncbi.nlm.nih.gov/12932084/'],
		['Landing-pilot rest break 2 vs 3 (2021)', 'https://www.pubmed.gov/33468288/'],
		['NASA, rest breaks and sleep inertia', 'https://ntrs.nasa.gov/api/citations/20210000821/downloads/2021_AA_SafetyPreflight_JIRA.pdf'],
		['UK CAA fatigue guidance', 'https://www.caa.co.uk/Documents/Download/10717/a03f87ae-461a-4f34-ab26-ffc70855c778/132'],
		['FAA AC 120-100, basics of aviation fatigue', 'https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC%20120-100.pdf'],
		['Drake et al. 2013, caffeine 0, 3 or 6 h before bed', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3805807'],
		['14 CFR 135.269, three- and four-pilot crews', 'https://www.ecfr.gov/current/title-14/chapter-I/subchapter-G/part-135/subpart-F/section-135.269'],
		['14 CFR 91.1061, augmented flight crews', 'https://www.law.cornell.edu/cfr/text/14/91.1061'],
		['14 CFR 117.3, window of circadian low', 'https://www.law.cornell.edu/cfr/text/14/117.3'],
		['FAA AME Guide, sleep aids', 'https://www.faa.gov/ame_guide/pharm/sleepaids']
	] as const;
</script>

<section class="{cardClass} lg:col-span-3 print:hidden">
	<button type="button" onclick={() => (open = !open)} class="flex w-full cursor-pointer items-center gap-2 text-sm font-semibold" aria-expanded={open}>
		<BookOpen size={14} /> How this plan is built
		<ChevronDown size={14} class="ml-auto {open ? 'rotate-180' : ''}" />
	</button>
	<p class="text-muted-foreground mt-1 text-xs">
		Advisory only. This is not a fatigue risk management system. Rest allocation must comply with your FOM, the applicable FARs and
		the CBA.
	</p>

	{#if open}
		<div class="text-muted-foreground mt-3 grid gap-4 text-sm md:grid-cols-2">
			<div class="space-y-2">
				<h3 class="text-foreground font-medium">Before the flight</h3>
				<p>Sleep in on the morning of the flight: every extra hour is an hour less awake at landing.</p>
				<p>
					A 90–120 minute afternoon nap helps most. The early afternoon dip is the easiest time to fall asleep. The 1–4 hours before
					your usual bedtime are the hardest, so the plan avoids them. Naps end at least an hour before you leave so grogginess clears.
				</p>
				<p>
					Caffeine taken 6 hours before bed still cut sleep by over an hour in testing, and people didn't notice. The plan keeps
					caffeine outside your cutoff from any planned sleep.
				</p>

				<h3 class="text-foreground pt-2 font-medium">In flight</h3>
				<p>
					Your circadian low is about 02:00–06:00 on your body clock. Breaks are scored on how easily you can sleep at that body time
					and the rest facility (berth 0.9, reclining seat 0.65 efficiency), minus time to settle in and to wake up.
				</p>
				<p>
					The landing pilot is not forced into the last break. Landing pilots on augmented US flights reported as much or more sleep
					on break 2 as on break 3, and break 3 leaves less time to clear grogginess before landing.
				</p>
				<p>US operators may not use flight-deck controlled rest, so a two-pilot crew gets no in-flight sleep.</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-foreground font-medium">Body clock</h3>
				<p>
					Everything is timed on your body clock, not the clock on the wall. Your body doesn't shift time zones overnight, so after
					arrival the plan has you sleep when your body thinks it's night, and keep light low until then.
				</p>

				<h3 class="text-foreground pt-2 font-medium">Medication and alcohol</h3>
				<p>
					No medication advice. The FAA requires waiting 5× a sleep aid's elimination half-life before flying, and melatonin is
					commonly cited at 24 hours. Avoid alcohol. Ask your AME.
				</p>

				<h3 class="text-foreground pt-2 font-medium">Sources</h3>
				<ul class="list-disc space-y-0.5 pl-4 text-xs">
					{#each SOURCES as [label, href] (href)}
						<li><a {href} target="_blank" rel="noreferrer" class="hover:text-foreground underline">{label}</a></li>
					{/each}
				</ul>
			</div>
		</div>
	{/if}
</section>
