<script lang="ts">
  import Help from "../components/Help.svelte";
  import { fmt, money } from "../lib/format";
  import { monthLabel } from "../lib/months";
  import { carMonths, carYears } from "./analytics";
  import type { CarEntry, FuelPeriod } from "./state";

  let {
    entries,
    periods,
    now,
  }: {
    entries: readonly CarEntry[];
    periods: readonly FuelPeriod[];
    now: string;
  } = $props();
  let metric = $state<"consumption" | "paid">("consumption");
  let requestedYear = $state("");
  let years = $derived(carYears(entries, periods, now));
  let year = $derived(
    requestedYear && years.includes(Number(requestedYear))
      ? Number(requestedYear)
      : entries.length
        ? Math.max(...entries.map((entry) => Number(entry.date.slice(0, 4))))
        : Number(now.slice(0, 4)),
  );
  let rows = $derived(carMonths(entries, periods, year));
  let unit = $derived(metric === "paid" ? "Ft" : "l/100 km");
  let points = $derived(
    rows.map((row) => ({
      month: row.month,
      value: row.month > now.slice(0, 7) ? null : row[metric],
      estimated: metric === "consumption" && row.estimated,
    })),
  );
  let hasData = $derived(
    metric === "paid"
      ? entries.some((entry) => entry.date.startsWith(String(year)))
      : points.some((point) => point.value !== null),
  );
  let canvas = $state<HTMLCanvasElement>();
  let failed = $state(false);
  $effect(() => {
    if (!canvas) return;
    const target = canvas;
    const current = { points, unit };
    let stopped = false;
    let dispose: (() => void) | undefined;
    void import("./chart")
      .then(({ drawCarMonthly }) => {
        if (stopped) return;
        dispose = drawCarMonthly(target, current.points, current.unit);
        failed = false;
      })
      .catch(() => {
        if (!stopped) failed = true;
      });
    return () => {
      stopped = true;
      dispose?.();
    };
  });
</script>

<section class="card" aria-labelledby="car-monthly">
  <h2 id="car-monthly">Havi fogyasztás és kiadások</h2>
  <p class="expense-subtitle">
    Az aktív autó adatai naptári hónapokra összesítve.
  </p>
  <div class="expense-fields">
    <div class="field">
      <div class="field-label">
        <label for="car-monthly-view">Nézet</label><Help
          forId="car-monthly-view"
          label="Nézet"
          content={{
            what: "Havi átlagfogyasztás vagy az adott hónapban kifizetett összes autós kiadás.",
            where:
              "A fogyasztáshoz számolható útszakasz szükséges. A kiadások között a tankolás és az egyszeri kiadás is szerepel, az ütemezett díj önmagában nem kifizetés.",
          }}
        />
      </div>
      <select
        id="car-monthly-view"
        bind:value={metric}
        aria-describedby="car-monthly-view-help"
      >
        <option value="consumption">Fogyasztások · l/100 km</option>
        <option value="paid">Elköltött összegek · Ft</option>
      </select>
    </div>
    <div class="field">
      <div class="field-label">
        <label for="car-monthly-year">Év</label><Help
          forId="car-monthly-year"
          label="Év"
          content={{
            what: "A grafikon naptári éve.",
            where:
              "A naplóban és a számolható utakban érintett évekből választhatsz.",
          }}
        />
      </div>
      <select
        id="car-monthly-year"
        value={String(year)}
        onchange={(event) => (requestedYear = event.currentTarget.value)}
        aria-describedby="car-monthly-year-help"
      >
        {#each years as option (option)}<option value={String(option)}
            >{option}</option
          >{/each}
      </select>
    </div>
  </div>
  {#if hasData}
    {#if failed}<p class="field-hint">
        A grafikon nem tölthető be. Az adatokat a szöveges nézetben találod.
      </p>{/if}
    <div
      class="monthly-chart"
      role="img"
      aria-label={`${year} · ${metric === "paid" ? "Elköltött összegek" : "Havi átlagfogyasztás"} (${unit})`}
    >
      <canvas bind:this={canvas} aria-hidden="true"></canvas>
    </div>
    <details class="expense-detail">
      <summary>A grafikon adatai szövegesen</summary>
      <ul class="expense-list">
        {#each rows as row, index (row.month)}
          <li>
            <div>
              <span>{monthLabel(row.month)}</span>
              {#if metric === "consumption" && row.consumption !== null}<p>
                  {fmt(row.km, 2, 0)} km · {fmt(row.liters, 2, 0)} liter
                </p>{/if}
            </div>
            <strong
              >{#if points[index].value === null}Nincs adat{:else if metric === "paid"}{money(
                  row.paid,
                )}{:else}{fmt(row.consumption, 2, 0)} l/100 km{row.estimated
                  ? " · becsült"
                  : ""}{/if}</strong
            >
          </li>
        {/each}
      </ul>
    </details>
  {:else}
    <p class="empty-state">
      {metric === "paid"
        ? "Ebben az évben nincs naplózott kiadás."
        : "Ebben az évben még nincs számolható fogyasztás. Hiányzó adat helyett nem mutatunk nullát."}
    </p>
  {/if}
  <p class="field-hint">
    {#if metric === "paid"}A ténylegesen rögzített kifizetések a fizetés
      hónapjához kerülnek. A tankolás és az egyszeri kiadás is beleszámít.{:else}A
      havi átlag az adott hónapra jutó összes literből és kilométerből készül. A
      hónapokon átnyúló utakat naparányosan osztjuk el; a körvonalas oszlop
      becslést jelöl. Ismeretlen kezdőnapnál a záró tankolás hónapját
      használjuk.{/if}
  </p>
</section>

<style>
  .monthly-chart {
    position: relative;
    height: clamp(220px, 30vw, 310px);
    width: 100%;
    margin-top: 16px;
  }
  .expense-list li {
    gap: 12px;
  }
  .expense-list strong {
    text-align: right;
  }
</style>
