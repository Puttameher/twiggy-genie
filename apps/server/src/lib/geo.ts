import { CITY_CENTRES, ETA_CONFIG, type City } from "@twiggy/shared";

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function resolveUserCoords(user: {
  city: string;
  lat?: number | null;
  lng?: number | null;
}): { lat: number; lng: number } | null {
  if (
    typeof user.lat === "number" &&
    typeof user.lng === "number" &&
    Number.isFinite(user.lat) &&
    Number.isFinite(user.lng)
  ) {
    return { lat: user.lat, lng: user.lng };
  }
  const centre = CITY_CENTRES[user.city as City];
  return centre ?? null;
}

export interface EtaResult {
  etaMinutes: number;
  prepMinutes: number;
  travelMinutes: number;
  distanceKm: number;
}

/**
 * ETA = max(prep_minutes in order) + travelMinutes
 * where travelMinutes = ceil((haversineKm * 1.25 / 25 km/h) * 60) + 5 min handoff.
 * Falls back to documented city centre when user lat/lng are missing.
 */
export function calculateEta(
  prepMinutesList: number[],
  restaurantCoords: { lat: number; lng: number },
  userCoords: { lat: number; lng: number } | null
): EtaResult {
  const prepMinutes = prepMinutesList.length > 0 ? Math.max(...prepMinutesList) : 0;

  if (!userCoords) {
    return {
      etaMinutes: prepMinutes + ETA_CONFIG.defaultTravelMinutesFallback,
      prepMinutes,
      travelMinutes: ETA_CONFIG.defaultTravelMinutesFallback,
      distanceKm: 0
    };
  }

  const straightKm = haversineDistanceKm(
    restaurantCoords.lat,
    restaurantCoords.lng,
    userCoords.lat,
    userCoords.lng
  );
  const roadKm = straightKm * ETA_CONFIG.roadWindingFactor;
  const rideMinutes = Math.ceil((roadKm / ETA_CONFIG.averageSpeedKmh) * 60);
  const travelMinutes = rideMinutes + ETA_CONFIG.handoffBufferMinutes;

  return {
    etaMinutes: prepMinutes + travelMinutes,
    prepMinutes,
    travelMinutes,
    distanceKm: Math.round(straightKm * 100) / 100
  };
}

/**
 * Converts a Date into minutes since midnight in IST (Asia/Kolkata, UTC+5:30).
 */
export function getIstMinutesSinceMidnight(now: Date = new Date()): number {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const normalizedHour = hour === 24 ? 0 : hour;
  return normalizedHour * 60 + minute;
}

function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 24 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Evaluates whether a restaurant is open right now in IST.
 * Handles both same-day ("10:00-23:00") and overnight ("18:00-02:00") windows.
 * A restaurant with isOpenFlag === false is ALWAYS closed regardless of hours.
 */
export function isRestaurantOpenInIst(
  restaurant: { isOpen: boolean; openHours: string },
  now: Date = new Date()
): boolean {
  if (!restaurant.isOpen) return false;
  const parts = restaurant.openHours.split("-");
  if (parts.length !== 2) return false;
  const openMin = parseTimeToMinutes(parts[0]);
  const closeMin = parseTimeToMinutes(parts[1]);
  if (openMin === null || closeMin === null) return false;

  if (openMin === closeMin) return true; // 24h window

  const currentMin = getIstMinutesSinceMidnight(now);
  if (openMin < closeMin) {
    return currentMin >= openMin && currentMin < closeMin;
  }
  // Overnight wrap-around (e.g., 18:00-02:00)
  return currentMin >= openMin || currentMin < closeMin;
}
