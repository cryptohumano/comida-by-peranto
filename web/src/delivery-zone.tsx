import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import L from "leaflet";
import { distanceMeters, formatDistance, type LatLng } from "../../src/domain/coverage.ts";
import { api } from "./api";
import { useShop } from "./shop";

type Coverage = {
  center: LatLng;
  radiusMeters: number;
  uberEatsUrl: string;
  orderUrl: string;
  preview: boolean;
};

type Check =
  | { kind: "idle" }
  | { kind: "locating" }
  | { kind: "done"; inside: boolean; point: LatLng; distance: number; accuracy: number }
  | { kind: "error"; message: string };

/** Bloque del QR de la colonia: comprueba la zona de entrega a pie y ofrece la salida correcta. */
export function DeliveryZoneCheck() {
  const { shop } = useShop();
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [check, setCheck] = useState<Check>({ kind: "idle" });
  const mapNode = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    api<{ coverage: Coverage | null }>("/api/public/coverage")
      .then((data) => {
        if (active) setCoverage(data.coverage);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!coverage || check.kind !== "done" || !mapNode.current) return;
    const map = L.map(mapNode.current, { scrollWheelZoom: false }).setView(
      [coverage.center.lat, coverage.center.lng],
      15,
    );
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);
    const zone = L.circle([coverage.center.lat, coverage.center.lng], {
      radius: coverage.radiusMeters,
      color: "#134e3f",
      weight: 2,
      fillColor: "#134e3f",
      fillOpacity: 0.08,
    }).addTo(map);
    // Leaflet resuelve los iconos por defecto con rutas relativas al CSS y el
    // bundler no las copia: se ve una imagen rota. Usamos un marcador propio.
    const shopIcon = L.divIcon({
      className: "",
      html: '<span style="display:block;width:18px;height:18px;border-radius:9999px;background:#134e3f;border:3px solid #f6f1e6;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    L.marker([coverage.center.lat, coverage.center.lng], { icon: shopIcon }).addTo(map).bindPopup(shop.name);
    const point = L.latLng(check.point.lat, check.point.lng);
    const markerColor = check.inside ? "#059669" : "#be3a3a";
    L.circleMarker(point, {
      radius: 7,
      color: markerColor,
      fillColor: markerColor,
      fillOpacity: 1,
    })
      .addTo(map)
      .bindPopup("Tu ubicación");
    map.fitBounds(zone.getBounds().extend(point), { padding: [24, 24] });
    const sizeTimer = window.setTimeout(() => map.invalidateSize(), 0);
    return () => {
      window.clearTimeout(sizeTimer);
      map.remove();
    };
  }, [coverage, check, shop.name]);

  if (!coverage) return null;

  function locate() {
    if (!coverage) return;
    if (!navigator.geolocation) {
      setCheck({ kind: "error", message: "Este dispositivo no comparte su ubicación." });
      return;
    }
    setCheck({ kind: "locating" });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        const distance = distanceMeters(point, coverage.center);
        setCheck({
          kind: "done",
          inside: distance <= coverage.radiusMeters,
          point,
          distance,
          accuracy: Math.round(position.coords.accuracy),
        });
      },
      (error) => {
        setCheck({
          kind: "error",
          message:
            error.code === error.PERMISSION_DENIED
              ? "No permitiste la ubicación. Puedes pedir para recoger o escribirnos."
              : "No pudimos ubicarte. Revisa tu señal o pide para recoger.",
        });
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  }

  function whatsappHref(base: string, message: string) {
    try {
      const url = new URL(base);
      url.searchParams.set("text", message);
      return url.toString();
    } catch {
      return base;
    }
  }

  const inside = check.kind === "done" ? check.inside : false;
  const whatsappMessage =
    check.kind === "done"
      ? `Hola, quiero pedir entrega a pie. La página me ubica a ${formatDistance(check.distance)} del puesto (${
          check.inside ? "dentro" : "fuera"
        } de la zona). Comparto mi ubicación y dirección exacta: `
      : "";
  const whatsappUrl =
    coverage.orderUrl && !coverage.preview ? whatsappHref(coverage.orderUrl, whatsappMessage) : null;
  const uberEatsUrl = coverage.uberEatsUrl && !coverage.preview ? coverage.uberEatsUrl : null;

  return (
    <section className="rounded-[2rem] border border-line bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs tracking-[0.14em] text-copper uppercase">Entrega a pie</p>
        {coverage.preview ? (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-900">Modo ensayo</span>
        ) : null}
      </div>
      <h2 className="type-h2 mt-1 text-pine">¿Estás en nuestra zona?</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink/75">
        Llevamos personalmente hasta {formatDistance(coverage.radiusMeters)} a la redonda del puesto. Si estás más
        lejos, pide por Uber Eats o para recoger.
      </p>

      {check.kind === "idle" || check.kind === "locating" || check.kind === "error" ? (
        <button
          type="button"
          className="mt-4 rounded-xl bg-pine px-4 py-2 text-sm text-white disabled:opacity-60"
          disabled={check.kind === "locating"}
          onClick={locate}
        >
          {check.kind === "locating" ? "Buscando tu ubicación…" : "Comprobar mi zona"}
        </button>
      ) : null}

      {check.kind === "error" ? <p role="alert" className="mt-3 text-sm text-brick">{check.message}</p> : null}

      {check.kind === "done" ? (
        <div className="mt-4 space-y-3">
          <p className={check.inside ? "text-sm text-moss" : "text-sm text-brick"}>
            {check.inside
              ? `¡Sí! Estás a ${formatDistance(check.distance)} del puesto, te llevamos.`
              : `Estás a ${formatDistance(check.distance)} del puesto: fuera de la zona a pie.`}
            <span className="text-ink/60"> Precisión ±{formatDistance(check.accuracy)}.</span>
          </p>
          {check.distance > coverage.radiusMeters - check.accuracy &&
          check.distance < coverage.radiusMeters + check.accuracy ? (
            <p className="text-xs text-ink/60">Estás cerca del límite: escríbenos igual y lo vemos.</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {inside ? (
              <>
                <Link to="/pedir" className="rounded-xl bg-pine px-4 py-2 text-sm text-white">
                  Pedir en línea
                </Link>
                {whatsappUrl ? (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl border border-pine px-4 py-2 text-sm font-semibold text-pine"
                  >
                    Pedir por WhatsApp
                  </a>
                ) : null}
              </>
            ) : (
              <>
                {uberEatsUrl ? (
                  <a
                    href={uberEatsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl bg-pine px-4 py-2 text-sm text-white"
                  >
                    Pedir por Uber Eats
                  </a>
                ) : null}
                <Link to="/pedir" className="rounded-xl border border-pine px-4 py-2 text-sm font-semibold text-pine">
                  Pedir para recoger
                </Link>
              </>
            )}
          </div>
          <p className="text-xs leading-relaxed text-ink/55">
            La zona se valida otra vez al confirmar el pedido. Si la dirección no coincide con la ubicación compartida,
            el equipo puede cancelarlo.
          </p>
          {coverage.preview ? (
            <p className="text-xs text-amber-900">
              Modo ensayo: el pedido en línea sí se valida. Los enlaces de WhatsApp y Uber Eats se activan al
              configurarlos.
            </p>
          ) : null}
          <div ref={mapNode} className="h-56 w-full overflow-hidden rounded-2xl border border-line" />
          <button type="button" className="text-xs text-pine underline" onClick={locate}>
            Comprobar de nuevo
          </button>
        </div>
      ) : (
        <p className="mt-3 text-xs text-ink/60">
          Solo usamos tu ubicación en este momento para decidir si te llevamos a pie. No la guardamos.
        </p>
      )}
    </section>
  );
}
