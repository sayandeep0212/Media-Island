import fs from "fs";
import path from "path";
import type { SettingsStore } from "../settings";

export interface WeatherForecastSnapshot {
  locationName: string;
  country: string;
  latitude: number;
  longitude: number;
  currentTempC: number;
  feelsLikeC: number;
  weatherCode: number;
  conditionLabel: string;
  highC: number;
  lowC: number;
  humidity: number;
  windKph: number;
  uvIndex: number;
  sunrise: string;
  sunset: string;
  hourly: Array<{ timeIso: string; tempC: number; code: number }>;
  daily: Array<{ dateIso: string; minC: number; maxC: number; code: number }>;
  updatedAt: number;
  offlineFallback?: boolean;
}

export interface CitySearchResult {
  name: string;
  country: string;
  admin1?: string;
  latitude: number;
  longitude: number;
}

const WMO_LABELS: Record<number, string> = {
  0: "Clear Sky",
  1: "Mostly Clear",
  2: "Partly Cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Rime Fog",
  51: "Light Drizzle",
  53: "Drizzle",
  55: "Heavy Drizzle",
  61: "Light Rain",
  63: "Rain",
  65: "Heavy Rain",
  71: "Light Snow",
  73: "Snow",
  75: "Heavy Snow",
  80: "Rain Showers",
  81: "Heavy Showers",
  95: "Thunderstorm",
  96: "Thunderstorm w/ Hail",
};

export function describeWeatherCode(code: number): string {
  return WMO_LABELS[code] ?? "Variable";
}

export class WeatherService {
  private cacheFile: string;
  private cached: WeatherForecastSnapshot | null = null;
  private hasAutoDetectedThisSession = false;

  constructor(
    userDataDir: string,
    private readonly settingsStore: SettingsStore
  ) {
    this.cacheFile = path.join(userDataDir, "weather-cache.json");
    this.cached = this.loadCache();
  }

  async detectDeviceLocation(): Promise<CitySearchResult | null> {
    const tryEndpoints = [
      async (): Promise<CitySearchResult | null> => {
        const r = await fetch("https://ipwho.is/");
        if (!r.ok) return null;
        const j = (await r.json()) as any;
        if (j?.success && typeof j.latitude === "number" && typeof j.longitude === "number") {
          return {
            name: String(j.city || j.region || "Current Location"),
            country: String(j.country || ""),
            latitude: Number(j.latitude),
            longitude: Number(j.longitude),
          };
        }
        return null;
      },
      async (): Promise<CitySearchResult | null> => {
        const r = await fetch("https://ipapi.co/json/");
        if (!r.ok) return null;
        const j = (await r.json()) as any;
        if (typeof j?.latitude === "number" && typeof j?.longitude === "number") {
          return {
            name: String(j.city || j.region || "Current Location"),
            country: String(j.country_name || j.country || ""),
            latitude: Number(j.latitude),
            longitude: Number(j.longitude),
          };
        }
        return null;
      },
    ];

    for (const attempt of tryEndpoints) {
      try {
        const loc = await attempt();
        if (loc) {
          this.settingsStore.update({
            weatherAutoDetect: true,
            weatherLocation: {
              name: loc.name,
              country: loc.country,
              latitude: loc.latitude,
              longitude: loc.longitude,
            },
          });
          return loc;
        }
      } catch {
        // try fallback provider
      }
    }
    return null;
  }

  private loadCache(): WeatherForecastSnapshot | null {
    try {
      if (fs.existsSync(this.cacheFile)) {
        return JSON.parse(fs.readFileSync(this.cacheFile, "utf8")) as WeatherForecastSnapshot;
      }
    } catch {
      // ignore
    }
    return null;
  }

  private saveCache(data: WeatherForecastSnapshot): void {
    this.cached = data;
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
      fs.writeFileSync(this.cacheFile, JSON.stringify(data, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  async searchCities(query: string): Promise<CitySearchResult[]> {
    const clean = query.trim();
    if (clean.length < 2) return [];
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=en&format=json`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: Array<any> };
    return (json.results ?? []).map((r) => ({
      name: String(r.name),
      country: String(r.country || ""),
      admin1: r.admin1 ? String(r.admin1) : undefined,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
    }));
  }

  async getWeather(forceRefresh = false): Promise<WeatherForecastSnapshot | null> {
    if (
      this.settingsStore.get().weatherAutoDetect &&
      (!this.hasAutoDetectedThisSession || forceRefresh)
    ) {
      this.hasAutoDetectedThisSession = true;
      await this.detectDeviceLocation().catch(() => null);
    }

    const loc = this.settingsStore.get().weatherLocation;
    const isFresh =
      this.cached &&
      !forceRefresh &&
      Math.abs(this.cached.latitude - loc.latitude) < 0.05 &&
      Math.abs(this.cached.longitude - loc.longitude) < 0.05 &&
      Date.now() - this.cached.updatedAt < 20 * 60_000;

    if (isFresh && this.cached) {
      return this.cached;
    }

    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m` +
      `&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,sunrise,sunset` +
      `&timezone=auto&forecast_days=5`;

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as any;
      const nowHourPrefix = new Date().toISOString().slice(0, 13);
      const hourlyTimes: string[] = json.hourly?.time ?? [];
      let startIdx = hourlyTimes.findIndex((t) => t >= nowHourPrefix);
      if (startIdx < 0) startIdx = 0;

      const hourly = hourlyTimes.slice(startIdx, startIdx + 6).map((t, offset) => ({
        timeIso: t,
        tempC: Number(json.hourly?.temperature_2m?.[startIdx + offset] ?? 0),
        code: Number(json.hourly?.weather_code?.[startIdx + offset] ?? 0),
      }));

      const daily = (json.daily?.time ?? []).slice(0, 5).map((dateIso: string, i: number) => ({
        dateIso,
        minC: Number(json.daily?.temperature_2m_min?.[i] ?? 0),
        maxC: Number(json.daily?.temperature_2m_max?.[i] ?? 0),
        code: Number(json.daily?.weather_code?.[i] ?? 0),
      }));

      const code = Number(json.current?.weather_code ?? 0);
      const snapshot: WeatherForecastSnapshot = {
        locationName: loc.name,
        country: loc.country,
        latitude: loc.latitude,
        longitude: loc.longitude,
        currentTempC: Number(json.current?.temperature_2m ?? 0),
        feelsLikeC: Number(json.current?.apparent_temperature ?? 0),
        weatherCode: code,
        conditionLabel: describeWeatherCode(code),
        highC: daily[0]?.maxC ?? Number(json.current?.temperature_2m ?? 0),
        lowC: daily[0]?.minC ?? Number(json.current?.temperature_2m ?? 0),
        humidity: Number(json.current?.relative_humidity_2m ?? 0),
        windKph: Number(json.current?.wind_speed_10m ?? 0),
        uvIndex: Number(json.daily?.uv_index_max?.[0] ?? 0),
        sunrise: String(json.daily?.sunrise?.[0] ?? ""),
        sunset: String(json.daily?.sunset?.[0] ?? ""),
        hourly,
        daily,
        updatedAt: Date.now(),
        offlineFallback: false,
      };
      this.saveCache(snapshot);
      return snapshot;
    } catch {
      if (this.cached) {
        return { ...this.cached, offlineFallback: true };
      }
      return null;
    }
  }
}
