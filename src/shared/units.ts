export type UnitCategoryId =
  | "length"
  | "mass"
  | "temperature"
  | "data"
  | "volume"
  | "speed"
  | "time"
  | "currency";

export interface UnitDefinition {
  id: string;
  label: string;
  symbol: string;
  toBase: number; // ignored for temperature
}

export interface UnitCategory {
  id: UnitCategoryId;
  label: string;
  units: UnitDefinition[];
}

export const UNIT_CATEGORIES: UnitCategory[] = [
  {
    id: "length",
    label: "Length",
    units: [
      { id: "m", label: "Meters", symbol: "m", toBase: 1 },
      { id: "km", label: "Kilometers", symbol: "km", toBase: 1000 },
      { id: "cm", label: "Centimeters", symbol: "cm", toBase: 0.01 },
      { id: "mm", label: "Millimeters", symbol: "mm", toBase: 0.001 },
      { id: "mi", label: "Miles", symbol: "mi", toBase: 1609.344 },
      { id: "ft", label: "Feet", symbol: "ft", toBase: 0.3048 },
      { id: "in", label: "Inches", symbol: "in", toBase: 0.0254 },
    ],
  },
  {
    id: "mass",
    label: "Mass",
    units: [
      { id: "kg", label: "Kilograms", symbol: "kg", toBase: 1 },
      { id: "g", label: "Grams", symbol: "g", toBase: 0.001 },
      { id: "mg", label: "Milligrams", symbol: "mg", toBase: 0.000001 },
      { id: "lb", label: "Pounds", symbol: "lb", toBase: 0.45359237 },
      { id: "oz", label: "Ounces", symbol: "oz", toBase: 0.0283495231 },
    ],
  },
  {
    id: "temperature",
    label: "Temperature",
    units: [
      { id: "c", label: "Celsius", symbol: "°C", toBase: 1 },
      { id: "f", label: "Fahrenheit", symbol: "°F", toBase: 1 },
      { id: "k", label: "Kelvin", symbol: "K", toBase: 1 },
    ],
  },
  {
    id: "data",
    label: "Data",
    units: [
      { id: "b", label: "Bytes", symbol: "B", toBase: 1 },
      { id: "kb", label: "Kilobytes (KB)", symbol: "KB", toBase: 1024 },
      { id: "mb", label: "Megabytes (MB)", symbol: "MB", toBase: 1024 ** 2 },
      { id: "gb", label: "Gigabytes (GB)", symbol: "GB", toBase: 1024 ** 3 },
      { id: "tb", label: "Terabytes (TB)", symbol: "TB", toBase: 1024 ** 4 },
      { id: "mbps_byte", label: "Megabits", symbol: "Mb", toBase: 125_000 },
    ],
  },
  {
    id: "volume",
    label: "Volume",
    units: [
      { id: "l", label: "Liters", symbol: "L", toBase: 1 },
      { id: "ml", label: "Milliliters", symbol: "mL", toBase: 0.001 },
      { id: "gal", label: "US Gallons", symbol: "gal", toBase: 3.785411784 },
      { id: "cup", label: "US Cups", symbol: "cup", toBase: 0.2365882365 },
      { id: "floz", label: "Fluid Oz", symbol: "fl oz", toBase: 0.0295735296 },
    ],
  },
  {
    id: "speed",
    label: "Speed",
    units: [
      { id: "mps", label: "Meters/sec", symbol: "m/s", toBase: 1 },
      { id: "kph", label: "km/h", symbol: "km/h", toBase: 1 / 3.6 },
      { id: "mph", label: "mph", symbol: "mph", toBase: 0.44704 },
      { id: "knot", label: "Knots", symbol: "kn", toBase: 0.514444 },
    ],
  },
  {
    id: "time",
    label: "Time",
    units: [
      { id: "s", label: "Seconds", symbol: "s", toBase: 1 },
      { id: "ms", label: "Milliseconds", symbol: "ms", toBase: 0.001 },
      { id: "min", label: "Minutes", symbol: "min", toBase: 60 },
      { id: "hr", label: "Hours", symbol: "hr", toBase: 3600 },
      { id: "day", label: "Days", symbol: "d", toBase: 86400 },
    ],
  },
  {
    id: "currency",
    label: "Currency",
    units: [
      { id: "USD", label: "US Dollar", symbol: "$", toBase: 1 },
      { id: "INR", label: "Indian Rupee", symbol: "₹", toBase: 1 / 85 },
      { id: "EUR", label: "Euro", symbol: "€", toBase: 1.08 },
      { id: "GBP", label: "British Pound", symbol: "£", toBase: 1.27 },
      { id: "JPY", label: "Japanese Yen", symbol: "¥", toBase: 1 / 152 },
      { id: "CAD", label: "Canadian Dollar", symbol: "C$", toBase: 0.72 },
      { id: "AUD", label: "Australian Dollar", symbol: "A$", toBase: 0.65 },
    ],
  },
];

export function convertUnitValue(
  categoryId: UnitCategoryId,
  value: number,
  fromId: string,
  toId: string,
  currencyRatesUsd?: Record<string, number>
): number {
  if (!Number.isFinite(value)) return 0;
  if (fromId === toId) return value;

  if (categoryId === "temperature") {
    let celsius = value;
    if (fromId === "f") celsius = ((value - 32) * 5) / 9;
    else if (fromId === "k") celsius = value - 273.15;

    if (toId === "f") return (celsius * 9) / 5 + 32;
    if (toId === "k") return celsius + 273.15;
    return celsius;
  }

  if (categoryId === "currency" && currencyRatesUsd) {
    // currencyRatesUsd maps CurrencyCode -> units per 1 USD
    const rateFrom = currencyRatesUsd[fromId];
    const rateTo = currencyRatesUsd[toId];
    if (rateFrom && rateTo) {
      const usdAmount = value / rateFrom;
      return usdAmount * rateTo;
    }
  }

  const category = UNIT_CATEGORIES.find((c) => c.id === categoryId);
  if (!category) return value;
  const fromUnit = category.units.find((u) => u.id === fromId);
  const toUnit = category.units.find((u) => u.id === toId);
  if (!fromUnit || !toUnit) return value;

  return (value * fromUnit.toBase) / toUnit.toBase;
}

export function formatConvertedNumber(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (Math.abs(n) >= 1) return Number(n.toFixed(4)).toString();
  if (n === 0) return "0";
  return Number(n.toPrecision(4)).toString();
}
