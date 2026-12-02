<script lang="ts">
  import ExpenseMetrics from "../components/ExpenseMetrics.svelte";
  import Help from "../components/Help.svelte";
  import { fmt } from "../lib/format";
  import { carEmissions, co2Factors, CO2_SOURCE } from "./analytics";
  import type { Car, FuelPeriod } from "./state";
  let {
    fuelType,
    periods,
    onchange,
  }: {
    fuelType: Car["fuelType"];
    periods: readonly FuelPeriod[];
    onchange: (value: Car["fuelType"]) => void;
  } = $props();
  let emissions = $derived(carEmissions(periods, fuelType));
</script>

<section class="card" aria-labelledby="car-co2">
  <h2 id="car-co2">Becsült CO₂-kibocsátás</h2>
  <p class="expense-subtitle">
    Az aktív autó számolható útjai során elégetett üzemanyag becsült közvetlen
    kibocsátása.
  </p>
  <div class="field">
    <div class="field-label">
      <label for="car-fuel-type">Üzemanyag</label>
      <Help
        forId="car-fuel-type"
        label="Üzemanyag"
        content={{
          what: "Az autó üzemanyaga határozza meg a literenkénti CO₂-kibocsátást. Ezt autóként megjegyezzük.",
          where:
            "Benzin és dízel választható. Más üzemanyaghoz ezzel a két szorzóval nem készítünk becslést.",
        }}
      />
    </div>
    <select
      id="car-fuel-type"
      value={fuelType ?? ""}
      aria-describedby="car-fuel-type-help"
      onchange={(event) =>
        onchange(
          event.currentTarget.value === "petrol"
            ? "petrol"
            : event.currentTarget.value === "diesel"
              ? "diesel"
              : undefined,
        )}
    >
      <option value="">Válassz üzemanyagot</option>
      <option value="petrol">Benzin</option>
      <option value="diesel">Dízel</option>
    </select>
  </div>
  {#if !fuelType}
    <p class="empty-state">A becsléshez válaszd ki az autó üzemanyagát.</p>
  {:else if emissions}
    <ExpenseMetrics
      items={[
        {
          label: "Számolható utak összesen",
          value: `${fmt(emissions.kg, 1, 0)} kg CO₂`,
        },
        {
          label: "Átlagos kibocsátás",
          value: `${fmt(emissions.gramsPerKm, 1, 0)} g CO₂/km`,
        },
        {
          label: "100 km-re vetítve",
          value: `${fmt(emissions.gramsPerKm / 10, 2, 0)} kg CO₂`,
        },
      ]}
    />
    <p class="field-hint">
      {fmt(emissions.liters, 2, 0)} liter × {fmt(co2Factors[fuelType], 3, 0)} kg CO₂/liter,
      {fmt(emissions.km, 2, 0)} km számolható útra. A hiányos és még le nem zárt utak
      kimaradnak.
    </p>
  {:else}
    <p class="empty-state">
      A kibocsátáshoz előbb számolható fogyasztásra van szükség. Rögzíts megtett
      utat és tankolt mennyiséget.
    </p>
  {/if}
  <p class="field-hint">
    Átlagos égési szorzók, <a href={CO2_SOURCE}>EPA-forrás</a> alapján. A becslés
    csak a kipufogón távozó CO₂-t tartalmazza; az üzemanyag előállítását, az autó
    gyártását és más üvegházhatású gázokat nem.
  </p>
</section>
