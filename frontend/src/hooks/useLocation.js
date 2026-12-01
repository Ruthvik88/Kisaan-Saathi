import { useState, useCallback, useMemo } from "react";

const STORAGE_KEY = "ks_location";
const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";

export function readSavedLocation() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const loc = JSON.parse(raw);
    if (typeof loc?.lat !== "number" || typeof loc?.lon !== "number") return null;
    if (loc.lat < -90 || loc.lat > 90 || loc.lon < -180 || loc.lon > 180) return null;
    return { lat: loc.lat, lon: loc.lon, name: loc.name || "" };
  } catch {
    return null;
  }
}

export function saveLocation(loc) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // storage full/blocked — location just won't persist
  }
}

export function clearSavedLocation() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * useLocation: saved farmer location + geolocation + place search.
 * Geolocation is ONLY called from requestCurrent() (a user tap), never on load.
 * t: the useLang() translate function (error text follows the live language).
 */
export default function useLocation(t) {
  const tr = useMemo(() => (typeof t === "function" ? t : () => "error"), [t]);
  const [location, setLocationState] = useState(() => readSavedLocation());
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState([]);
  const [error, setError] = useState("");

  const save = useCallback((loc) => {
    if (loc) saveLocation(loc);
    else clearSavedLocation();
    setLocationState(loc);
    setError("");
    setResults([]);
  }, []);

  const requestCurrent = useCallback(() => {
    setError("");
    if (!("geolocation" in navigator)) {
      setError(tr("weather.geoUnsupported"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        save({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          name: "",
        });
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) setError(tr("weather.geoDenied"));
        else if (err.code === 3) setError(tr("weather.geoTimeout"));
        else setError(tr("weather.geoTimeout"));
      },
      { timeout: 10000, maximumAge: 600000 }
    );
  }, [save, tr]);

  const search = useCallback(async (query) => {
    setError("");
    setResults([]);
    const q = (query || "").trim();
    if (q.length < 2) return;
    setSearching(true);
    try {
      const url = `${GEOCODE_URL}?name=${encodeURIComponent(q)}&count=5&countryCode=IN&language=en&format=json`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`geocode ${resp.status}`);
      const body = await resp.json();
      const list = Array.isArray(body.results) ? body.results : [];
      setResults(list.map((r) => ({
        name: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
        lat: r.latitude,
        lon: r.longitude,
      })));
    } catch {
      setError(tr("common.loadError"));
    } finally {
      setSearching(false);
    }
  }, [tr]);

  return { location, locating, searching, results, error, save, requestCurrent, search, setError };
}
