<script lang="ts">
  import ExpenseMetrics from "../components/ExpenseMetrics.svelte";
  import { fmt } from "../lib/format";
  import type { carTotals } from "./state";
  let { totals }: { totals: ReturnType<typeof carTotals> } = $props();
  let latest = $derived(totals.latestPeriod);
</script>

<section class="card" aria-labelledby="car-consumption-summary">
  <h2 id="car-consumption-summary">Az autód fogyasztása</h2>
  <h3>Legutóbbi számolható szakasz</h3>
  {#if latest}
    <p class="expense-subtitle">
      {latest.startDate} – {latest.endDate} · két ismert óraállás között
    </p>
    <ExpenseMetrics
      items={[
        {
          label: latest.estimated ? "Becsült fogyasztás" : "Fogyasztás",
          value: `${fmt((latest.liters / latest.km) * 100, 2, 0)} l/100 km`,
        },
        { label: "Megtett út", value: `${fmt(latest.km, 2, 0)} km` },
        {
          label: latest.estimated
            ? "Számításba vett üzemanyag"
            : "Elfogyasztott üzemanyag",
          value: `${fmt(latest.liters, 2, 0)} liter`,
        },
      ]}
    />
    <p class="field-hint">
      {latest.fills} tankolás mennyisége, a kezdő tankolás nélkül.
      {#if latest.estimated}A két végpont nem igazolt tele tank, ezért a
        felhasznált üzemanyag és a fogyasztás becslés.{/if}
    </p>
  {:else}
    <p class="empty-state">
      Ehhez két tankolás óraállása és a köztes tankolások mennyisége szükséges.
      A legutóbbi teljes adatokkal számolható szakaszt mutatjuk.
    </p>
  {/if}

  <h3>Összes ismert fogyasztás átlaga</h3>
  {#if totals.consumption !== null}
    <ExpenseMetrics
      items={[
        {
          label: totals.consumptionEstimated
            ? "Átlag · becslést is tartalmaz"
            : "Átlagfogyasztás",
          value: `${fmt(totals.consumption, 2, 0)} l/100 km`,
        },
        {
          label: "Összes számolható út",
          value: `${fmt(totals.consumedKm, 2, 0)} km`,
        },
        {
          label: "Összes számításba vett üzemanyag",
          value: `${fmt(totals.consumedLiters, 2, 0)} liter`,
        },
      ]}
    />
    <p class="field-hint">
      Az aktív autó mind a(z) {totals.periods.length} számolható szakaszából: összes
      liter ÷ összes kilométer × 100. Minden szakasz egyszer számít bele; a hiányos
      adatok kimaradnak.
    </p>
  {:else}
    <p class="empty-state">
      Még nincs számolható fogyasztás. Megtett úttal és literrel, vagy két
      ismert óraállással és a köztes mennyiségekkel már készülhet átlag.
    </p>
  {/if}
</section>

<style>
  h3 {
    margin: 20px 0 10px;
    font-size: 15px;
  }
  h3:first-of-type {
    margin-top: 16px;
  }
</style>
