export const ROLES = ["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "PEDIDOS", "REPARTIDOR", "AUDITOR", "CLIENTE"] as const;
export const STAFF_ROLES = ["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "PEDIDOS", "REPARTIDOR", "AUDITOR"] as const;
export const READ_ONLY_ROLES = ["AUDITOR"] as const;
export type Role = (typeof ROLES)[number];
export type StaffRole = (typeof STAFF_ROLES)[number];

export const PERMISSIONS = {
  "menu.read": ["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "AUDITOR", "CLIENTE"],
  "tablero.read": ["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "AUDITOR"],
  "inventory.read": ["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "AUDITOR"],
  "inventory.adjust": ["ADMIN", "CONTADOR", "OPERADOR"],
  "pos.read": ["ADMIN", "CAJERO", "AUDITOR"],
  "pos.sell": ["ADMIN", "CAJERO"],
  "pos.void": ["ADMIN", "CONTADOR", "CAJERO"],
  "sales.read": ["ADMIN", "CONTADOR", "CAJERO", "AUDITOR"],
  "sales.external": ["ADMIN", "CONTADOR"],
  "orders.read": ["ADMIN", "CONTADOR", "OPERADOR", "CAJERO", "PEDIDOS", "REPARTIDOR", "AUDITOR"],
  "orders.manage": ["ADMIN", "PEDIDOS"],
  "orders.kitchen": ["ADMIN", "OPERADOR"],
  "orders.deliver": ["ADMIN", "CAJERO", "REPARTIDOR"],
  "orders.collect": ["ADMIN", "CAJERO", "REPARTIDOR"],
  "orders.settings": ["ADMIN", "PEDIDOS"],
  "orders.settings.read": ["ADMIN", "PEDIDOS", "AUDITOR"],
  "shift.manage": ["ADMIN", "CAJERO"],
  "production.run": ["ADMIN", "OPERADOR"],
  "waste.record": ["ADMIN", "OPERADOR"],
  "purchases.manage": ["ADMIN", "CONTADOR"],
  "purchases.read": ["ADMIN", "CONTADOR", "AUDITOR"],
  "catalog.manage": ["ADMIN"],
  "catalog.read": ["ADMIN", "AUDITOR"],
  "ledger.read": ["ADMIN", "CONTADOR", "AUDITOR"],
  "ledger.post": ["ADMIN", "CONTADOR"],
  "reports.profit": ["ADMIN", "CONTADOR", "AUDITOR"],
  "assets.read": ["ADMIN", "CONTADOR", "AUDITOR"],
  "assets.write": ["ADMIN", "CONTADOR"],
  "reports.payback": ["ADMIN", "CONTADOR", "AUDITOR"],
  "users.read": ["ADMIN", "AUDITOR"],
  "users.manage": ["ADMIN"],
  "audit.read": ["ADMIN", "CONTADOR", "AUDITOR"],
} as const;

export type Permission = keyof typeof PERMISSIONS;

const ROLE_SET = new Set<string>(ROLES);

export function isRole(value: string): value is Role {
  return ROLE_SET.has(value);
}

export function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

export function isReadOnlyRole(role: Role): boolean {
  return (READ_ONLY_ROLES as readonly Role[]).includes(role);
}

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function permissionsFor(role: Role): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((permission) =>
    can(role, permission),
  );
}

export function permissionMatrix() {
  return (Object.entries(PERMISSIONS) as [Permission, readonly Role[]][]).map(
    ([permission, roles]) => ({ permission, roles: [...roles] }),
  );
}
