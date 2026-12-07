import { NavLink } from "react-router-dom";
import type { Actor } from "../session";
import { allowed } from "../session";

const ITEMS = [
  { to: "/tablero", label: "Inicio", permission: "tablero.read" },
  { to: "/pos", label: "Caja", permission: "pos.sell" },
  { to: "/ventas", label: "Ventas", permission: "sales.read" },
  { to: "/operacion", label: "Horno", permission: "inventory.read" },
  { to: "/inventario", label: "Stock", permission: "inventory.read" },
] as const;

export function StaffBottomNav({ actor }: { actor: Actor }) {
  const links: { to: string; label: string }[] = ITEMS.filter((item) => allowed(actor, item.permission));
  if (allowed(actor, "assets.read")) links.push({ to: "/activos", label: "Activos" });
  if (allowed(actor, "reports.profit")) links.push({ to: "/ganancias", label: "Ganancias" });
  if (links.length < 2) return null;

  return (
    <nav
      data-fixed-bar
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-card/95 backdrop-blur md:hidden"
      aria-label="Accesos rápidos"
    >
      {links.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center py-2 text-xs ${
              isActive ? "font-semibold text-pine" : "text-ink/60"
            }`
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
