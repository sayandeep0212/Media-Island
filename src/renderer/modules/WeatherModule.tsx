import React, { useEffect, useState } from "react";
import { Droplets, MapPin, RefreshCw, Sunrise, Sunset, Wind } from "lucide-react";
import { WeatherVisual, isRainCode } from "../components/WeatherVisual";

function fmtTemp(c: number, unit: "c" | "f"): string {
  const v = unit === "f" ? (c * 9) / 5 + 32 : c;
  return `${Math.round(v)}°`;
}

export const WeatherModule: React.FC<{ settings: any }> = ({ settings }) => {
  const unit: "c" | "f" = settings?.weatherUnit || "c";
  const [weather, setWeather] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [cityQuery, setCityQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);

  const loadWeather = async (force = false) => {
    setLoading(true);
    try {
      const data = await window.island.weatherGet(force);
      setWeather(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWeather(false);
  }, [
    settings?.weatherLocation?.name,
    settings?.weatherLocation?.latitude,
    settings?.weatherLocation?.longitude,
  ]);

  const searchCity = async (q: string) => {
    setCityQuery(q);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const found = await window.island.weatherSearch(q);
    setResults(found);
  };

  if (searching) {
    return (
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>Change City</span>
          <button type="button" className="pill-btn" onClick={() => setSearching(false)}>
            Cancel
          </button>
        </div>
        <input
          className="text-input"
          placeholder="Search city (e.g., Mumbai, London, Tokyo)..."
          value={cityQuery}
          onChange={(e) => searchCity(e.target.value)}
          autoFocus
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 4, overflowY: "auto" }}>
          {results.map((r, i) => (
            <button
              key={i}
              type="button"
              className="card card-interactive"
              style={{ textAlign: "left", display: "flex", justifyContent: "space-between" }}
              onClick={async () => {
                await window.island.updateSettings({
                  weatherAutoDetect: false,
                  weatherLocation: {
                    name: r.name,
                    country: r.country,
                    latitude: r.latitude,
                    longitude: r.longitude,
                  },
                });
                setSearching(false);
                window.island.weatherGet(true).then(setWeather);
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                {r.name}
                {r.admin1 ? `, ${r.admin1}` : ""}
              </span>
              <span style={{ fontSize: 11, color: "var(--muted)" }}>{r.country}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (loading && !weather) {
    return (
      <div style={{ display: "flex", height: "100%", alignItems: "center", justifyContent: "center", gap: 8, color: "var(--muted)", fontSize: 12 }}>
        <RefreshCw size={14} className="vinyl-spin" />
        <span>Detecting device location & weather...</span>
      </div>
    );
  }

  if (!weather) {
    return (
      <div style={{ display: "flex", height: "100%", alignItems: "center", justifyContent: "center", gap: 10 }}>
        <button
          type="button"
          className="pill-btn active"
          onClick={async () => {
            await window.island.weatherDetectLocation();
            await loadWeather(true);
          }}
        >
          <RefreshCw size={13} /> Retry Location
        </button>
        <button type="button" className="pill-btn" onClick={() => setSearching(true)}>
          <MapPin size={13} /> Choose City
        </button>
      </div>
    );
  }

  const allMins = weather.daily?.map((d: any) => d.minC) ?? [weather.lowC];
  const allMaxs = weather.daily?.map((d: any) => d.maxC) ?? [weather.highC];
  const weekMin = Math.min(...allMins);
  const weekSpan = Math.max(1, Math.max(...allMaxs) - weekMin);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, fontWeight: 700 }}>{weather.locationName}</span>
            <button type="button" className="pill-btn" onClick={() => setSearching(true)}>
              <MapPin size={11} /> Change City
            </button>
            <button
              type="button"
              className={`pill-btn ${settings?.weatherAutoDetect ? "active" : ""}`}
              title="Use actual device location"
              onClick={async () => {
                await window.island.updateSettings({ weatherAutoDetect: true });
                await window.island.weatherDetectLocation();
                window.island.weatherGet(true).then(setWeather);
              }}
            >
              Auto Location
            </button>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>
            {weather.conditionLabel} · Feels {fmtTemp(weather.feelsLikeC, unit)} · H:
            {fmtTemp(weather.highC, unit)} L:{fmtTemp(weather.lowC, unit)}
            {weather.offlineFallback ? " · Cached" : ""}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <WeatherVisual
            code={weather.weatherCode}
            windKph={weather.windKph}
            isDay={weather.isDay ?? true}
            size={46}
          />
          <div>
            <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1 }}>{fmtTemp(weather.currentTempC, unit)}</div>
            <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
              <span style={{ fontSize: 9.5, padding: "1px 6px", borderRadius: 99, background: "rgba(255,255,255,0.08)", color: "var(--muted)" }}>
                {weather.isDay === false ? "Night" : "Day"}
              </span>
              {isRainCode(weather.weatherCode) && (
                <span style={{ fontSize: 9.5, padding: "1px 6px", borderRadius: 99, background: "rgba(56,189,248,0.18)", color: "#7dd3fc" }}>
                  Rain
                </span>
              )}
              {weather.windKph >= 15 && (
                <span style={{ fontSize: 9.5, padding: "1px 6px", borderRadius: 99, background: "rgba(125,211,252,0.16)", color: "#bae6fd" }}>
                  Windy
                </span>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <button
              type="button"
              className="pill-btn"
              onClick={() => window.island.updateSettings({ weatherUnit: unit === "c" ? "f" : "c" })}
            >
              °{unit.toUpperCase()}
            </button>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 26, height: 26 }}
              onClick={() => window.island.weatherGet(true).then(setWeather)}
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>
      </div>

      {/* HOURLY STRIP */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6 }}>
        {(weather.hourly || []).map((h: any) => {
          const hr = Number(h.timeIso?.slice(11, 13) ?? 12);
          const hourIsDay = hr >= 6 && hr < 19;
          return (
            <div key={h.timeIso} className="card" style={{ textAlign: "center", padding: "6px 4px", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
              <div style={{ fontSize: 10, color: "var(--muted)" }}>{h.timeIso.slice(11, 16)}</div>
              <WeatherVisual code={h.code} windKph={weather.windKph} isDay={hourIsDay} size={22} />
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>{fmtTemp(h.tempC, unit)}</div>
            </div>
          );
        })}
      </div>

      {/* 5-DAY FORECAST + METRICS */}
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 8 }}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {(weather.daily || []).map((d: any) => {
            const leftPct = ((d.minC - weekMin) / weekSpan) * 100;
            const widthPct = Math.max(12, ((d.maxC - d.minC) / weekSpan) * 100);
            const dayName = new Date(d.dateIso + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" });
            return (
              <div key={d.dateIso} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5 }}>
                <span style={{ width: 32, color: "var(--muted)" }}>{dayName}</span>
                <span style={{ width: 28 }}>{fmtTemp(d.minC, unit)}</span>
                <div style={{ flex: 1, height: 5, background: "rgba(255,255,255,0.08)", borderRadius: 99, position: "relative" }}>
                  <div
                    style={{
                      position: "absolute",
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      height: "100%",
                      borderRadius: 99,
                      background: "linear-gradient(90deg, #38bdf8, #f59e0b)",
                    }}
                  />
                </div>
                <span style={{ width: 28, textAlign: "right" }}>{fmtTemp(d.maxC, unit)}</span>
              </div>
            );
          })}
        </div>

        <div className="card" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 11 }}>
          <div>
            <Droplets size={12} color="#38bdf8" /> Humidity: <strong>{weather.humidity}%</strong>
          </div>
          <div>
            <Wind size={12} color="#94a3b8" /> Wind: <strong>{Math.round(weather.windKph)} km/h</strong>
          </div>
          <div>
            UV Index: <strong>{weather.uvIndex}</strong>
          </div>
          <div>
            <Sunrise size={12} color="#f59e0b" /> {weather.sunrise ? weather.sunrise.slice(11, 16) : "--"}
          </div>
          <div>
            <Sunset size={12} color="#f97316" /> {weather.sunset ? weather.sunset.slice(11, 16) : "--"}
          </div>
        </div>
      </div>
    </div>
  );
};

export default WeatherModule;
