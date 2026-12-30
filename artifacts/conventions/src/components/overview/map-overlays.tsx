import { useEffect } from "react";
import type { PopupEvent } from "leaflet";
import { useMap } from "react-leaflet";

// Leaflet déplace normalement la carte pour dégager une popup. Les limites
// régionales empêchent parfois ce déplacement. Ajuster uniquement la fenêtre.
export function MapOverlays() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    const margin = 8;
    let frame = 0;
    const offsets = new WeakMap<HTMLElement, { x: number; y: number }>();

    // React remplit le contenu après popupopen. Réajuster à sa taille finale.
    let popup: HTMLElement | undefined;
    const observer = new ResizeObserver(() => schedule());
    function open(event: PopupEvent) {
      observer.disconnect();
      popup = event.popup.getElement();
      if (popup) observer.observe(popup);
      schedule();
    }
    function close() {
      observer.disconnect();
      popup = undefined;
      schedule();
    }

    function align() {
      frame = 0;
      const area = container.getBoundingClientRect();
      const box = popup ?? container.querySelector<HTMLElement>(".overview-territory-tooltip");
      if (!box || !box.offsetWidth) return;
      const rect = box.getBoundingClientRect();
      const prior = offsets.get(box) ?? { x: 0, y: 0 };
      const left = rect.left - area.left - prior.x;
      const top = rect.top - area.top - prior.y;
      const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
      const x = Math.round(clamp(left, margin, area.width - rect.width - margin) - left);
      const minTop = popup && left + x < 52 ? 84 : margin;
      const y = Math.round(clamp(top, minTop, area.height - rect.height - margin) - top);
      box.style.translate = x + "px " + y + "px";
      box.classList.toggle("overview-shifted", x !== 0 || y !== 0);
      offsets.set(box, { x, y });
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(align);
    }
    function resize() {
      container.style.setProperty("--map-width", map.getSize().x + "px");
      schedule();
    }
    const events = "tooltipopen mousemove move zoomend";
    map.on("popupopen", open);
    map.on("popupclose", close);
    map.on(events, schedule);
    map.on("resize", resize);
    resize();
    return () => {
      observer.disconnect();
      map.off("popupopen", open);
      map.off("popupclose", close);
      map.off(events, schedule);
      map.off("resize", resize);
      cancelAnimationFrame(frame);
      container.style.removeProperty("--map-width");
    };
  }, [map]);
  return null;
}
