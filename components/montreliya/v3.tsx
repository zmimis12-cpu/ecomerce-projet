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
      d: { name: string; phone: string; city: string; address: string }, p: P, qty: number, done: () => void, failMsg?: string,
    ) => {
      const err = document.getElementById("cod-error");
      const show = (m: string) => { if (err) { err.textContent = m; err.classList.remove("hidden"); } };
      if (!p.orderable) return show("Les commandes ouvrent très bientôt. Merci de ta visite !");
      if (failMsg) return show(failMsg);
      const btn = document.getElementById("cod-submit") as HTMLButtonElement | null;
      if (btn) btn.disabled = true;
      try {
        const r = await fetch("/api/public/orders", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customer_name: d.name, customer_phone: d.phone, customer_city: d.city, customer_address: d.address, quantity: qty, product_id: p.id, product_slug: p.slug ?? p.id, wa_consent: true }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.success === false) show(j.error || "Une erreur est survenue, réessaie dans un instant.");
        else done();
      } catch { show("Connexion impossible, réessaie dans un instant."); }
      if (btn) btn.disabled = false;
    };
    initMt(MT_PRODUCTS);
  }, [initialHash]);
  return <div className={MT_BODY_CLASS} dangerouslySetInnerHTML={{ __html: MT_HTML }} />;
}
