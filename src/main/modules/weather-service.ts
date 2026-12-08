import fs from "fs";
import path from "path";
import type { AppSettings, SettingsStore } from "../settings";
import type { DeviceLocation } from "../sidecar";

export interface WeatherForecastSnapshot {
  locationName: string;
  country: string;
  latitude: number;
  longitude: number;
  currentTempC: number;
  feelsLikeC: number;
  weatherCode: number;
  conditionLabel: string;
  isDay?: boolean;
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
  private lastDetectAttemptAt = 0;
  private inFlightDetect: Promise<CitySearchResult | null> | null = null;
  private inFlightWeather: Promise<WeatherForecastSnapshot | null> | null = null;

  constructor(
    userDataDir: string,
    private readonly settingsStore: SettingsStore,
    private readonly getNativeDeviceLocation?: () => Promise<DeviceLocation | null>,
    private readonly onLocationUpdated?: (updated: AppSettings) => void
  ) {
    this.cacheFile = path.join(userDataDir, "weather-cache.json");
    this.cached = this.loadCache();
  }

  private async reverseGeocode(lat: number, lon: number): Promise<{ name: string; country: string }> {
    try {
      const res = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (res.ok) {
        const j = (await res.json()) as any;
        const city = String(j.city || j.locality || j.principalSubdivision || "").trim();
        const country = String(j.countryName || j.countryCode || "").trim();
        if (city) return { name: city, country };
      }
    } catch {
      // try nominatim fallback
    }
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10`,
        {
          headers: { "User-Agent": "MediaIsland/2.0" },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (res.ok) {
        const j = (await res.json()) as any;
        const addr = j.address || {};
        const city = String(addr.city || addr.town || addr.village || addr.state_district || addr.state || "").trim();
        const country = String(addr.country || "").trim();
        if (city) return { name: city, country };
      }
    } catch {
      // ignore
    }
    return { name: "Current Location", country: "" };
  }

  async detectDeviceLocation(): Promise<CitySearchResult | null> {
    if (this.inFlightDetect) return this.inFlightDetect;

    this.inFlightDetect = (async (): Promise<CitySearchResult | null> => {
      this.lastDetectAttemptAt = Date.now();

      // 1. Prefer native Windows Geolocation (Wi-Fi / GPS / Windows Location Services)
      if (this.getNativeDeviceLocation) {
        try {
          const nativeLoc = await this.getNativeDeviceLocation();
          if (nativeLoc && Number.isFinite(nativeLoc.latitude) && Number.isFinite(nativeLoc.longitude)) {
            let name = nativeLoc.city?.trim() || "";
            let country = nativeLoc.country?.trim() || "";
            if (!name) {
              const rev = await this.reverseGeocode(nativeLoc.latitude, nativeLoc.longitude);
              name = rev.name;
              if (!country) country = rev.country;
            }
            const loc: CitySearchResult = {
              name: name || "Current Location",
              country,
              latitude: nativeLoc.latitude,
              longitude: nativeLoc.longitude,
            };
            const updated = this.settingsStore.update({
              weatherAutoDetect: true,
              weatherLocation: loc,
            });
            this.hasAutoDetectedThisSession = true;
            this.onLocationUpdated?.(updated);
            return loc;
          }
        } catch {
          // fallback to IP geolocation
        }
      }

      // 2. Reliable multi-provider IP geolocation chain
      const tryEndpoints = [
        async (): Promise<CitySearchResult | null> => {
          const r = await fetch("https://ipwho.is/", { signal: AbortSignal.timeout(4500) });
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
          const r = await fetch("https://get.geojs.io/v1/ip/geo.json", {
            signal: AbortSignal.timeout(4500),
          });
          if (!r.ok) return null;
          const j = (await r.json()) as any;
          const lat = Number(j?.latitude);
          const lon = Number(j?.longitude);
          if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
            return {
              name: String(j.city || j.region || "Current Location"),
              country: String(j.country || ""),
              latitude: lat,
              longitude: lon,
            };
          }
          return null;
        },
        async (): Promise<CitySearchResult | null> => {
          const r = await fetch("http://ip-api.com/json/?fields=status,country,regionName,city,lat,lon", {
            signal: AbortSignal.timeout(4500),
          });
          if (!r.ok) return null;
          const j = (await r.json()) as any;
          if (j?.status === "success" && typeof j.lat === "number" && typeof j.lon === "number") {
            return {
              name: String(j.city || j.regionName || "Current Location"),
              country: String(j.country || ""),
              latitude: Number(j.lat),
              longitude: Number(j.lon),
            };
          }
          return null;
        },
        async (): Promise<CitySearchResult | null> => {
          const r = await fetch("https://ipapi.co/json/", { signal: AbortSignal.timeout(4500) });
          if (!r.ok) return null;
          const j = (await r.json()) as any;
          if (typeof j?.latitude === "number" && typeof j.longitude === "number") {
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
            const updated = this.settingsStore.update({
              weatherAutoDetect: true,
              weatherLocation: {
                name: loc.name,
                country: loc.country,
                latitude: loc.latitude,
                longitude: loc.longitude,
              },
            });
            this.hasAutoDetectedThisSession = true;
            this.onLocationUpdated?.(updated);
            return loc;
          }
        } catch {
          // try fallback provider
        }
      }
      return null;
    })();

    try {
      return await this.inFlightDetect;
    } finally {
      this.inFlightDetect = null;
    }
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
    if (!forceRefresh && this.inFlightWeather) {
      return this.inFlightWeather;
    }

    const run = async (): Promise<WeatherForecastSnapshot | null> => {
      const shouldRetryDetect =
        !this.hasAutoDetectedThisSession && Date.now() - this.lastDetectAttemptAt > 60_000;
      if (this.settingsStore.get().weatherAutoDetect && (shouldRetryDetect || forceRefresh)) {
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
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m` +
        `&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,sunrise,sunset` +
        `&timezone=auto&forecast_days=5`;

      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as any;
        // Open-Meteo returns hourly.time and current.time in the location's local timezone
        const localHourPrefix =
          typeof json.current?.time === "string" && json.current.time.length >= 13
            ? json.current.time.slice(0, 13)
            : new Date().toISOString().slice(0, 13);
        const hourlyTimes: string[] = json.hourly?.time ?? [];
        let startIdx = hourlyTimes.findIndex((t) => t >= localHourPrefix);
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
        const isDay =
          typeof json.current?.is_day === "number"
            ? json.current.is_day === 1
            : true;
        const snapshot: WeatherForecastSnapshot = {
          locationName: loc.name,
          country: loc.country,
          latitude: loc.latitude,
          longitude: loc.longitude,
          currentTempC: Number(json.current?.temperature_2m ?? 0),
          feelsLikeC: Number(json.current?.apparent_temperature ?? 0),
          weatherCode: code,
          conditionLabel: describeWeatherCode(code),
          isDay,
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
    };

    const p = run();
    this.inFlightWeather = p;
    try {
      return await p;
    } finally {
      if (this.inFlightWeather === p) {
        this.inFlightWeather = null;
      }
    }
  }
}
