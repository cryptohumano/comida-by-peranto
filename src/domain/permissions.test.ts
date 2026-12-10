import assert from "node:assert/strict";
import test from "node:test";
import {
  PERMISSIONS,
  can,
  isReadOnlyRole,
  isRole,
  isStaffRole,
  permissionMatrix,
  permissionsFor,
  type Permission,
} from "./permissions.ts";

test("auditoría es un rol de personal válido", () => {
  assert.equal(isRole("AUDITOR"), true);
  assert.equal(isStaffRole("AUDITOR"), true);
  assert.equal(isReadOnlyRole("AUDITOR"), true);
  assert.equal(isReadOnlyRole("CONTADOR"), false);
});

test("auditoría puede consultar todas las áreas de lectura", () => {
  const readPermissions: Permission[] = [
    "menu.read",
    "tablero.read",
    "inventory.read",
    "pos.read",
    "sales.read",
    "orders.read",
    "orders.settings.read",
    "purchases.read",
    "catalog.read",
    "ledger.read",
    "reports.profit",
    "assets.read",
    "reports.payback",
    "users.read",
    "audit.read",
  ];
  for (const permission of readPermissions) {
    assert.equal(can("AUDITOR", permission), true, permission);
  }
});

test("auditoría no puede modificar nada", () => {
  const writePermissions: Permission[] = [
    "inventory.adjust",
    "pos.sell",
    "pos.void",
    "sales.external",
    "orders.manage",
    "orders.kitchen",
    "orders.deliver",
    "orders.collect",
    "orders.settings",
    "shift.manage",
    "production.run",
    "waste.record",
    "purchases.manage",
    "catalog.manage",
    "ledger.post",
    "assets.write",
    "users.manage",
  ];
  for (const permission of writePermissions) {
    assert.equal(can("AUDITOR", permission), false, permission);
  }
});

test("la matriz de permisos incluye a auditoría", () => {
  const matrix = permissionMatrix();
  assert.equal(matrix.some((row) => row.roles.includes("AUDITOR")), true);
  assert.deepEqual(
    permissionsFor("AUDITOR").sort(),
    permissionMatrix()
      .filter((row) => row.roles.includes("AUDITOR"))
      .map((row) => row.permission)
      .sort(),
  );
  assert.equal(
    Object.values(PERMISSIONS).some((roles) => (roles as readonly string[]).includes("AUDITOR")),
    true,
  );
});
