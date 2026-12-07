/** Geometría de la zona de entrega a pie. Funciones puras, sin dependencias de servidor. */

export type LatLng = { lat: number; lng: number };

const EARTH_RADIUS_METERS = 6_371_000;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Distancia en línea recta entre dos puntos WGS84, con la fórmula de Haversine. */
export function distanceMeters(from: LatLng, to: LatLng): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(from.lat + dLat);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function withinDeliveryZone(point: LatLng, center: LatLng, radiusMeters: number): boolean {
  return distanceMeters(point, center) <= radiusMeters;
}

export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}
