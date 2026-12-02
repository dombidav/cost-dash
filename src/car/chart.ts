import {
  Chart,
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
} from "chart.js";
import { fmt } from "../lib/format";
import { monthLabel } from "../lib/months";

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);
export function drawCarMonthly(
  canvas: HTMLCanvasElement,
  points: { month: string; value: number | null; estimated: boolean }[],
  unit: string,
) {
  const color =
    getComputedStyle(canvas).getPropertyValue("--accent").trim() || "#ff9189";
  const chart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: points.map((point) => monthLabel(point.month)),
      datasets: [
        {
          data: points.map((point) => point.value),
          backgroundColor: points.map((point) =>
            point.estimated ? "transparent" : color,
          ),
          borderColor: color,
          borderWidth: 2,
          borderSkipped: false,
          borderRadius: 4,
          maxBarThickness: 36,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      color: "#a1aea5",
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            maxRotation: 0,
            color: "#a1aea5",
            callback: (_, index) =>
              new Date(
                `${points[index].month}-01T00:00:00Z`,
              ).toLocaleDateString("hu-HU", {
                month: "short",
                timeZone: "UTC",
              }),
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: "#34403566" },
          ticks: {
            maxTicksLimit: 5,
            color: "#a1aea5",
            callback: (value) =>
              `${fmt(Number(value), unit === "Ft" ? 0 : 1, 0)} ${unit}`,
          },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) =>
              `${fmt(item.parsed.y, unit === "Ft" ? 0 : 2, 0)} ${unit}${points[item.dataIndex].estimated ? " · becsült" : ""}`,
          },
        },
      },
    },
  });
  return () => chart.destroy();
}
