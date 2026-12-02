import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

test("fuel logging supports optional details and multi-fill consumption", async (t) => {
  const server = await createServer({
    cacheDir: `tmp/vite-car-tests-${process.pid}`,
    server: { middlewareMode: true, ws: false },
    appType: "custom",
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  t.after(() => server.close());
  const { carTotals, validCarEntry, validCar, initialCar } =
    await server.ssrLoadModule("/src/car/state.ts");
  const { carReport } = await server.ssrLoadModule("/src/car/report.ts");
  const fill = (id, values = {}) => ({
    id: String(id),
    kind: "fuel",
    date: `2025-01-${String(id).padStart(2, "0")}`,
    paid: 12000,
    km: null,
    liters: null,
    full: false,
    fullTank: false,
    ...values,
  });
  const totals = (entries) => carTotals(entries, 3000000);
  const trip = () => [
    fill(1, { odometer: 120000, liters: 50, fullTank: true }),
    fill(2, { liters: 20 }),
    fill(3, { odometer: 121000, liters: 40, fullTank: true, paid: 24000 }),
  ];

  await t.test("only a valid date and positive amount are required", () => {
    assert.equal(validCarEntry(fill(1)), true);
    assert.equal(validCarEntry(fill(1, { fullTank: true })), true);
    assert.equal(totals([fill(1)]).consumption, null);
    assert.equal(totals([fill(1)]).consumptionEstimated, false);
    for (const paid of [0, -1, null, undefined, "", NaN, Infinity])
      assert.equal(validCarEntry(fill(1, { paid })), false);
    for (const date of ["", "2025-02-30", "2999-01-01"])
      assert.equal(validCarEntry(fill(1, { date })), false);
    for (const details of [
      { km: -1 },
      { liters: 0 },
      { liters: -1 },
      { odometer: NaN },
      { fullTank: "yes" },
    ])
      assert.equal(validCarEntry(fill(1, details)), false);
  });

  await t.test(
    "a missing odometer bridges fills, excluding the opening purchase",
    () => {
      const entries = trip();
      const result = totals(entries);
      assert.equal(result.consumption, 6);
      assert.equal(result.fuelPerKm, 36);
      assert.equal(result.distance, 1000);
      assert.equal(result.fuel, 48000);
      assert.equal(result.consumptionEstimated, false);
      assert.deepEqual(
        result.periods.map(({ endId, km, liters, paid, fills }) => ({
          endId,
          km,
          liters,
          paid,
          fills,
        })),
        [{ endId: "3", km: 1000, liters: 60, paid: 36000, fills: 2 }],
      );
      assert.deepEqual(totals([entries[2], entries[0], entries[1]]), result);
      assert.equal(entries[1].odometer, undefined);
      assert.equal(entries[2].km, null);
    },
  );

  await t.test(
    "a full fill with no odometer remains inside the longer interval",
    () => {
      const entries = trip();
      entries[1].fullTank = true;
      assert.equal(totals(entries).consumption, 6);
      entries[1].odometer = 120400;
      assert.equal(totals(entries).consumption, 6);
      assert.equal(totals(entries).distance, 1000);
      assert.equal(totals(entries).periods.length, 2);
    },
  );

  await t.test(
    "missing volumes block an interval; completing data recalculates it",
    () => {
      const entries = trip();
      entries[1].liters = null;
      assert.equal(totals(entries).consumption, null);
      assert.equal(totals(entries).distance, 1000);
      entries.push(fill(4, { odometer: 121500, liters: 30, fullTank: true }));
      assert.equal(totals(entries).consumption, 6);
      assert.equal(totals(entries).periods[0].endId, "4");
      entries[1].liters = 20;
      assert.equal(totals(entries).periods.length, 2);
      assert.equal(totals(entries).consumption, 6);
    },
  );

  await t.test(
    "manual distances work without odometers and are not counted twice",
    () => {
      const entries = [
        fill(1, { fullTank: true }),
        fill(2, { km: 400, liters: 20 }),
        fill(3, { km: 600, liters: 40, fullTank: true }),
      ];
      assert.equal(totals(entries).consumption, 6);
      assert.equal(totals(entries).distance, 1000);
      entries[0].odometer = 120000;
      entries[2].odometer = 121000;
      assert.equal(totals(entries).consumption, 6);
      assert.equal(totals(entries).distance, 1000);
    },
  );

  await t.test(
    "unconfirmed tank levels produce explicitly estimated consumption",
    () => {
      const entries = trip().map((entry) => ({ ...entry, fullTank: false }));
      assert.equal(totals(entries).consumption, 6);
      assert.equal(totals(entries).consumptionEstimated, true);
      const manual = totals([fill(1, { km: 500, liters: 40 })]);
      assert.equal(manual.consumption, 8);
      assert.equal(manual.consumptionEstimated, true);
    },
  );

  await t.test(
    "all known disjoint periods contribute to the weighted total",
    () => {
      const entries = trip();
      entries.push(
        fill(4, { odometer: 121500, liters: 40, fullTank: true }),
        fill(5, { odometer: 121600, liters: 100 }),
      );
      assert.equal(totals(entries).consumption, (200 / 1600) * 100);
      assert.equal(totals(entries).consumptionEstimated, true);
      assert.equal(totals(entries).periods.length, 3);
      assert.equal(totals(entries).distance, 1600);
    },
  );

  await t.test(
    "old full-trip entries retain their consumption and remain restorable",
    () => {
      const old = fill(1, {
        km: 500,
        liters: 40,
        full: true,
        odometer: 120500,
      });
      delete old.fullTank;
      const result = totals([old]);
      assert.equal(result.consumption, 8);
      assert.equal(result.consumptionEstimated, false);
      const state = initialCar();
      state.cars[0].entries = [old, fill(2, { fullTank: true })];
      assert.equal(validCar(JSON.parse(JSON.stringify(state))), true);
    },
  );

  await t.test(
    "same-day fills preserve insertion order and ignore other expenses",
    () => {
      const entries = trip().map((entry) => ({ ...entry, date: "2025-01-01" }));
      entries.splice(1, 0, {
        id: "expense",
        kind: "expense",
        date: "2025-01-01",
        paid: 5000,
        name: "Parkolás",
        odometer: 120500,
      });
      assert.equal(totals(entries).consumption, 6);
      assert.equal(totals(entries).paid, 53000);
      entries.splice(2, 1);
      assert.equal(totals(entries).consumption, 4);
    },
  );

  await t.test(
    "zero distances and decreasing odometers cannot create consumption",
    () => {
      for (const closing of [120000, 119000]) {
        const entries = trip();
        entries[2].odometer = closing;
        assert.equal(totals(entries).consumption, null);
        assert.equal(totals(entries).distance, 0);
      }
      const entries = [
        fill(1, { odometer: 1000, fullTank: true }),
        fill(2, { odometer: 500, liters: 20 }),
        fill(3, { odometer: 2000, fullTank: true, liters: 40 }),
      ];
      assert.equal(totals(entries).consumptionEstimated, true);
      assert.equal(totals(entries).periods[0].km, 1500);
    },
  );

  await t.test(
    "reports distinguish estimates and preserve new full-tank flags",
    () => {
      const state = initialCar();
      state.cars[0].entries = trip();
      let report = carReport(state, true).meters[0];
      assert.equal(report.readings[0][1].startsWith("Tankolás (tele)"), true);
      assert.equal(
        report.statistics.rows[4][0],
        "Tele tankolások közötti fogyasztás",
      );
      assert.equal(report.statistics.rows[4][1], "6,00 l/100 km");
      state.cars[0].entries.forEach((entry) => (entry.fullTank = false));
      report = carReport(state, true).meters[0];
      assert.equal(report.statistics.rows[4][0], "Becsült átlagfogyasztás");
      assert.match(report.statistics.note, /becslés/);
    },
  );
});
