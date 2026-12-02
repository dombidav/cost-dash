import { days, monthPeriod } from "../calendar";
import { shiftMonth } from "../lib/months";
import type { Car, CarEntry, FuelPeriod } from "./state";

export type CarMonth = {
  month: string;
  paid: number;
  km: number;
  liters: number;
  consumption: number | null;
  estimated: boolean;
};

export function carMonths(
  entries: readonly CarEntry[],
  periods: readonly FuelPeriod[],
  year: number,
): CarMonth[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, "0")}`;
    const bounds = monthPeriod(`${month}-01`);
    let km = 0;
    let liters = 0;
    let estimated = false;
    for (const period of periods) {
      let share = 0;
      const duration = period.startDate
        ? days(period.startDate, period.endDate)
        : 0;
      if (period.startDate && duration > 0) {
        const from =
          period.startDate > bounds.start ? period.startDate : bounds.start;
        const to = period.endDate < bounds.end ? period.endDate : bounds.end;
        share = to > from ? days(from, to) / duration : 0;
      } else if (period.endDate.startsWith(month)) {
        // Same-day trips and old entries with an unknown opening date are
        // assigned to the closing fill's month, never to an invented date.
        share = 1;
      }
      if (share <= 0) continue;
      km += period.km * share;
      liters += period.liters * share;
      estimated ||=
        period.estimated ||
        period.startDate === null ||
        (duration > 0 &&
          period.startDate.slice(0, 7) !== period.endDate.slice(0, 7));
    }
    return {
      month,
      paid: entries
        .filter((entry) => entry.date.startsWith(month))
        .reduce((sum, entry) => sum + entry.paid, 0),
      km,
      liters,
      consumption: km > 0 ? (liters / km) * 100 : null,
      estimated,
    };
  });
}

export function carYears(
  entries: readonly CarEntry[],
  periods: readonly FuelPeriod[],
  now: string,
) {
  const years = new Set([Number(now.slice(0, 4))]);
  for (const entry of entries) years.add(Number(entry.date.slice(0, 4)));
  for (const period of periods) {
    let month = (period.startDate ?? period.endDate).slice(0, 7);
    const last = period.endDate.slice(0, 7);
    while (month <= last) {
      years.add(Number(month.slice(0, 4)));
      month = shiftMonth(month, 1);
    }
  }
  return [...years].sort((a, b) => b - a);
}

// EPA's average combustion factors: 8.887 kg / US gallon for gasoline,
// 10.180 kg / US gallon for diesel. One US gallon is 3.785411784 liters.
// https://www.epa.gov/greenvehicles/greenhouse-gas-emissions-typical-passenger-vehicle
export const co2Factors = {
  petrol: 8.887 / 3.785411784,
  diesel: 10.18 / 3.785411784,
};
export const CO2_SOURCE =
  "https://www.epa.gov/greenvehicles/greenhouse-gas-emissions-typical-passenger-vehicle";

export function carEmissions(
  periods: readonly FuelPeriod[],
  fuelType: Car["fuelType"],
) {
  if (!fuelType || !periods.length) return null;
  const liters = periods.reduce((sum, period) => sum + period.liters, 0);
  const km = periods.reduce((sum, period) => sum + period.km, 0);
  if (km <= 0) return null;
  const kg = liters * co2Factors[fuelType];
  return { kg, gramsPerKm: (kg * 1000) / km, liters, km };
}
