"use client";
import { useEffect } from "react";
import { MT_HTML, MT_BODY_CLASS } from "@/components/montreliya/v3-markup";
import { MT_PRODUCTS } from "@/components/montreliya/v3-data";
import { initMt } from "@/components/montreliya/v3-script";

type P = { id: string; slug?: string; orderable?: boolean };

/** Boutique MONTRELIYA (design validé v3). Les produits non « orderable » ne créent AUCUNE commande. */
export function MtV3({ initialHash }: { initialHash?: string }) {
  useEffect(() => {
    if (initialHash && !location.hash) history.replaceState(null, "", location.pathname + initialHash);
    (window as unknown as { __mtSubmit: unknown }).__mtSubmit = async (
      d: { name: string; phone: string; city: string; address: string }, p: P & { name?: string }, qty: number, done: () => void, failMsg?: string, total?: number,
    ) => {
      const err = document.getElementById("cod-error");
      const show = (m: string) => { if (err) { err.textContent = m; err.classList.remove("hidden"); } };
      if (!p.orderable) return show("Les commandes ouvrent très bientôt. Merci de ta visite !");
      if (failMsg) return show(failMsg);
      const btn = document.getElementById("cod-submit") as HTMLButtonElement | null;
      if (btn) btn.disabled = true;
      try {
        const ck = (n: string) => document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]*)"))?.[1] ?? null;
        const qs = new URLSearchParams(location.search);
        const cr = (qs.get("cr") || "").toUpperCase();
        const pixelId = (window as unknown as { __stPixelIds?: string }).__stPixelIds ?? null;
        const r = await fetch("/api/public/orders", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customer_name: d.name, customer_phone: d.phone, customer_city: d.city, customer_address: d.address, quantity: qty, product_slug: p.slug ?? p.id, wa_consent: true,
            meta_pixel_id: pixelId, meta_fbp: ck("_fbp"), meta_fbc: ck("_fbc"),
            creative_code: /^[A-Z0-9_-]{1,20}$/.test(cr) ? cr : null,
            tracking: { utm_source: qs.get("utm_source"), utm_campaign: qs.get("utm_campaign"), hz_adset: qs.get("hz_adset"), hz_ad: qs.get("hz_ad") },
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.success === false) show(j.error || "Une erreur est survenue, réessaie dans un instant.");
        else {
          if (!j.blocked) {
            const w = window as unknown as { fbq?: (...a: unknown[]) => void };
            const num = j.orderNumber || "MTR";
            const val = total ?? 0;
            w.fbq?.("track", "Lead", { value: val, currency: "MAD", content_name: p.name }, { eventID: `lead_${num}` });
            if (!j.isDuplicate) w.fbq?.("track", "Purchase", { value: val, currency: "MAD", content_name: p.name, content_ids: [p.id], content_type: "product" }, { eventID: `purchase_${num}` });
          }
          done();
        }
      } catch { show("Connexion impossible, réessaie dans un instant."); }
      if (btn) btn.disabled = false;
    };
    initMt(MT_PRODUCTS);
  }, [initialHash]);
  return <div className={MT_BODY_CLASS} dangerouslySetInnerHTML={{ __html: MT_HTML }} />;
}
