import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("car cards show latest consumption, monthly totals and combustion CO2", async (t) => {
  const server = await createServer({
    cacheDir: `tmp/vite-car-analytics-${process.pid}`,
    server: { middlewareMode: true, ws: false },
    appType: "custom",
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  t.after(() => server.close());
  const { carTotals, initialCar, validCar, fuelUsage } =
    await server.ssrLoadModule("/src/car/state.ts");
  const { carMonths, carYears, carEmissions, co2Factors } =
    await server.ssrLoadModule("/src/car/analytics.ts");
  const fill = (id, date, details = {}) => ({
    id,
    date,
    kind: "fuel",
    paid: 10000,
    km: null,
    liters: null,
    full: false,
    fullTank: false,
    ...details,
  });
  const entries = () => [
    fill("a", "2025-01-22", { odometer: 10000, fullTank: true }),
    fill("b", "2025-01-27", { liters: 20 }),
    fill("c", "2025-02-11", { odometer: 11000, liters: 40, fullTank: true }),
    fill("d", "2025-02-21", { odometer: 11200, liters: 20 }),
  ];
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

  await t.test(
    "latest odometer interval differs from the weighted average of all known trips",
    () => {
      const result = carTotals(entries(), 3000000);
      assert.equal(result.latestPeriod.startDate, "2025-02-11");
      assert.equal(result.latestPeriod.endDate, "2025-02-21");
      assert.equal(result.latestPeriod.km, 200);
      assert.equal(result.latestPeriod.liters, 20);
      assert.equal(result.latestPeriod.estimated, true);
      assert.equal(result.consumedKm, 1200);
      assert.equal(result.consumedLiters, 80);
      near(result.consumption, (80 / 1200) * 100);
      assert.equal(result.periods.length, 2);
      assert.equal(result.consumptionEstimated, true);
    },
  );

  await t.test(
    "the latest computable interval survives a later incomplete fill",
    () => {
      const rows = entries();
      rows.push(fill("e", "2025-02-25", { odometer: 11500 }));
      assert.equal(fuelUsage(rows).latestPeriod.endId, "d");
      rows[1].odometer = 10300;
      assert.equal(fuelUsage(rows).latestPeriod.startId, "c");
      rows[3].liters = null;
      assert.equal(fuelUsage(rows).latestPeriod.startId, "b");
      assert.equal(fuelUsage(rows).latestPeriod.endId, "c");
    },
  );

  await t.test(
    "manual distance alone contributes to the average but not to the odometer card",
    () => {
      const result = carTotals(
        [fill("manual", "2025-01-01", { km: 100, liters: 8 })],
        0,
      );
      assert.equal(result.consumption, 8);
      assert.equal(result.latestPeriod, null);
    },
  );

  await t.test(
    "estimates before and after a measured span are included without overlaps",
    () => {
      const rows = [
        fill("a", "2025-01-01", { odometer: 0 }),
        fill("b", "2025-01-02", { odometer: 100, liters: 10, fullTank: true }),
        fill("c", "2025-01-03", { km: 200, liters: 20 }),
        fill("d", "2025-01-04", { odometer: 500, liters: 30, fullTank: true }),
        fill("e", "2025-01-05", { odometer: 600, liters: 10 }),
      ];
      const result = carTotals(rows, 0);
      assert.equal(result.consumedKm, 600);
      assert.equal(result.consumedLiters, 70);
      assert.deepEqual(
        result.periods.map((period) => period.estimated),
        [true, false, true],
      );
      near(result.consumption, (70 / 600) * 100);
      rows.pop();
      const latest = fuelUsage(rows).latestPeriod;
      assert.equal(latest.startId, "b");
      assert.equal(latest.endId, "d");
      assert.equal(latest.km, 400);
      assert.equal(latest.liters, 50);
    },
  );

  await t.test(
    "monthly consumption is allocated by days and spending by payment date",
    () => {
      const rows = entries();
      rows.push({
        id: "expense",
        date: "2025-02-05",
        kind: "expense",
        name: "Parkolás",
        paid: 2500,
      });
      const months = carMonths(rows, fuelUsage(rows).periods, 2025);
      // Jan 22 to Feb 11 is 20 days: ten days in each month.
      near(months[0].km, 500);
      near(months[0].liters, 30);
      near(months[0].consumption, 6);
      near(months[1].km, 700);
      near(months[1].liters, 50);
      near(months[1].consumption, (50 / 700) * 100);
      assert.equal(months[0].paid, 20000);
      assert.equal(months[1].paid, 22500);
      assert.equal(months[0].estimated, true);
      assert.equal(months[2].consumption, null);
      assert.equal(months[2].paid, 0);
      near(
        months.reduce((sum, month) => sum + month.km, 0),
        1200,
      );
      near(
        months.reduce((sum, month) => sum + month.liters, 0),
        80,
      );
    },
  );

  await t.test(
    "year boundaries, leap days and same-day trips conserve volume",
    () => {
      const rows = [
        fill("a", "2023-12-22", { odometer: 0, fullTank: true }),
        fill("b", "2024-01-11", { odometer: 1000, fullTank: true, liters: 60 }),
      ];
      let periods = fuelUsage(rows).periods;
      near(carMonths(rows, periods, 2023)[11].liters, 30);
      near(carMonths(rows, periods, 2024)[0].liters, 30);
      rows[0].date = "2024-02-28";
      rows[1].date = "2024-03-02";
      periods = fuelUsage(rows).periods;
      near(carMonths(rows, periods, 2024)[1].liters, 40);
      near(carMonths(rows, periods, 2024)[2].liters, 20);
      rows[0].date = rows[1].date = "2024-03-01";
      const months = carMonths(rows, fuelUsage(rows).periods, 2024);
      near(months[2].liters, 60);
      near(months[2].consumption, 6);
      assert.equal(months[1].consumption, null);
    },
  );

  await t.test(
    "unknown opening dates use closing month; empty data is not consumption zero",
    () => {
      const rows = [
        fill("old", "2025-01-01", { full: true, km: 500, liters: 40 }),
      ];
      const months = carMonths(rows, fuelUsage(rows).periods, 2025);
      assert.equal(months[0].liters, 40);
      assert.equal(months[0].estimated, true);
      assert.equal(carTotals([], 0).latestPeriod, null);
      assert.equal(carMonths([], [], 2025)[0].consumption, null);
      assert.deepEqual(carYears([], [], "2026-12-02"), [2026]);
      assert.deepEqual(
        carYears(rows, fuelUsage(rows).periods, "2026-12-02"),
        [2026, 2025],
      );
    },
  );

  await t.test(
    "CO2 uses each car's selected fuel and only known consumed volume",
    () => {
      const periods = fuelUsage(entries()).periods;
      const petrol = carEmissions(periods, "petrol");
      const diesel = carEmissions(periods, "diesel");
      near(petrol.kg, (80 * 8.887) / 3.785411784);
      near(diesel.kg, (80 * 10.18) / 3.785411784);
      near(petrol.gramsPerKm, (petrol.kg * 1000) / 1200);
      assert.ok(diesel.kg > petrol.kg);
      assert.equal(carEmissions(periods, undefined), null);
      assert.equal(carEmissions([], "petrol"), null);
      assert.ok(co2Factors.petrol > 2.3 && co2Factors.petrol < 2.4);
      const state = initialCar();
      state.cars[0].fuelType = "diesel";
      state.cars[0].entries = entries();
      assert.equal(validCar(JSON.parse(JSON.stringify(state))), true);
      state.cars[0].fuelType = "unsupported";
      assert.equal(validCar(state), false);
    },
  );

  await t.test(
    "cards render coverage, estimates, monthly views and useful empty states",
    async () => {
      const { render } = await server.ssrLoadModule("svelte/server");
      const { default: Consumption } = await server.ssrLoadModule(
        "/src/car/CarConsumption.svelte",
      );
      const { default: Monthly } = await server.ssrLoadModule(
        "/src/car/CarMonthly.svelte",
      );
      const { default: Emissions } = await server.ssrLoadModule(
        "/src/car/CarEmissions.svelte",
      );
      const totals = carTotals(entries(), 0);
      const consumption = render(Consumption, { props: { totals } }).body;
      assert.match(consumption, /2025-02-11.*2025-02-21/);
      assert.match(consumption, /200 km/);
      assert.match(consumption, /20 liter/);
      assert.match(consumption, /6,67 l\/100 km/);
      assert.match(consumption, /Összes ismert fogyasztás átlaga/);
      const monthly = render(Monthly, {
        props: {
          entries: entries(),
          periods: totals.periods,
          now: "2026-12-02",
        },
      }).body;
      assert.match(monthly, /Fogyasztások · l\/100 km/);
      assert.match(monthly, /Elköltött összegek · Ft/);
      assert.match(monthly, /naparányosan/);
      const emissions = render(Emissions, {
        props: {
          fuelType: "petrol",
          periods: totals.periods,
          onchange: () => {},
        },
      }).body;
      assert.match(emissions, /kg CO₂/);
      assert.match(emissions, /g CO₂\/km/);
      assert.match(emissions, /EPA-forrás/);
      assert.doesNotMatch(emissions, /NaN|Infinity/);
      assert.match(
        render(Consumption, { props: { totals: carTotals([], 0) } }).body,
        /Még nincs számolható/,
      );
      assert.match(
        render(Emissions, {
          props: { periods: [], fuelType: undefined, onchange: () => {} },
        }).body,
        /válaszd ki/,
      );
    },
  );
});
