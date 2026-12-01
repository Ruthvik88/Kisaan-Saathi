import React from "react";

/**
 * WeatherIcon: WMO weather-code KIND (clear, partly_cloudy, cloudy, fog,
 * drizzle, rain, snow, thunderstorm) -> inline SVG. Shared by WeatherScreen
 * and the home Today card. Backend supplies `kind` + localized label.
 */
export default function WeatherIcon({ kind }) {
  const cls = "w-10 h-10";
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" };
  const cloud = "M18.5 10.5a5 5 0 0 0-9.7-1.7A4 4 0 0 0 7.5 16.5h11a3 3 0 0 0-.5-6z";
  switch (kind) {
    case "clear":
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      );
    case "partly_cloudy":
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <path d="M12 4v1.5M5.6 5.6l1.1 1.1M4 11H2.5M18.5 5.6l-1.1 1.1" />
          <circle cx="9" cy="8" r="2.6" />
          <path d={cloud} />
        </svg>
      );
    case "fog":
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <path d={cloud} />
          <path d="M7 19h10M8.5 21.5h7" />
        </svg>
      );
    case "drizzle":
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <path d={cloud} />
          <path d="M9 18.5v1.5M12.5 18.5v1.5M16 18.5v1.5" strokeDasharray="1 2" />
        </svg>
      );
    case "rain":
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <path d={cloud} />
          <path d="M8.5 18l-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5" />
        </svg>
      );
    case "snow":
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <path d={cloud} />
          <path d="M9 19.5h.01M12.5 19.5h.01M16 19.5h.01" strokeWidth="2.6" />
        </svg>
      );
    case "thunderstorm":
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <path d={cloud} />
          <path d="M12.5 15.5L10 20h2.5L11.5 23l4-5.5h-2.5l1.5-2z" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return (
        <svg className={cls} viewBox="0 0 24 24" {...stroke}>
          <path d={cloud} />
        </svg>
      );
  }
}
