"use client";
import React, { useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { type Product } from "./demo-catalog";
import { formatMad, isValidMoroccanPhone } from "./format";
import { useMt } from "./mt-shell";

function getCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function MtProduct({ product, b, pixelId, tiktokPixelId }: { product: Product; b: string; pixelId?: string; tiktokPixelId?: string }) {
  const { add } = useMt();
  const demo = !!product.demo;
  const [variantId, setVariantId] = useState(product.variants[0]?.id ?? "");
  const [img, setImg] = useState(0);
  const [qty, setQty] = useState(1);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [orderRef, setOrderRef] = useState("");

  const variant = product.variants.find((v) => v.id === variantId) || product.variants[0];
  const addToCart = () => { if (variant) add({ product, variantId: variant.id, variantLabel: variant.label, qty }); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (demo) { setFormError("Ce produit est une démonstration : la commande n'est pas disponible."); return; }
    if (!fullName.trim() || !address.trim()) { setFormError("Veuillez renseigner votre nom complet et votre adresse."); return; }
    if (city.trim().length < 2) { setFormError("Veuillez écrire votre ville."); return; }
    if (!isValidMoroccanPhone(phone)) { setFormError("Veuillez saisir un numéro marocain valide (ex: 06 12 34 56 78)."); return; }
    setFormError(""); setBusy(true);
    try {
      const qs = new URLSearchParams(window.location.search);
      const tracking: Record<string, string> = {};
      for (const k of ["gclid", "gbraid", "wbraid", "utm_source", "utm_campaign", "hz_adset", "hz_ad"]) { const v = qs.get(k); if (v) tracking[k] = v.slice(0, 200); }
      const cr = (qs.get("cr") || "").toUpperCase();
      const res = await fetch("/api/public/orders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: fullName.trim(), customer_phone: phone.trim(), customer_city: city.trim(), customer_address: address.trim(),
          quantity: qty, product_id: product.id, product_slug: product.slug, wa_consent: true,
          variants: product.groupName && variant ? [{ [product.groupName]: variant.label }] : undefined,
          meta_pixel_id: pixelId ?? null, meta_fbp: getCookie("_fbp"), meta_fbc: getCookie("_fbc"),
          tiktok_pixel_id: tiktokPixelId ?? null, tiktok_ttp: getCookie("_ttp"), tiktok_ttclid: qs.get("ttclid"),
          creative_code: /^[A-Z0-9_-]{1,20}$/.test(cr) ? cr : null,
          ...(Object.keys(tracking).length ? { tracking } : {}),
        }),
      });
      const data = await res.json() as { success: boolean; orderNumber?: string; isDuplicate?: boolean; blocked?: boolean; errors?: Record<string, string>; error?: string };
      if (!data.success) { setFormError(Object.values(data.errors ?? {})[0] || data.error || "Erreur, veuillez réessayer."); return; }
      setOrderRef(data.orderNumber ?? "");
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (!data.blocked) {
        const w = window as unknown as { fbq?: (...a: unknown[]) => void };
        const total = product.priceMad * qty;
        w.fbq?.("track", "Lead", { value: total, currency: "MAD", content_name: product.name }, { eventID: `lead_${data.orderNumber ?? ""}` });
        if (!data.isDuplicate) w.fbq?.("track", "Purchase", { value: total, currency: "MAD", content_name: product.name, content_ids: [product.id], content_type: "product" }, { eventID: `purchase_${data.orderNumber ?? ""}` });
      }
    } catch { setFormError("Erreur réseau, veuillez réessayer."); } finally { setBusy(false); }
  };

  if (orderRef) {
    return (
      <section className="max-w-lg mx-auto px-4 py-16 text-center">
        <div className="w-12 h-12 bg-[#2E6F4E] text-white flex items-center justify-center mx-auto mb-5"><Check className="w-6 h-6" /></div>
        <h1 className="font-serif-display text-3xl font-semibold mb-2">Commande enregistrée</h1>
        <p className="text-sm text-[#6B6860] mb-6">Merci {fullName}. Notre équipe vous appellera pour confirmer votre commande. Référence : <strong>{orderRef}</strong>.</p>
        <Link href={b || "/"} className="bg-[#141414] text-white px-6 py-3 text-xs uppercase tracking-[0.14em]">Retour à l&apos;accueil</Link>
      </section>
    );
  }

  return (
    <section className="max-w-7xl mx-auto px-4 py-8 pb-24 lg:pb-12">
      <div className="grid lg:grid-cols-2 gap-8 lg:gap-12">
        <div className="space-y-3">
          <div className="aspect-square bg-white border border-[#E4DFD5] overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={product.images[img] || product.images[0]} alt={product.name} className="w-full h-full object-cover" />
          </div>
          {product.images.length > 1 && (
            <div className="flex gap-2">
              {product.images.map((im, i) => (
                <button key={im} onClick={() => setImg(i)} className={`w-16 h-16 border ${img === i ? "border-[#141414]" : "border-[#E4DFD5]"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={im} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold mb-2">{product.name}</h1>
          <p className="text-sm text-[#6B6860] mb-4">{product.subtitle}</p>
          <p className="text-2xl font-bold mb-6">{formatMad(product.priceMad)}</p>
          {product.variants.length > 0 && (
            <div className="mb-5">
              <p className="text-xs uppercase tracking-[0.12em] font-medium mb-2">Variante</p>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((v) => (
                  <button key={v.id} onClick={() => { setVariantId(v.id); const i = product.images.indexOf(v.image); if (i >= 0) setImg(i); }} className={`px-3 py-2 border text-xs flex items-center gap-2 ${variantId === v.id ? "border-[#141414] bg-white" : "border-[#E4DFD5]"}`}>
                    <span className="w-3 h-3 border border-[#E4DFD5]" style={{ backgroundColor: v.colorHex }} />{v.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <form id="cod-form" onSubmit={submit} className="bg-white border border-[#141414] p-5 space-y-4">
            <h2 className="text-xs uppercase tracking-[0.14em] font-semibold border-b border-[#E4DFD5] pb-3">Commander — Paiement à la livraison</h2>
            {demo && <p className="text-xs text-[#6B6860] bg-[#F5F3EE] border border-[#E4DFD5] p-2">Produit de démonstration : commande indisponible pour le moment.</p>}
            {formError && <p className="text-xs text-red-700 bg-red-50 border border-red-200 p-2">{formError}</p>}
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full border border-[#E4DFD5] px-3 py-2.5 text-sm" placeholder="Nom complet *" />
            <input required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full border border-[#E4DFD5] px-3 py-2.5 text-sm" placeholder="Téléphone marocain (06 XX XX XX XX) *" />
            <input required value={city} onChange={(e) => setCity(e.target.value)} className="w-full border border-[#E4DFD5] px-3 py-2.5 text-sm" placeholder="Ville *" autoComplete="address-level2" />
            <input required value={address} onChange={(e) => setAddress(e.target.value)} className="w-full border border-[#E4DFD5] px-3 py-2.5 text-sm" placeholder="Adresse de livraison *" />
            <div className="flex items-center justify-between text-sm">
              <span>Quantité</span>
              <div className="flex items-center border border-[#E4DFD5]">
                <button type="button" onClick={() => setQty(Math.max(1, qty - 1))} className="px-3 py-1">-</button>
                <span className="px-3 py-1 font-medium">{qty}</span>
                <button type="button" onClick={() => setQty(Math.min(10, qty + 1))} className="px-3 py-1">+</button>
              </div>
            </div>
            <div className="flex justify-between font-semibold text-base border-t border-[#E4DFD5] pt-3">
              <span>Total COD</span><span>{formatMad(product.priceMad * qty)}</span>
            </div>
            <button type="submit" disabled={busy || demo} className="w-full bg-[#141414] text-white py-3.5 text-xs font-semibold uppercase tracking-[0.14em] disabled:opacity-50">{demo ? "Bientôt disponible" : busy ? "Envoi…" : "Confirmer la commande"}</button>
            <button type="button" onClick={addToCart} className="w-full border border-[#141414] py-2.5 text-xs uppercase tracking-[0.12em]">Ajouter au panier</button>
          </form>
          {(Object.keys(product.specs).length > 0 || (product.bullets?.length ?? 0) > 0) && (
            <div className="mt-8 border-t border-[#E4DFD5] pt-5">
              <h3 className="text-xs uppercase tracking-[0.14em] font-semibold mb-3">Caractéristiques{demo ? " (Démo)" : ""}</h3>
              <dl className="divide-y divide-[#E4DFD5] text-sm">
                {Object.entries(product.specs).map(([k, v]) => (
                  <div key={k} className="flex justify-between py-2"><dt className="text-[#6B6860]">{k}</dt><dd className="font-medium text-right">{v}</dd></div>
                ))}
                {(product.bullets ?? []).map((x, i) => <div key={i} className="py-2">{x}</div>)}
              </dl>
            </div>
          )}
        </div>
      </div>
      <div className="fixed bottom-0 inset-x-0 bg-white border-t border-[#E4DFD5] p-3 lg:hidden z-30">
        <a href="#cod-form" className="block w-full bg-[#141414] text-white text-center py-3.5 text-xs font-semibold uppercase tracking-[0.14em]">Commander maintenant · {formatMad(product.priceMad * qty)}</a>
      </div>
    </section>
  );
}
