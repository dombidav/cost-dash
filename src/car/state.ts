import { today, validDate } from "../calendar";
import { uid } from "../lib/format";
import { nonnegative } from "../lib/months";
import { validCharges, type Charge } from "./charges";
import { validTaxInput, type TaxInput } from "./tax";

export const CAR_KEY = "rezsipont.car.v1";
export type Fuel = {
  kind: "fuel";
  km: number | null;
  liters: number | null;
  // Legacy flag: this entry records a complete full-to-full trip.
  full: boolean;
  // New entries describe the current fill independently of the previous one.
  fullTank?: boolean;
};
export type CarEntry = {
  id: string;
  photoId?: string;
  date: string;
  paid: number;
  odometer?: number;
} & (Fuel | { kind: "expense"; name: string });
export type Car = {
  id: string;
  name: string;
  entries: CarEntry[];
  value: number;
  fuelType?: "petrol" | "diesel";
  charges?: Charge[];
  taxInput?: TaxInput;
};
export type CarState = { selected: string; cars: Car[] };

const firstCarId = "car-1";
export const createCar = (name: string, id: string = uid()): Car => ({
  id,
  name,
  entries: [],
  value: 3_000_000,
});
export const initialCar = (): CarState => ({
  selected: firstCarId,
  cars: [createCar("Saját autó", firstCarId)],
});

export function migrateCar(value: unknown): unknown {
  if (
    !value ||
    typeof value !== "object" ||
    "cars" in value ||
    !("entries" in value) ||
    !("value" in value)
  )
    return value;
  return {
    selected: firstCarId,
    cars: [
      { ...initialCar().cars[0], entries: value.entries, value: value.value },
    ],
  };
}

export const normalizeCarName = (name: string) =>
  name.trim().replace(/\s+/g, " ").normalize("NFC");
export const carNameKey = (name: string) =>
  normalizeCarName(name).toLocaleLowerCase("hu-HU");

export function validCarEntry(item: CarEntry) {
  return (
    !!item &&
    typeof item.id === "string" &&
    validDate(item.date) &&
    item.date <= today() &&
    nonnegative(item.paid) &&
    item.paid > 0 &&
    (item.odometer === undefined || nonnegative(item.odometer)) &&
    (item.kind === "fuel"
      ? (item.km === null || nonnegative(item.km, 1e6)) &&
        (item.liters === null ||
          (nonnegative(item.liters, 1e5) && item.liters > 0)) &&
        typeof item.full === "boolean" &&
        (item.fullTank === undefined || typeof item.fullTank === "boolean")
      : item.kind === "expense" &&
        typeof item.name === "string" &&
        item.name.trim().length > 0 &&
        item.name.length <= 80)
  );
}

export function previousFuel(
  entries: readonly CarEntry[],
  date: string,
  editing: string,
) {
  if (!validDate(date)) return undefined;
  const editingIndex = entries.findIndex((item) => item.id === editing);
  let previous: (CarEntry & Fuel) | undefined;
  entries.forEach((item, index) => {
    if (item.kind !== "fuel" || item.id === editing || item.date > date) return;
    if (item.date === date && editingIndex !== -1 && index >= editingIndex)
      return;
    if (!previous || item.date >= previous.date) previous = item;
  });
  return previous;
}

function validVehicle(data: Car) {
  return (
    !!data &&
    typeof data.id === "string" &&
    data.id !== "" &&
    typeof data.name === "string" &&
    normalizeCarName(data.name).length > 0 &&
    data.name.length <= 80 &&
    nonnegative(data.value) &&
    (data.fuelType === undefined ||
      data.fuelType === "petrol" ||
      data.fuelType === "diesel") &&
    Array.isArray(data.entries) &&
    data.entries.every(validCarEntry) &&
    (data.charges === undefined || validCharges(data.charges)) &&
    (data.taxInput === undefined || validTaxInput(data.taxInput)) &&
    new Set(data.entries.map((item) => item.id)).size === data.entries.length
  );
}

export function validCar(value: unknown): value is CarState {
  const data = value as CarState | null;
  return (
    !!data &&
    Array.isArray(data.cars) &&
    data.cars.every(validVehicle) &&
    data.cars.some((car) => car.id === data.selected) &&
    new Set(data.cars.map((car) => car.id)).size === data.cars.length &&
    new Set(data.cars.map((car) => carNameKey(car.name))).size ===
      data.cars.length
  );
}

export function carTotals(entries: readonly CarEntry[], value: number) {
  let fuel = 0,
    other = 0,
    comparableDistance = 0,
    comparableLiters = 0,
    comparablePaid = 0;
  const usage = fuelUsage(entries);
  for (const item of entries) {
    if (item.kind === "expense") {
      other += item.paid;
      continue;
    }
    fuel += item.paid;
  }
  const distance = usage.distance;
  for (const period of usage.periods) {
    comparableDistance += period.km;
    comparableLiters += period.liters;
    comparablePaid += period.paid;
  }
  const wearPerKm = (value * 0.002) / 1000;
  return {
    fuel,
    other,
    distance,
    paid: fuel + other,
    wearPerKm,
    wear: Math.min(value, distance * wearPerKm),
    consumption: comparableDistance
      ? (comparableLiters / comparableDistance) * 100
      : null,
    fuelPerKm: comparableDistance ? comparablePaid / comparableDistance : null,
    consumptionEstimated: usage.estimated,
    periods: usage.periods,
    consumedKm: comparableDistance,
    consumedLiters: comparableLiters,
    latestPeriod: usage.latestPeriod,
  };
}

export type FuelPeriod = {
  startId: string | null;
  startDate: string | null;
  endId: string;
  endDate: string;
  km: number;
  liters: number;
  paid: number;
  fills: number;
  estimated: boolean;
  odometerBased: boolean;
};

export function fuelUsage(entries: readonly CarEntry[]) {
  const fills = entries
    .filter((entry): entry is CarEntry & Fuel => entry.kind === "fuel")
    .sort((a, b) => a.date.localeCompare(b.date));
  const odometers: (number | null)[] = [];
  for (const [index, fill] of fills.entries()) {
    const previous = odometers[index - 1];
    odometers.push(
      fill.odometer ??
        (previous != null && fill.km !== null ? previous + fill.km : null),
    );
  }
  const full = fills.map(
    (fill, index) => fill.fullTank ?? (fill.full || !!fills[index + 1]?.full),
  );

  function interval(start: number, end: number): FuelPeriod | null {
    const rows = fills.slice(start + 1, end + 1);
    if (rows.some((row) => row.liters === null)) return null;
    // An odometer reset must never turn into a plausible positive trip.
    let previous: number | null = null;
    for (let index = start; index <= end; index++) {
      const current = odometers[index];
      if (current === null) continue;
      if (previous !== null && current < previous) return null;
      previous = current;
    }
    const opening = odometers[start];
    const closing = odometers[end];
    const km =
      opening !== null && closing !== null
        ? closing - opening
        : rows.every((row) => row.km !== null)
          ? rows.reduce((sum, row) => sum + row.km!, 0)
          : null;
    if (km === null || km <= 0) return null;
    return {
      startId: fills[start].id,
      startDate: fills[start].date,
      endId: fills[end].id,
      endDate: fills[end].date,
      km,
      liters: rows.reduce((sum, row) => sum + row.liters!, 0),
      paid: rows.reduce((sum, row) => sum + row.paid, 0),
      fills: rows.length,
      estimated: !(full[start] && full[end]),
      odometerBased:
        fills[start].odometer !== undefined &&
        fills[end].odometer !== undefined,
    };
  }

  function collect(
    mode: "measured" | "estimated" | "odometer",
    blocked = new Set<number>(),
  ) {
    const periods: FuelPeriod[] = [];
    const covered = new Set<number>();
    let start: number | null = null;
    for (let end = 0; end < fills.length; end++) {
      if (
        mode === "measured"
          ? !full[end]
          : mode === "odometer"
            ? fills[end].odometer === undefined
            : odometers[end] === null
      )
        continue;
      if (start !== null) {
        if (
          fills
            .slice(start + 1, end + 1)
            .some((_, index) => blocked.has(start! + 1 + index))
        ) {
          start = end;
          continue;
        }
        const period = interval(start, end);
        if (period) {
          periods.push(period);
          for (let index = start + 1; index <= end; index++) covered.add(index);
          start = end;
          continue;
        }
        // Keep a known full-tank opening across fills with no odometer.
        // A missing volume or a reset breaks the usable interval instead.
        const rows = fills.slice(start + 1, end + 1);
        if (
          odometers[start] !== null &&
          odometers[end] === null &&
          rows.every((row) => row.liters !== null)
        )
          continue;
      }
      start = end;
    }
    if (mode !== "odometer")
      for (const [index, fill] of fills.entries()) {
        const previousOdometer = odometers[index - 1];
        const currentOdometer = odometers[index];
        if (
          !covered.has(index) &&
          !blocked.has(index) &&
          !(
            previousOdometer != null &&
            currentOdometer !== null &&
            currentOdometer <= previousOdometer
          ) &&
          (mode !== "measured" || fill.full) &&
          fill.km !== null &&
          fill.km > 0 &&
          fill.liters !== null
        ) {
          periods.push({
            startId: fills[index - 1]?.id ?? null,
            startDate: fills[index - 1]?.date ?? null,
            endId: fill.id,
            endDate: fill.date,
            km: fill.km,
            liters: fill.liters,
            paid: fill.paid,
            fills: 1,
            estimated: !fill.full,
            odometerBased: false,
          });
          covered.add(index);
        }
      }
    return { periods, covered };
  }

  // Prefer full-to-full measurements where available, then fill uncovered
  // trips with estimates. Every purchase and distance is included at most once.
  const measured = collect("measured");
  const estimates = collect("estimated", measured.covered);
  const order = new Map(fills.map((fill, index) => [fill.id, index]));
  const periods = [...measured.periods, ...estimates.periods].sort(
    (a, b) => order.get(a.endId)! - order.get(b.endId)!,
  );
  const estimated = periods.some((period) => period.estimated);
  const latestPeriod = collect("odometer").periods.at(-1) ?? null;
  let distance = 0;
  let previous: number | null = null;
  let pendingKm = 0;
  for (const [index, fill] of fills.entries()) {
    const current = odometers[index];
    if (current === null) {
      pendingKm += fill.km ?? 0;
      continue;
    }
    distance +=
      previous === null
        ? pendingKm + (fill.km ?? 0)
        : Math.max(0, current - previous);
    previous = current;
    pendingKm = 0;
  }
  return { distance: distance + pendingKm, periods, estimated, latestPeriod };
}
