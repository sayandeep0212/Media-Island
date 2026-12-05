import fs from "fs";
import path from "path";

export interface CurrencyRatesCache {
  base: "USD";
  rates: Record<string, number>;
  updatedAt: number;
  offlineFallback: boolean;
}

const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  INR: 85.0,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 152.0,
  CAD: 1.39,
  AUD: 1.54,
};

export class CurrencyService {
  private filePath: string;
  private cache: CurrencyRatesCache;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, "currency-cache.json");
    this.cache = this.load();
  }

  private load(): CurrencyRatesCache {
    try {
      if (fs.existsSync(this.filePath)) {
        return JSON.parse(fs.readFileSync(this.filePath, "utf8")) as CurrencyRatesCache;
      }
    } catch {
      // ignore
    }
    return {
      base: "USD",
      rates: FALLBACK_RATES,
      updatedAt: 0,
      offlineFallback: true,
    };
  }

  async getRates(force = false): Promise<CurrencyRatesCache> {
    if (!force && this.cache.updatedAt > 0 && Date.now() - this.cache.updatedAt < 12 * 3600_000) {
      return this.cache;
    }

    try {
      const res = await fetch("https://open.er-api.com/v6/latest/USD");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { rates?: Record<string, number> };
      if (json.rates && json.rates.USD) {
        this.cache = {
          base: "USD",
          rates: {
            USD: 1,
            INR: json.rates.INR ?? FALLBACK_RATES.INR,
            EUR: json.rates.EUR ?? FALLBACK_RATES.EUR,
            GBP: json.rates.GBP ?? FALLBACK_RATES.GBP,
            JPY: json.rates.JPY ?? FALLBACK_RATES.JPY,
            CAD: json.rates.CAD ?? FALLBACK_RATES.CAD,
            AUD: json.rates.AUD ?? FALLBACK_RATES.AUD,
          },
          updatedAt: Date.now(),
          offlineFallback: false,
        };
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.writeFileSync(this.filePath, JSON.stringify(this.cache, null, 2), "utf8");
        return this.cache;
      }
    } catch {
      // return offline fallback
    }
    return { ...this.cache, offlineFallback: true };
  }
}
