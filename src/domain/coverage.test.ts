import assert from "node:assert/strict";
import test from "node:test";
import { distanceMeters, formatDistance, withinDeliveryZone } from "./coverage.ts";

test("un grado de latitud mide unos 111 km", () => {
  const distance = distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
  assert.ok(Math.abs(distance - 111_195) < 1, `distance=${distance}`);
});

test("el mismo punto está a cero metros", () => {
  assert.equal(distanceMeters({ lat: 19.43, lng: -99.13 }, { lat: 19.43, lng: -99.13 }), 0);
});

test("la zona respeta el límite del radio", () => {
  const center = { lat: 19.43, lng: -99.13 };
  const cerca = { lat: 19.435, lng: -99.13 }; // ~556 m
  const lejos = { lat: 19.45, lng: -99.13 }; // ~2.2 km
  assert.ok(withinDeliveryZone(cerca, center, 1000));
  assert.ok(!withinDeliveryZone(lejos, center, 1000));
  assert.ok(withinDeliveryZone(lejos, center, 3000));
});

test("la distancia se muestra en metros o kilómetros", () => {
  assert.equal(formatDistance(556), "556 m");
  assert.equal(formatDistance(2230), "2.2 km");
});
