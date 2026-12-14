"use client";

import * as React from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair, Radio } from "lucide-react";
import { formatLocationFreshness } from "@/lib/domain/tracking";

interface LiveDeliveryMapProps {
  lat: number;
  lng: number;
  heading?: number | null;
  updatedAt: string;
  courierFirstName: string;
}

function buildCourierMarkerIcon(heading?: number | null): L.DivIcon {
  const rotation =
    typeof heading === "number" && Number.isFinite(heading)
      ? Math.round(heading)
      : 0;

  return L.divIcon({
    className: "delis-courier-marker",
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `
      <div style="
        width: 44px;
        height: 44px;
        border-radius: 9999px;
        background: var(--brand-primary, #ecb90b);
        border: 3px solid #ffffff;
        box-shadow: 0 6px 16px rgba(0,0,0,0.28);
        display: flex;
        align-items: center;
        justify-content: center;
        transform: rotate(${rotation}deg);
      ">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111827" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="18.5" cy="17.5" r="3.5" />
          <circle cx="5.5" cy="17.5" r="3.5" />
          <circle cx="15" cy="5" r="1" />
          <path d="M12 17.5V14l-3-3 4-3 2 3h2" />
        </svg>
      </div>
    `,
  });
}

export function LiveDeliveryMap({
  lat,
  lng,
  heading,
  updatedAt,
  courierFirstName,
}: LiveDeliveryMapProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<L.Map | null>(null);
  const markerRef = React.useRef<L.Marker | null>(null);
  const autoFollowRef = React.useRef<boolean>(true);
  const [autoFollow, setAutoFollow] = React.useState(true);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  // Initialize Leaflet map once
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [lat, lng],
      zoom: 16,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([lat, lng], {
      icon: buildCourierMarkerIcon(heading),
      title: `Entregador ${courierFirstName}`,
    }).addTo(map);

    map.on("dragstart", () => {
      autoFollowRef.current = false;
      setAutoFollow(false);
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Smooth marker & map updates
  React.useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    marker.setLatLng([lat, lng]);
    marker.setIcon(buildCourierMarkerIcon(heading));

    if (autoFollowRef.current) {
      map.panTo([lat, lng], { animate: true });
    }
  }, [lat, lng, heading]);

  const handleRecenter = () => {
    autoFollowRef.current = true;
    setAutoFollow(true);
    mapRef.current?.setView([lat, lng], 16, { animate: true });
  };

  const freshness = formatLocationFreshness(updatedAt, nowMs);

  return (
    <div className="space-y-2">
      <div className="isolate relative z-0 overflow-hidden rounded-xl border border-black/10 bg-gray-100 shadow-xs">
        <div
          ref={containerRef}
          className="h-64 w-full"
          aria-label="Mapa ao vivo com a localização do entregador"
        />

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-[400] flex items-center justify-between gap-2">
          <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-gray-800 shadow-sm backdrop-blur-xs">
            <Radio
              className={`h-3.5 w-3.5 ${
                freshness.isStale
                  ? "text-amber-500"
                  : "animate-pulse text-emerald-600"
              }`}
            />
            {freshness.label}
          </span>

          <button
            type="button"
            onClick={handleRecenter}
            className={`pointer-events-auto inline-flex min-h-[34px] items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-sm transition cursor-pointer ${
              autoFollow
                ? "bg-gray-900 text-white"
                : "bg-white/95 text-gray-800 hover:bg-white"
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            Centralizar no entregador
          </button>
        </div>
      </div>

      {freshness.isStale ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          O sinal de GPS do entregador está sem atualização recente. A posição
          será atualizada automaticamente assim que o sinal retornar.
        </p>
      ) : null}
    </div>
  );
}
