import assert from "node:assert/strict";
import test from "node:test";
import { ACCESS_ACTIONS, maskIp } from "./access.ts";

test("la IP se enmascara para el dashboard", () => {
  assert.equal(maskIp("189.203.45.67"), "189.203.x.x");
  assert.equal(maskIp("2806:103e:1234:5678:9abc:def0:1234:5678"), "2806:103e:…");
});

test("sin IP no se inventa un valor", () => {
  assert.equal(maskIp(null), null);
  assert.equal(maskIp(""), null);
  assert.equal(maskIp("  "), null);
});

test("los eventos de acceso tienen retención y dashboard", () => {
  assert.deepEqual([...ACCESS_ACTIONS], [
    "auth.login",
    "auth.logout",
    "auth.login.failed",
    "auth.session.expired",
    "auth.sessions.revoked",
    "access.ip.view",
  ]);
});
