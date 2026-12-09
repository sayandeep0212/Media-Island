import React from "react";

interface WeatherVisualProps {
  code?: number;
  windKph?: number;
  isDay?: boolean;
  size?: number;
  animated?: boolean;
}

export function isRainCode(code = 0): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
}

export function isSnowCode(code = 0): boolean {
  return (code >= 71 && code <= 77) || code === 85 || code === 86;
}

export function isCloudyCode(code = 0): boolean {
  return code === 2 || code === 3 || code === 45 || code === 48;
}

export const WeatherVisual: React.FC<WeatherVisualProps> = ({
  code = 0,
  windKph = 0,
  isDay = true,
  size = 34,
  animated = true,
}) => {
  const rain = isRainCode(code);
  const snow = isSnowCode(code);
  const cloudy = isCloudyCode(code);
  const thunder = code >= 95;
  const windy = windKph >= 15;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      style={{ display: "block", flexShrink: 0, overflow: "visible" }}
    >
      <defs>
        <radialGradient id="wSunGrad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#f59e0b" />
        </radialGradient>
        <linearGradient id="wMoonGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="100%" stopColor="#93c5fd" />
        </linearGradient>
        <linearGradient id="wCloudGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={rain ? "#94a3b8" : "#f1f5f9"} />
          <stop offset="100%" stopColor={rain ? "#475569" : "#94a3b8"} />
        </linearGradient>
      </defs>

      {/* DAY SUN */}
      {isDay && !rain && !snow && code !== 3 && (
        <g style={{ transformOrigin: "22px 21px" }}>
          <g className={animated ? "w-sun-spin" : undefined} style={{ transformOrigin: "22px 21px" }}>
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <line
                key={deg}
                x1="22"
                y1="6"
                x2="22"
                y2="10.5"
                stroke="#fbbf24"
                strokeWidth="2.4"
                strokeLinecap="round"
                transform={`rotate(${deg} 22 21)`}
              />
            ))}
          </g>
          <circle cx="22" cy="21" r="8.2" fill="url(#wSunGrad)" />
        </g>
      )}

      {/* NIGHT MOON + STARS */}
      {!isDay && !rain && !snow && code !== 3 && (
        <g>
          <path
            d="M27.5 11.5C22.4 11.5 18.2 15.7 18.2 20.8C18.2 25.9 22.4 30.1 27.5 30.1C29.4 30.1 31.1 29.5 32.5 28.6C28.3 28.1 25 24.6 25 20.3C25 16.4 27.7 13.1 31.3 12.1C30.1 11.7 28.8 11.5 27.5 11.5Z"
            fill="url(#wMoonGrad)"
          />
          <circle cx="13" cy="13" r="1.4" fill="#fde68a" className={animated ? "w-star" : undefined} />
          <circle cx="35" cy="14" r="1.2" fill="#e0f2fe" className={animated ? "w-star" : undefined} />
          <circle cx="15" cy="27" r="1" fill="#bae6fd" className={animated ? "w-star" : undefined} />
        </g>
      )}

      {/* CLOUD (for cloudy, rain, snow, overcast, thunderstorm) */}
      {(cloudy || rain || snow || thunder) && (
        <path
          d="M15 31H34C37.3 31 40 28.4 40 25.2C40 22.3 37.8 19.9 35 19.5C34.2 15.2 30.4 12 25.9 12C21.1 12 17.2 15.6 16.7 20.3C13.5 20.6 11 23.2 11 26.4C11 29 12.8 31 15 31Z"
          fill="url(#wCloudGrad)"
          opacity={cloudy && code === 2 ? 0.92 : 0.98}
        />
      )}

      {/* ANIMATED RAIN DROPS */}
      {rain && (
        <g>
          <line x1="17" y1="33" x2="15" y2="39" stroke="#38bdf8" strokeWidth="2.3" strokeLinecap="round" className={animated ? "w-rain-1" : undefined} />
          <line x1="24" y1="33" x2="22" y2="40" stroke="#60a5fa" strokeWidth="2.3" strokeLinecap="round" className={animated ? "w-rain-2" : undefined} />
          <line x1="31" y1="33" x2="29" y2="39" stroke="#38bdf8" strokeWidth="2.3" strokeLinecap="round" className={animated ? "w-rain-3" : undefined} />
          {thunder && (
            <polygon points="25,26 21,34 25,34 23,41 30,31 26,31" fill="#facc15" />
          )}
        </g>
      )}

      {/* SNOW FLAKES */}
      {snow && (
        <g>
          <circle cx="17" cy="36" r="1.8" fill="#e2e8f0" className={animated ? "w-rain-1" : undefined} />
          <circle cx="24" cy="38" r="1.8" fill="#f8fafc" className={animated ? "w-rain-2" : undefined} />
          <circle cx="31" cy="35" r="1.8" fill="#e2e8f0" className={animated ? "w-rain-3" : undefined} />
        </g>
      )}

      {/* BLOWING WIND GUSTS (when wind is active or windy condition) */}
      {(windy || (!rain && !snow && code >= 45 && code <= 48)) && (
        <g className={animated ? "w-wind" : undefined}>
          <path
            d="M8 36H27C29 36 30.5 34.6 30.5 33C30.5 31.4 29 30.2 27.3 30.2"
            stroke="#7dd3fc"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M12 41H34C36.2 41 37.8 39.6 37.8 38C37.8 36.4 36.2 35.2 34.4 35.2"
            stroke="#38bdf8"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.85"
          />
        </g>
      )}
    </svg>
  );
};
