import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeatherService } from "../src/main/modules/weather-service";
import { SettingsStore } from "../src/main/settings";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WeatherService device location & local hourly alignment", () => {
  it("uses native device coordinates + reverse geocoding and slices hourly forecast in local time", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-weather-test-"));
    const store = new SettingsStore(dir, {});
    const onLocUpdated = vi.fn();

    const fetchMock = vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("bigdatacloud.net")) {
        return new Response(
          JSON.stringify({ city: "Kolkata", countryName: "India" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (u.includes("api.open-meteo.com")) {
        return new Response(
          JSON.stringify({
            current: {
              time: "2026-12-06T13:30",
              temperature_2m: 27.4,
              relative_humidity_2m: 58,
              apparent_temperature: 28.1,
              weather_code: 1,
              wind_speed_10m: 9.2,
            },
            hourly: {
              time: [
                "2026-12-06T08:00",
                "2026-12-06T12:00",
                "2026-12-06T13:00",
                "2026-12-06T14:00",
                "2026-12-06T15:00",
              ],
              temperature_2m: [21, 26, 27, 28, 27],
              weather_code: [0, 1, 1, 2, 1],
            },
            daily: {
              time: ["2026-12-06"],
              temperature_2m_min: [18],
              temperature_2m_max: [29],
              weather_code: [1],
              uv_index_max: [6],
              sunrise: ["2026-12-06T06:04"],
              sunset: ["2026-12-06T16:52"],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock as any);

    const svc = new WeatherService(
      dir,
      store,
      async () => ({ latitude: 22.5726, longitude: 88.3639, city: "", country: "" }),
      onLocUpdated
    );

    const snap = await svc.getWeather(false);
    expect(snap).not.toBeNull();
    expect(snap?.locationName).toBe("Kolkata");
    expect(snap?.country).toBe("India");
    expect(snap?.hourly[0]?.timeIso).toBe("2026-12-06T13:00");
    expect(onLocUpdated).toHaveBeenCalledTimes(1);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
