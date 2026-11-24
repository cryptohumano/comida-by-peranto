import { useState } from "react";
import { CatalogBoard } from "./catalog";
import { PageHeader } from "./components";
import { OperacionPage } from "./operacion";
import { allowed, useSession } from "./session";
import { Banner } from "./ui";

/** Catálogo compacto para quien administra; solo lectura vía Operación para el resto. */
export function InventarioPage() {
  const { actor } = useSession();
  const [error, setError] = useState("");
  const canCatalog = allowed(actor, "catalog.manage");

  if (canCatalog) {
    return (
      <div className="pb-16">
        <PageHeader title="Inventario" subtitle="Catálogo y existencias" />
        <Banner error={error} />
        <CatalogBoard onError={setError} compact />
      </div>
    );
  }

  return <OperacionPage stockOnly />;
}
