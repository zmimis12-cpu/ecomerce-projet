"use client";
import { normalizeOffers, savings, defaultLabel, type Offer } from "@/lib/landing-pages/offers";
import { useState, useTransition, useRef, useEffect } from "react";
import Link from "next/link";
import type { PublicProduct } from "@/lib/public/queries";
import { toInternationalMorocco } from "@/lib/delivery/phone-utils";

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

// Code de la vidéo (créative) qui a amené le client : ?cr=V001 dans le lien pub.
// Gardé en sessionStorage pour survivre à un rechargement de la page.
const CR_RE = /^[A-Za-z0-9_-]{1,20}$/;
function getCreativeCode(): string | null {
  if (typeof window === "undefined") return null;
  const p = new URLSearchParams(window.location.search);
  let c = p.get("cr");
  if (!c) {
    const u = p.get("utm_content");
    if (u && /^V\d+$/i.test(u)) c = u;
  }
  const fromUrl = c && CR_RE.test(c) ? c.toUpperCase() : null;
  try {
    if (fromUrl) { sessionStorage.setItem("hz_cr", fromUrl); return fromUrl; }
    return sessionStorage.getItem("hz_cr");
  } catch {
    return fromUrl;
  }
}

interface Props {
  product: PublicProduct;
  productSlug: string;
  ctaText?: string;
  b1: number; b2: number; b3: number;
  offers?: Offer[];
  cities?: string[];
  variants?: {name:string; options:{label:string; image?:string}[]}[];
  pixelId?: string;
  tiktokPixelId?: string;
  /** Upsells « en même temps » (order bump) : produits à ajouter en 1 clic */
  bumps?: { productId: string; name: string; image: string | null; price: number; oldPrice: number | null; label: string | null }[];
  /** Affiche un champ « العنوان » (facultatif — vide = confirmé par téléphone) */
  askAddress?: boolean;
  /** Rend le champ adresse obligatoire */
  addressRequired?: boolean;
  /** Petite photo du produit sur chaque carte d'offre (1 / 2 / 3 pièces) */
  offerImage?: string | null;
  showTotalBox?: boolean;
  submitText?: string;
  formFrame?: boolean;
  formFrameTitle?: string;
  /** Quantité sous les champs nom / téléphone / ville (true) ou au-dessus (false) */
  offersAfterFields?: boolean;
  /** Apparence « bm » : champs arrondis sans titres, offre en liste déroulante, bouton vert simple (copie LP concurrente) */
  look?: "default" | "bm";
  /** Formulaire bm simplifié : total sur le bouton, contrôle du téléphone, aide ville */
  plus?: boolean;
  /** Numéro WhatsApp de la LP (format 212…) pour la page de remerciement */
  whatsapp?: string;
}

/** Mesure du parcours LP (lu par components/landing/lp-funnel-tracker.tsx). Ne bloque jamais. */
function lpf(t: string, f?: string) {
  try { window.dispatchEvent(new CustomEvent("lpf", { detail: { t, f } })); } catch { /* rien */ }
}

export function OrderFormPublic({ product, productSlug, ctaText = "اطلب الآن", b1, b2, b3, offers: offersProp, cities = FALLBACK_CITIES, variants = [], pixelId, tiktokPixelId, bumps = [], askAddress = false, addressRequired = false, offerImage = null, offersAfterFields = true, showTotalBox = false, submitText = "اطلب الآن", formFrame = true, formFrameTitle = "👇 للطلب عمّر المعلومات ديالك", look = "default", plus = false, whatsapp = "" }: Props) {
  const bm = look === "bm";
  if (bm) formFrame = false;
  const formRef = useRef<HTMLFormElement>(null);
  const [isPending, startTransition] = useTransition();
  useEffect(() => { getCreativeCode(); }, []); // mémorise ?cr= dès l'arrivée
  const [submitted, setSubmitted]    = useState(false);
  const [errors, setErrors]          = useState<Record<string, string>>({});
  const [serverError, setServerError]= useState("");
  // ── Anti-doublon côté page : commande déjà passée sur ce téléphone pour ce produit ──
  const ordKey = `hz_ord_${product.id}`;
  const [done, setDone] = useState<{ n: string; qty: number; city: string; total: number } | null>(null);
  const [prev, setPrev] = useState<{ id: string; n: string; product: string; total: number; label: string; early: boolean } | null>(null);
  const [prevMode, setPrevMode] = useState<"" | "change" | "sent">("");
  const [chg, setChg] = useState({ phone: "", address: "" });
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let saved: { id?: string; t?: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem(ordKey) ?? "null"); } catch { /* navigateur sans stockage */ }
    if (!saved?.id || Date.now() - Number(saved.t ?? 0) > 60 * 86400_000) return;
    fetch(`/api/public/order-status?id=${encodeURIComponent(saved.id)}`).then((r) => r.json()).then((d) => {
      if (d?.active) setPrev({ id: saved!.id!, n: d.n, product: d.product, total: d.total, label: d.label, early: !!d.early });
      else { try { localStorage.removeItem(ordKey); } catch { /* rien */ } }
    }).catch(() => {});
  }, [ordKey]);
  useEffect(() => { if (submitted) setTimeout(() => doneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }, [submitted]);
  function prevAction(action: "change" | "addqty") {
    if (!prev) return;
    fetch("/api/public/order-status", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: prev.id, action, ...chg }) }).catch(() => {});
    setPrevMode("sent");
  }
  // Une sélection de variantes par pièce (index 0 = pièce 1, etc.)
  const [selectedVariants, setSelectedVariants] = useState<Record<string,string>[]>([{}]);
  const [bundle, setBundle]          = useState<number>(() => {
    const list = offersProp?.length ? offersProp : [];
    return (list.find((o) => o.isDefault) ?? list[0])?.qty ?? 1;
  });
  const hasFiredInitiateCheckout = useRef(false);
  const [formState, setForm] = useState({
    customer_name:"", customer_phone:"", customer_city:"",
    customer_address:"سيتم تأكيد العنوان عبر الهاتف", notes:"", website:"",
  });
  const form = formState;

  // InitiateCheckout — se déclenche une seule fois, à la première interaction
  // réelle avec le formulaire (pas au chargement de la page, ça c'est ViewContent).
  function trackInitiateCheckoutOnce() {
    if (hasFiredInitiateCheckout.current) return;
    hasFiredInitiateCheckout.current = true;
    if (typeof window === "undefined") return;
    const w = window as unknown as { fbq?: (...args: unknown[]) => void; ttq?: { track: (...args: unknown[]) => void } };
    w.fbq?.("track", "InitiateCheckout", { value: b1, currency: "MAD", content_name: product.name });
    w.ttq?.track("InitiateCheckout", { value: b1, currency: "MAD", content_id: product.id, content_name: product.name });
  }

  // Offres flexibles configurées sur la landing page (sinon 1/2/3 pièces).
  const unitPrice = b1; // prix d'une pièce
  const offers: Offer[] = offersProp?.length ? offersProp : normalizeOffers([], { price: b1, b1, b2, b3 });
  const [offerId, setOfferId] = useState<string>(() => (offers.find((o) => o.isDefault) ?? offers[0]).id);
  const offer = offers.find((o) => o.id === offerId) ?? offers[0];
  const baseTotal = offer.price;
  const [pickedBumps, setPickedBumps] = useState<string[]>([]);
  const bumpTotal = bumps.filter((b) => pickedBumps.includes(b.productId)).reduce((t, b) => t + b.price, 0);
  const total = baseTotal + bumpTotal;
  // ── Panier abandonné : dès qu'un téléphone valide est tapé, on le garde côté serveur
  // (sans bloquer la page). Si le client n'envoie pas la commande, le call center le rappelle.
  const cartSent = useRef<{ sig: string; n: number }>({ sig: "", n: 0 });
  useEffect(() => {
    if (submitted) return;
    const digits = form.customer_phone.replace(/[\s\-.]/g, "");
    if (!/^(?:\+?212|0)[67]\d{8}$/.test(digits)) return;
    const sig = [digits, form.customer_name.trim(), form.customer_city.trim(), offerId, pickedBumps.join(",")].join("|");
    if (sig === cartSent.current.sig || cartSent.current.n >= 6) return;
    const t = setTimeout(() => {
      cartSent.current = { sig, n: cartSent.current.n + 1 };
      try {
        fetch("/api/public/abandoned", {
          method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
          body: JSON.stringify({
            customer_name: form.customer_name, customer_phone: form.customer_phone, customer_city: form.customer_city,
            customer_address: form.customer_address, website: form.website,
            product_id: product.id, product_slug: productSlug, offer_id: offer.id, quantity: offer.qty,
            bundle_price: baseTotal, total, bumps: pickedBumps, variants: selectedVariants.slice(0, bundle),
            meta_pixel_id: pixelId ?? null, meta_fbp: getCookie("_fbp"), meta_fbc: getCookie("_fbc"),
            tiktok_pixel_id: tiktokPixelId ?? null, tiktok_ttp: getCookie("_ttp"),
            tiktok_ttclid: new URLSearchParams(window.location.search).get("ttclid"),
            creative_code: getCreativeCode(),
            // Google Ads : clic reconnu dans « Sources »
            ...(() => { const q = new URLSearchParams(window.location.search); const o: Record<string, string> = {};
              for (const k of ["gclid", "gbraid", "wbraid", "utm_source", "utm_campaign", "hz_adset", "hz_ad"]) { const v = q.get(k); if (v) o[k] = v.slice(0, 200); }
              return Object.keys(o).length ? { tracking: o } : {}; })(),
          }),
        }).catch(() => {});
      } catch { /* jamais bloquant */ }
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.customer_phone, form.customer_name, form.customer_city, offerId, pickedBumps, submitted]);

  function toggleBump(id: string) {
    trackInitiateCheckoutOnce();
    setPickedBumps((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id]);
  }
  const activeVariants = variants.filter(v => v.options.some(o => o.label.trim()));

  // Pré-remplit chaque pièce avec une couleur différente (pièce 1 = 1re couleur,
  // pièce 2 = 2e…) : le client peut commander sans rien choisir, ou changer
  // (ex : 2 dorés + 2 cuivrés). Les choix déjà faits sont gardés.
  function prefill(qty: number, prev: Record<string, string>[]) {
    const next = prev.slice(0, qty);
    while (next.length < qty) next.push({});
    return next.map((sel, unit) => {
      const out = { ...sel };
      for (const v of activeVariants) {
        const opts = v.options.filter((o) => o.label.trim());
        if (!out[v.name] && opts.length) out[v.name] = opts[unit % opts.length].label;
      }
      return out;
    });
  }
  useEffect(() => {
    if (activeVariants.length) setSelectedVariants((prev) => prefill(bundle, prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function changeOffer(o: Offer) {
    // AddToCart (comme Shopify) : le client choisit une offre (1, 2, 3 pièces…)
    if (typeof window !== "undefined" && o.id !== offerId) {
      const w = window as unknown as { fbq?: (...args: unknown[]) => void; ttq?: { track: (...args: unknown[]) => void } };
      w.fbq?.("track", "AddToCart", { value: o.price, currency: "MAD", content_name: product.name, content_ids: [product.id], content_type: "product", num_items: o.qty });
      w.ttq?.track("AddToCart", { value: o.price, currency: "MAD", content_id: product.id, content_name: product.name, quantity: o.qty });
    }
    setOfferId(o.id);
    const qty = o.qty;
    setBundle(qty);
    setSelectedVariants(prev => prefill(qty, prev));
    setErrors(e => { const n = { ...e }; delete n.variants; return n; });
  }

  function pickVariant(unit: number, name: string, label: string) {
    trackInitiateCheckoutOnce();
    setSelectedVariants(prev => prev.map((sel, i) => i === unit ? { ...sel, [name]: label } : sel));
    setErrors(e => { const n = { ...e }; delete n.variants; return n; });
  }

  function set(key: string, val: string) {
    if (key !== "website") { trackInitiateCheckoutOnce(); lpf("f", key); } // ignore le honeypot anti-bot
    setForm((f) => ({ ...f, [key]: val }));
    setErrors((e) => { const n={...e}; delete n[key]; return n; });
  }

  /** Valeurs tapées AVANT que la page soit active (téléphone lent) : visibles dans les champs mais pas dans l'état React. */
  function domVal(n: string) {
    const el = formRef.current?.elements.namedItem(n) as HTMLInputElement | null;
    return el?.value?.trim() ?? "";
  }
  function withDom<T extends typeof form>(f: T): T {
    const out = { ...f };
    for (const k of ["customer_name", "customer_phone", "customer_city"] as const) if (!out[k].trim() && domVal(k)) out[k] = domVal(k);
    const a = domVal("customer_address"); if (a && (out.customer_address === "سيتم تأكيد العنوان عبر الهاتف" || !out.customer_address.trim())) out.customer_address = a;
    return out;
  }

  // Page devenue active : on récupère ce que le client a déjà tapé, et s'il a déjà cliqué « commander », on envoie.
  useEffect(() => {
    const f = withDom(form);
    if (f.customer_name !== form.customer_name || f.customer_phone !== form.customer_phone || f.customer_city !== form.customer_city || f.customer_address !== form.customer_address) setForm(f);
    const w = window as unknown as { __spReady?: boolean; __spPending?: number };
    w.__spReady = true;
    if (w.__spPending) { w.__spPending = 0; setTimeout(() => formRef.current?.requestSubmit(), 200); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError("");
    const form = withDom(formState);
    // Validate city
    const newErrors: Record<string, string> = {};
    if (!form.customer_name.trim()) newErrors.customer_name = "الاسم مطلوب";
    if (!form.customer_phone.trim()) newErrors.customer_phone = "رقم الهاتف مطلوب";
    else if (plus) { const dg = form.customer_phone.replace(/\D/g, "").replace(/^212/, "0").replace(/^00212/, "0"); if (!/^0[5-7]\d{8}$/.test(dg)) newErrors.customer_phone = "رقم الهاتف خاصو 10 أرقام (مثال: 06XXXXXXXX)"; }
    if (!form.customer_city.trim()) newErrors.customer_city = "المدينة مطلوبة";
    const DEFAULT_ADDR = "سيتم تأكيد العنوان عبر الهاتف";
    if (askAddress && addressRequired && (!form.customer_address.trim() || form.customer_address === DEFAULT_ADDR)) newErrors.customer_address = "العنوان مطلوب";
    const missingVariant = selectedVariants.slice(0, bundle).some(sel =>
      activeVariants.some(v => !sel[v.name]));
    if (missingVariant) newErrors.variants = bundle > 1
      ? "المرجو اختيار الخيارات لكل قطعة"
      : "المرجو اختيار الخيارات";
    lpf("click");
    if (Object.keys(newErrors).length > 0) {
      lpf("err", Object.keys(newErrors).join(","));
      setErrors(newErrors);
      // Bouton fixe « اشتري الآن » cliqué loin du formulaire : on ramène le client aux champs à remplir
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    startTransition(async () => {
      try {
        const res = await fetch("/api/public/orders", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({
            ...form,
            wa_consent: true, // phrase de consentement affichée sous le bouton (confirmation WhatsApp de CETTE commande)
            customer_city: bestCity(cities, form.customer_city) ?? form.customer_city.trim(),
            customer_address: form.customer_address.trim() || "سيتم تأكيد العنوان عبر الهاتف",
            quantity:     offer.qty,
            offer_id:     offer.id,
            bundle_price: baseTotal,   // prix de l'offre seule (les upsells sont recalculés côté serveur)
            bumps:        pickedBumps,
            variants:     selectedVariants.slice(0, bundle),
            product_id:   product.id,
            product_slug: productSlug,
            meta_pixel_id: pixelId ?? null,
            meta_fbp: getCookie("_fbp"),
            meta_fbc: getCookie("_fbc"),
            tiktok_pixel_id: tiktokPixelId ?? null,
            tiktok_ttp: getCookie("_ttp"),
            tiktok_ttclid: new URLSearchParams(window.location.search).get("ttclid"),
            creative_code: getCreativeCode(),
            // Google Ads : clic reconnu dans « Sources »
            ...(() => { const q = new URLSearchParams(window.location.search); const o: Record<string, string> = {};
              for (const k of ["gclid", "gbraid", "wbraid", "utm_source", "utm_campaign", "hz_adset", "hz_ad"]) { const v = q.get(k); if (v) o[k] = v.slice(0, 200); }
              return Object.keys(o).length ? { tracking: o } : {}; })(),
          }),
        });
        const data = await res.json() as {
          success:boolean; orderNumber?:string; orderId?:string; isDuplicate?:boolean; blocked?:boolean;
          errors?:Record<string,string>; error?:string;
        };
        if (data.success) {
          lpf("ok");
          setSubmitted(true);
          if (data.orderNumber) {
            setDone({ n: data.orderNumber, qty: offer.qty, city: bestCity(cities, form.customer_city) ?? form.customer_city.trim(), total });
            if (data.orderId) { try { localStorage.setItem(ordKey, JSON.stringify({ id: data.orderId, t: Date.now() })); } catch { /* rien */ } }
          }
          // Conversion tracking — fires only on confirmed order creation.
          // "Lead" (not "Purchase") since payment happens on delivery (COD),
          // not at submission time — this is the correct Meta standard event
          // for COD funnels and lets Meta Ads actually learn who converts.
          if (data.blocked) return; // liste noire : aucun pixel
          if (typeof window !== "undefined") {
            const w = window as unknown as { fbq?: (...args: unknown[]) => void; dataLayer?: unknown[] };
            // Advanced matching — pixel.js hashes these client-side automatically.
            // Le téléphone doit être au format international (212XXXXXXXXX),
            // pas local (0XXXXXXXXX), sinon Meta ne peut pas matcher.
            const phone = toInternationalMorocco(form.customer_phone).replace("+", "");
            // Plusieurs pixels possibles ("ancien,nouveau") : chacun reçoit le Lead
            for (const id of (pixelId ?? "").split(/[,\s]+/).filter(Boolean)) {
              w.fbq?.("init", id, {
                ph: phone,
                fn: form.customer_name.split(" ")[0] ?? "",
                ln: form.customer_name.split(" ").slice(1).join(" ") ?? "",
                ct: form.customer_city,
                country: "ma",
              });
            }
            w.fbq?.("track", "Lead", { value: total, currency: "MAD", content_name: product.name },
              { eventID: `lead_${data.orderNumber ?? ""}` }); // = event_id serveur → dédupliqué
            // Purchase (comme Shopify COD : commande passée) — pour les campagnes objectif Ventes
            if (!data.isDuplicate) w.fbq?.("track", "Purchase", { value: total, currency: "MAD", content_name: product.name, content_ids: [product.id], content_type: "product" },
              { eventID: `purchase_${data.orderNumber ?? ""}` }); // = event_id serveur → dédupliqué

            const wt = window as unknown as { ttq?: { identify: (...args: unknown[]) => void; track: (...args: unknown[]) => void } };
            wt.ttq?.identify({ phone_number: toInternationalMorocco(form.customer_phone) });
            wt.ttq?.track("SubmitForm", { value: total, currency: "MAD", content_id: product.id, content_type: "product", content_name: product.name }, { event_id: `lead_${data.orderNumber ?? ""}` }); // = event_id serveur → dédupliqué
            w.dataLayer?.push({ event: "generate_lead", value: total, currency: "MAD", item_name: product.name });
            // Google Ads : conversion « commande » (ID de commande = transaction_id → pas de doublon)
            { const wg = window as unknown as { gtag?: (...a: unknown[]) => void; __gadsSendTo?: string };
              if (wg.gtag && wg.__gadsSendTo) wg.gtag("set", "user_data", { phone_number: toInternationalMorocco(form.customer_phone) }); // conversions améliorées (Google hache le numéro)
              if (wg.gtag && wg.__gadsSendTo) wg.gtag("event", "conversion", { send_to: wg.__gadsSendTo, value: total, currency: "MAD", transaction_id: String(data.orderNumber ?? "") }); }
          }
        } else if (data.errors) { lpf("err", "srv:" + Object.keys(data.errors).join(","));
          // Diagnostic sans le numéro : longueur + 2 premiers chiffres (ex. ph:9:61) → voir pourquoi le serveur refuse
          if (data.errors.customer_phone) { const dg = form.customer_phone.replace(/\D/g, ""); lpf("err", `ph:${dg.length}:${dg.slice(0, 2)}`); }
          setErrors(data.errors); }
        else { lpf("err", "srv"); setServerError(data.error ?? "حدث خطأ. حاول مجدداً."); }
      } catch { lpf("err", "net"); setServerError("خطأ في الاتصال. حاول مجدداً."); }
    });
  }

  const FONT = "var(--font-cairo),sans-serif";
  const BTN = (bg: string, fg: string, border = "none"): React.CSSProperties => ({ display:"block", width:"100%", textAlign:"center", borderRadius:"9999px",
    padding:"13px", fontWeight:900, fontSize:"15px", marginTop:"10px", background:bg, color:fg, border, cursor:"pointer", fontFamily:FONT, textDecoration:"none", boxSizing:"border-box" });
  const WARN: React.CSSProperties = { background:"#fef3c7", border:"1.5px solid #f59e0b", borderRadius:"14px", padding:"12px", fontSize:"13.5px", lineHeight:1.8, color:"#78350f" };
  const ROW: React.CSSProperties = { display:"flex", justifyContent:"space-between", padding:"3px 0" };
  const waLink = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(`مرحبا 👋 عندي طلب رقم ${done?.n ?? prev?.n ?? ""}`)}` : "";

  if (submitted) return (
    <div ref={doneRef} style={{ borderRadius:"16px", background:"#fff", border:"2px solid #bbf7d0", padding:"22px 16px", fontFamily:FONT, scrollMarginTop:"12px" }}>
      <div style={{ width:"60px", height:"60px", borderRadius:"50%", background:"#16a34a", display:"flex", alignItems:"center",
        justifyContent:"center", margin:"0 auto 10px", boxShadow:"0 6px 20px rgba(22,163,74,.3)" }}>
        <span style={{ color:"white", fontSize:"28px" }}>✓</span>
      </div>
      <h3 style={{ fontSize:"20px", fontWeight:900, color:"#166534", margin:"0 0 6px", textAlign:"center" }}>تسجل الطلب ديالك بنجاح!</h3>
      {done && <p style={{ textAlign:"center", color:"#374151", fontSize:"14px", margin:0 }}>رقم الطلب: <b dir="ltr">{done.n}</b></p>}
      {done && (
        <div style={{ border:"1.5px solid #e5e7eb", borderRadius:"14px", padding:"12px", margin:"12px 0", fontSize:"14px", color:"#111827" }}>
          <div style={ROW}><span>المنتج</span><b>{product.name}</b></div>
          <div style={ROW}><span>الكمية</span><b>{done.qty}</b></div>
          {done.city && <div style={ROW}><span>المدينة</span><b>{done.city}</b></div>}
          <div style={ROW}><span>المجموع</span><b style={{ color:"#16a34a" }}>{done.total.toFixed(0)} درهم</b></div>
          <div style={ROW}><span>الدفع</span><b>عند الاستلام</b></div>
        </div>
      )}
      <div style={{ background:"#f0fdf4", borderRadius:"14px", padding:"12px", fontSize:"13.5px", lineHeight:1.9, color:"#14532d", marginTop: done ? 0 : "12px" }}>
        <b>شنو غادي يوقع دابا؟</b><br />1️⃣ غادي نعيطو ليك باش نأكدو الطلب<br />2️⃣ كنصيفطو الكولي مع شركة التوصيل<br />3️⃣ كتخلص ملي يوصلك
      </div>
      <div style={{ ...WARN, marginTop:"12px" }}>⚠️ <b>ما تعاودش الطلب</b> — الطلب ديالك مسجل. خلي التيليفون قريب منك، إلا ما جاوبتيش غادي نعاودو نعيطو.</div>
      {waLink && <a href={waLink} target="_blank" rel="noopener noreferrer" style={BTN("#25D366", "#fff")}>💬 تواصل معانا فواتساب</a>}
    </div>
  );

  if (prev) return (
    <div style={{ borderRadius:"16px", background:"#fff", border:"2px solid #fde68a", padding:"16px", fontFamily:FONT }}>
      <div style={WARN}>
        <b>👋 عندك طلب ديجا لهاد المنتج</b><br />
        الطلب <b dir="ltr">{prev.n}</b> · {prev.product} · {prev.total.toFixed(0)} درهم<br />
        الحالة: <b>{prev.label}</b>
      </div>
      {prevMode === "sent" ? (
        <p style={{ textAlign:"center", color:"#166534", fontWeight:700, fontSize:"14px", margin:"14px 0 4px" }}>✅ تسجل، غادي نأكدو معاك فالتيليفون.</p>
      ) : (
        <>
          <p style={{ textAlign:"center", color:"#374151", fontSize:"14px", margin:"10px 0 0" }}>ما تحتاجش تعاود الطلب، غادي نتاصلو بيك قريب.</p>
          {prev.early && (prevMode === "change" ? (
            <div style={{ marginTop:"10px" }}>
              <input inputMode="tel" placeholder="الرقم الجديد (إلا بغيتي تبدلو)" value={chg.phone} onChange={(e) => setChg({ ...chg, phone: e.target.value })}
                style={{ width:"100%", height:"48px", borderRadius:"12px", border:"1.5px solid #9ca3af", padding:"0 14px", fontSize:"16px", boxSizing:"border-box", fontFamily:FONT, textAlign:"right", marginBottom:"8px" }} />
              <input placeholder="العنوان الجديد (إلا بغيتي تبدلو)" value={chg.address} onChange={(e) => setChg({ ...chg, address: e.target.value })}
                style={{ width:"100%", height:"48px", borderRadius:"12px", border:"1.5px solid #9ca3af", padding:"0 14px", fontSize:"16px", boxSizing:"border-box", fontFamily:FONT, textAlign:"right" }} />
              <button type="button" disabled={!chg.phone.trim() && !chg.address.trim()} onClick={() => prevAction("change")} style={BTN("#16a34a", "#fff")}>صيفط التعديل</button>
            </div>
          ) : (
            <>
              <button type="button" onClick={() => setPrevMode("change")} style={BTN("#16a34a", "#fff")}>✏️ بغيت نبدل الرقم ولا العنوان</button>
              <button type="button" onClick={() => prevAction("addqty")} style={BTN("#fff", "#111827", "1.5px solid #9ca3af")}>➕ بغيت نزيد حبة أخرى</button>
            </>
          ))}
          <Link href="/" style={BTN("#fff", "#111827", "1.5px solid #9ca3af")}>🛍️ شوف منتجات أخرى</Link>
          {prev.early && <p style={{ textAlign:"center", color:"#6b7280", fontSize:"12px", margin:"8px 0 0" }}>« نزيد حبة » كتزاد فنفس الطلب، ماشي طلب جديد</p>}
        </>
      )}
    </div>
  );

  const INP = (err: boolean): React.CSSProperties => bm ? ({
    display:"block", width:"100%", height:"52px", borderRadius:"9999px", border:`1.5px solid ${err ? "#f87171" : "#9ca3af"}`,
    background:"#fff", padding:"0 22px", fontSize:"16px", fontFamily:"var(--font-cairo),sans-serif",
    boxSizing:"border-box", outline:"none", color:"#111827", WebkitAppearance:"none", appearance:"none", textAlign:"right",
  }) : ({
    display:"block", width:"100%", height:"48px",
    borderRadius:"12px", border:`2px solid ${err ? "#f87171" : "#e5e7eb"}`,
    background:"#fff", padding:"0 14px",
    fontSize:"16px", fontFamily:"var(--font-cairo),sans-serif",
    boxSizing:"border-box", outline:"none", color:"#111827",
    WebkitAppearance:"none", appearance:"none",
    transition:"border-color .15s",
  });
  const LBL: React.CSSProperties = {
    display: bm ? "none" : "block", fontSize:"13px", fontWeight:700,
    color:"#374151", marginBottom:"5px",
  };
  const ERR = (msg: string) => msg ? (
    <p style={{ color:"#ef4444", fontSize:"11px", marginTop:"3px" }}>{msg}</p>
  ) : null;

  // Choix de la quantité (+ variantes) : sous les champs (par défaut) ou au-dessus
  const variantBlock = (
    <>
      {/* Variants — plusieurs pièces : une ligne compacte par pièce, déjà pré-remplie */}
      {activeVariants.length > 0 && bundle > 1 && (
        <div style={{marginBottom:"14px",padding:"10px 12px",borderRadius:"14px",border:"1px solid #e5e7eb",background:"#fafafa"}}>
          <div style={{fontSize:"12px",fontWeight:700,color:"#374151",marginBottom:"8px"}}>
            {activeVariants[0].name} لكل قطعة <span style={{fontWeight:400,color:"#6b7280"}}>(مختار مسبقاً — تقدر تبدل)</span>
          </div>
          {Array.from({ length: bundle }).map((_, unit) => (
            <div key={unit} style={{display:"flex",alignItems:"center",gap:"8px",marginBottom: unit < bundle - 1 ? "10px" : 0,paddingBottom: unit < bundle - 1 ? "10px" : 0,borderBottom: unit < bundle - 1 ? "1px dashed #e5e7eb" : "none"}}>
              <span style={{minWidth:"58px",fontSize:"12px",fontWeight:700,color:"#111827"}}>القطعة {unit + 1}</span>
              <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"6px",flex:1}}>
                {activeVariants.map((v) => v.options.filter(o => o.label.trim()).map((opt, oi) => {
                  const on = selectedVariants[unit]?.[v.name] === opt.label;
                  return (
                    <button key={v.name + oi} type="button" onClick={() => pickVariant(unit, v.name, opt.label)}
                      style={{display:"flex",alignItems:"center",justifyContent:"flex-start",gap:"6px",minWidth:0,padding:"5px 8px 5px 5px",borderRadius:"9999px",
                        border:`2px solid ${on ? "#16a34a" : "#e5e7eb"}`,background:on ? "#f0fdf4" : "#fff",
                        color:on ? "#16a34a" : "#374151",fontWeight:on ? 700 : 500,fontSize:"12px",cursor:"pointer",
                        fontFamily:"var(--font-cairo),sans-serif"}}>
                      {opt.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={opt.image} alt="" loading="lazy" style={{width:"26px",height:"26px",borderRadius:"50%",objectFit:"cover"}} />
                      )}
                      {opt.label.trim()}
                    </button>
                  );
                }))}
              </div>
            </div>
          ))}
        </div>
      )}
      {/* Une seule pièce : grandes cartes avec photo */}
      {activeVariants.length > 0 && bundle === 1 && Array.from({ length: 1 }).map((_, unit) => (
        <div key={unit} style={bundle > 1 ? {
          marginBottom:"14px", padding:"12px", borderRadius:"14px",
          border:"1px dashed #d1d5db", background:"#fafafa",
        } : undefined}>
          {bundle > 1 && (
            <div style={{fontWeight:700,fontSize:"14px",marginBottom:"10px",color:"#111827"}}>
              القطعة {unit + 1}
            </div>
          )}
          {activeVariants.map((v, vi) => (
            <div key={vi} style={{marginBottom:"14px"}}>
              <label style={bm ? { ...LBL, display:"block", textAlign:"right" } : LBL}>{v.name} *</label>
              <div style={{display:"flex",flexWrap:"wrap",gap:"10px"}}>
                {v.options.filter(o => o.label.trim()).map((opt, oi) => {
                  const isSelected = selectedVariants[unit]?.[v.name] === opt.label;
                  return (
                    <button
                      key={oi}
                      type="button"
                      onClick={() => pickVariant(unit, v.name, opt.label)}
                      style={{
                        display:"flex", flexDirection: opt.image ? "column" : "row",
                        alignItems:"center", gap: opt.image ? "6px" : "0",
                        padding: opt.image ? "8px" : "10px 18px",
                        borderRadius:"14px",border:"2px solid",
                        borderColor: isSelected ? "#16a34a" : "#e5e7eb",
                        background: isSelected ? "#f0fdf4" : "#fff",
                        color: isSelected ? "#16a34a" : "#374151",
                        fontWeight: isSelected ? 700 : 400,
                        fontSize:"13px",cursor:"pointer",
                        fontFamily:"var(--font-cairo),sans-serif",
                        transition:"all .15s",
                        boxShadow: isSelected ? "0 2px 8px rgba(22,163,74,.15)" : "none",
                      }}
                    >
                      {opt.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={opt.image} alt={opt.label}
                          style={{
                            width:"64px",height:"64px",borderRadius:"10px",objectFit:"cover",
                            border: isSelected ? "2px solid #16a34a" : "1px solid #e5e7eb",
                          }} />
                      )}
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ))}
      {activeVariants.length > 0 && ERR(errors.variants)}
    </>
  );
  const choiceBlock = bm ? (
    <div style={{ marginBottom:"12px" }}>
    <div style={{ position:"relative" }}>
      <select aria-label="اختار العرض" value={offer.id} onChange={(e) => { const o = offers.find((x) => x.id === e.target.value); if (o) changeOffer(o); }}
        style={{ ...INP(false), height:"46px", fontSize:"15px", paddingLeft:"34px", cursor:"pointer" }}>
        {offers.map((o) => <option key={o.id} value={o.id}>{o.label || defaultLabel(o.qty)} ب {o.price.toFixed(0)} درهم</option>)}
      </select>
      <span aria-hidden="true" style={{ position:"absolute", left:"14px", top:"50%", transform:"translateY(-50%)", fontSize:"12px", color:"#374151", pointerEvents:"none" }}>⌄</span>
    </div>
      <div style={{ marginTop:"12px" }}>{variantBlock}</div>
    </div>
  ) : (
    <>
      {/* Offres (masquées s'il n'y a qu'une seule offre) */}
      <div style={{ marginBottom:"12px", display: offers.length > 1 ? undefined : "none" }}>
        <label style={LBL}>اختار العرض</label>
        <div style={{ display:"flex", flexDirection:"column", gap:"6px" }}>
          {offers.map((o) => {
            const on = o.id === offer.id;
            const save = savings(o, unitPrice);
            return (
              <button key={o.id} type="button" onClick={() => changeOffer(o)}
                style={{ position:"relative", display:"flex", justifyContent:"space-between", alignItems:"center",
                  padding:"7px 12px", borderRadius:"12px",
                  border:`2px solid ${on ? "#16a34a" : "#e5e7eb"}`, background: on ? "#f0fdf4" : "#fff",
                  cursor:"pointer", fontFamily:"var(--font-cairo),sans-serif", transition:"border-color .15s,background .15s", textAlign:"right" }}>
                {o.badge && (
                  <span style={{ position:"absolute", top:"-9px", left:"12px", background:"#dc2626", color:"#fff",
                    fontSize:"10px", fontWeight:800, padding:"2px 8px", borderRadius:"9999px" }}>{o.badge}</span>
                )}
                <div style={{ display:"flex", alignItems:"center", gap:"8px" }}>
                  {offerImage && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={offerImage} alt="" loading="lazy" fetchPriority="low" decoding="async"
                      style={{ width:"40px", height:"40px", borderRadius:"8px", objectFit:"cover", flexShrink:0, border:"1px solid #e5e7eb", background:"#fff" }} />
                  )}
                  <div style={{ width:"18px", height:"18px", borderRadius:"50%", flexShrink:0,
                    border:`2px solid ${on ? "#16a34a" : "#d1d5db"}`, background: on ? "#16a34a" : "transparent",
                    display:"flex", alignItems:"center", justifyContent:"center" }}>
                    {on && <div style={{ width:"7px", height:"7px", borderRadius:"50%", background:"#fff" }} />}
                  </div>
                  <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-start" }}>
                    <span style={{ fontSize:"14px", fontWeight:800, color:"#111827" }}>{o.label || defaultLabel(o.qty)}</span>
                    {(o.note || save > 0) && (
                      <span style={{ fontSize:"11px", color:"#16a34a", fontWeight:700 }}>
                        {o.note || `وفّر ${save} درهم`}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end" }}>
                  <span style={{ fontSize:"17px", fontWeight:900, color:"#16a34a" }}>{o.price.toFixed(0)} درهم</span>
                  {save > 0 && <span style={{ fontSize:"11px", color:"#9ca3af", textDecoration:"line-through" }}>{(unitPrice * o.qty).toFixed(0)} درهم</span>}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {variantBlock}

    </>
  );

  return (
    <>
    <form id="sp-order-form" ref={formRef} onSubmit={handleSubmit} style={{ fontFamily:"var(--font-cairo),sans-serif", scrollMarginTop:"12px",
      ...(formFrame ? { border:"2px solid #16a34a", borderRadius:"18px", padding:"0 14px 16px", background:"#fff", boxShadow:"0 8px 26px rgba(22,163,74,.16)", overflow:"hidden" } : {}) }}>
      {formFrame && (
        <div style={{ margin:"0 -14px 14px", padding:"10px 14px", background:"linear-gradient(180deg,#22c55e,#16a34a)", color:"#fff", textAlign:"center", fontSize:"16px", fontWeight:900 }}>
          {formFrameTitle}
        </div>
      )}
      {/* Honeypot */}
      <input type="text" name="hz_hp_x7" autoComplete="off" value={form.website}
        onChange={(e) => set("website", e.target.value)}
        style={{ position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)", opacity:0, pointerEvents:"none" }}
        tabIndex={-1} aria-hidden="true" />

      {!offersAfterFields && choiceBlock}

      {/* Name */}
      <div style={{ marginBottom: bm ? "12px" : "14px" }}>
        <label style={LBL}>الاسم الكامل *</label>
        <input type="text" name="customer_name" autoComplete="name" value={form.customer_name}
          onChange={(e) => set("customer_name", e.target.value)}
          placeholder="الاسم الكامل" style={INP(!!errors.customer_name)} required />
        {ERR(errors.customer_name)}
      </div>

      {/* Phone */}
      <div style={{ marginBottom: bm ? "12px" : "14px" }}>
        <label style={LBL}>رقم الهاتف *</label>
        <input type="tel" inputMode="tel" name="customer_phone" autoComplete="tel" value={form.customer_phone}
          onChange={(e) => set("customer_phone", e.target.value)}
          placeholder={bm ? "رقم الهاتف" : "06 / 07 ..."} style={INP(!!errors.customer_phone)} required />
        {ERR(errors.customer_phone)}
      </div>

      {/* Address field removed from UI (demandé — jugé trop long/difficile pour
          le client). On garde une valeur par défaut pour ne pas casser Digylog
          qui a besoin de ce champ pour générer le bon de livraison. */}

      {/* City — le client ÉCRIT sa ville (pas obligé de la trouver dans la liste) ;
          le système choisit automatiquement la ville Digylog la plus proche. */}
      <div style={{ marginBottom:"14px", position:"relative" }}>
        <label style={LBL}>المدينة *</label>
        <input
          type="text"
          name="customer_city"
          value={form.customer_city}
          onChange={(e) => set("customer_city", e.target.value)}
          placeholder={plus ? "المدينة (مثال: الدار البيضاء)" : "المدينة"}
          autoComplete="address-level2"
          style={bm ? INP(!!errors.customer_city) : {...INP(!!errors.customer_city), height:"54px", padding:"0 14px"}}
        />
        {ERR(errors.customer_city)}
        {plus && !errors.customer_city && <p style={{ fontSize:"12px", color:"#6b7280", marginTop:"4px", textAlign:"right" }}>كتب غير المدينة — العنوان كنأكدوه معاك فالتيليفون</p>}
      </div>

      {askAddress && (
        <div style={{ marginBottom:"14px" }}>
          <label style={LBL}>العنوان{addressRequired ? " *" : ""}</label>
          <input type="text" name="customer_address" autoComplete="street-address"
            placeholder="الحي، الزنقة، رقم المنزل..."
            onChange={(e) => set("customer_address", e.target.value)}
            style={INP(!!errors.customer_address)} />
          {ERR(errors.customer_address)}
        </div>
      )}

      {offersAfterFields && choiceBlock}

      {/* Upsell « en même temps » (order bump) */}
      {bumps.length > 0 && (
        <div style={{ marginBottom:"14px" }}>
          <p style={{ fontSize:"13px", fontWeight:800, color:"#111827", marginBottom:"8px" }}>🎁 أضف لطلبك بثمن خاص</p>
          <div style={{ display:"flex", flexDirection:"column", gap:"8px" }}>
            {bumps.map((b) => {
              const on = pickedBumps.includes(b.productId);
              return (
                <button key={b.productId} type="button" onClick={() => toggleBump(b.productId)}
                  style={{ display:"flex", alignItems:"center", gap:"10px", width:"100%", textAlign:"right",
                    padding:"8px", borderRadius:"12px", cursor:"pointer", background: on ? "#fffbeb" : "#fff",
                    border: on ? "2px solid #d4a017" : "2px dashed #e5e7eb", transition:"all .15s",
                    fontFamily:"var(--font-cairo),sans-serif" }}>
                  <span style={{ width:"22px", height:"22px", borderRadius:"6px", flexShrink:0,
                    border: on ? "none" : "2px solid #d1d5db", background: on ? "#d4a017" : "#fff",
                    color:"#fff", display:"flex", alignItems:"center", justifyContent:"center", fontSize:"14px", fontWeight:900 }}>{on ? "✓" : ""}</span>
                  {b.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={b.image} alt="" loading="lazy" style={{ width:"48px", height:"48px", borderRadius:"8px", objectFit:"cover", flexShrink:0 }} />
                  )}
                  <span style={{ flex:1, minWidth:0 }}>
                    <span style={{ display:"block", fontSize:"13px", fontWeight:700, color:"#111827", lineHeight:1.35 }}>{b.label || b.name}</span>
                    <span style={{ fontSize:"14px", fontWeight:900, color:"#b8860b" }}>+{b.price} درهم </span>
                    {b.oldPrice && <span style={{ fontSize:"11px", color:"#9ca3af", textDecoration:"line-through" }}>{b.oldPrice} درهم</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Total (le total est déjà écrit sur le bouton → bloc optionnel, réglable dans l'admin) */}
      {showTotalBox && <div style={{ borderRadius:"12px", background:"#f0fdf4",
        border:"1px solid #bbf7d0", padding:"14px 16px", marginBottom:"18px" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <p style={{ fontSize:"13px", color:"#4b5563", fontWeight:600 }}>المجموع</p>
          <span style={{ fontSize:"clamp(22px,6vw,26px)", fontWeight:900, color:"#16a34a" }}>
            {total.toFixed(0)}{" "}
            <span style={{ fontSize:"13px", color:"#6b7280" }}>درهم</span>
          </span>
        </div>
        <p style={{ textAlign:"center", fontSize:"11px", color:"#15803d",
          fontWeight:600, marginTop:"6px" }}>
          الدفع عند الاستلام فقط
        </p>
      </div>}

      {serverError && (
        <div style={{ borderRadius:"12px", background:"#fef2f2",
          border:"1px solid #fecaca", padding:"12px",
          color:"#dc2626", fontSize:"13px",
          textAlign:"center", marginBottom:"14px" }}>
          {serverError}
        </div>
      )}

      <style>{`@keyframes spBtnPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.03)}}.sp-submit{animation:spBtnPulse 1.6s ease-in-out infinite}.sp-submit:disabled{animation:none}`}</style>
      {bm ? (
      <button type="submit" disabled={isPending} className="sp-submit"
        style={{ display:"block", width:"100%", minHeight:"58px", background: isPending ? "#9ca3af" : "#6cbf3c", color:"#111",
          borderRadius:"9999px", border:"none", cursor: isPending ? "not-allowed" : "pointer", fontFamily:"var(--font-cairo),sans-serif",
          fontSize:"clamp(21px,6vw,25px)", fontWeight:900, padding:"8px 16px", boxSizing:"border-box" }}>
        {isPending ? "جاري إرسال الطلب…" : plus ? (<span style={{ display:"flex", flexDirection:"column", alignItems:"center", lineHeight:1.2 }}>
          <span>{submitText}</span>
          <span style={{ fontSize:"14px", fontWeight:800 }}>المجموع: {total.toFixed(0)} درهم · الدفع عند الاستلام</span>
        </span>) : submitText}
      </button>
      ) : (
      <button type="submit" disabled={isPending} className="sp-submit"
        style={{ display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:"2px", width:"100%", minHeight:"62px",
          background: isPending ? "#9ca3af" : "linear-gradient(180deg,#22c55e,#16a34a)",
          color:"#fff", padding:"10px 20px", borderRadius:"14px",
          border:"none", borderBottom: isPending ? "none" : "4px solid #15803d", cursor: isPending ? "not-allowed" : "pointer",
          fontFamily:"var(--font-cairo),sans-serif", boxSizing:"border-box",
          boxShadow: isPending ? "none" : "0 6px 18px rgba(22,163,74,.35)" }}>
        {isPending ? <span style={{ fontSize:"18px", fontWeight:800 }}>جاري إرسال الطلب…</span> : (<>
          <span style={{ fontSize:"clamp(20px,5.6vw,23px)", fontWeight:900, lineHeight:1.2 }}>🛒 {submitText}</span>
          <span style={{ fontSize:"13px", fontWeight:700, opacity:.95 }}>{total.toFixed(0)} درهم · الدفع عند الاستلام</span>
        </>)}
      </button>
      )}

      {!bm && <p style={{ textAlign:"center", fontSize:"11px", color:"#9ca3af", marginTop:"10px" }}>
        بياناتك محفوظة وآمنة · الدفع عند الاستلام فقط
      </p>}
      <p style={{ textAlign:"center", fontSize:"11px", color:"#9ca3af", marginTop:"8px" }}>
        بإرسال الطلب كتوافق تتوصل برسالة تأكيد ديال هاد الطلب على واتساب (مرة وحدة).
      </p>
    </form>
    <script dangerouslySetInnerHTML={{ __html: "(function(){var f=document.getElementById('sp-order-form');if(!f||window.__spReady)return;f.addEventListener('submit',function(e){if(!window.__spReady){e.preventDefault();window.__spPending=1;var b=f.querySelector('button[type=submit]');if(b)b.style.opacity='.6';}},true);})();" }} />
    </>
  );
}

// Affichage "Casablanca (الدار البيضاء)" pour que le client comprenne — la
// VALEUR réelle envoyée/stockée reste toujours le nom français seul (Digylog,
// sheets, etc. ne voient jamais l'arabe, juste l'affichage visuel change).
function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

const CITY_FR_TO_AR: Record<string, string> = {
  "casablanca":"الدار البيضاء", "rabat":"الرباط", "marrakech":"مراكش",
  "fes":"فاس", "fez":"فاس", "tanger":"طنجة", "tangier":"طنجة",
  "agadir":"أكادير", "meknes":"مكناس", "oujda":"وجدة", "kenitra":"القنيطرة",
  "tetouan":"تطوان", "sale":"سلا", "el jadida":"الجديدة", "jadida":"الجديدة",
  "khouribga":"خريبكة", "beni mellal":"بني ملال", "taza":"تازة", "nador":"الناظور",
  "settat":"سطات", "safi":"آسفي", "larache":"العرائش", "hoceima":"الحسيمة",
  "al hoceima":"الحسيمة", "rachidia":"الرشيدية", "errachidia":"الرشيدية",
  "ouarzazate":"ورزازات", "ifrane":"إفران", "zagora":"زاكورة", "tata":"طاطا",
  "laayoune":"العيون", "layoune":"العيون", "dakhla":"الداخلة", "berrechid":"برشيد",
  "fquih ben salah":"الفقيه بن صالح", "fkih ben salah":"الفقيه بن صالح",
  "taroudant":"تارودانت", "tiflet":"تيفلت", "berkane":"بركان", "essaouira":"الصويرة",
  "chefchaouen":"شفشاون", "chaouen":"شفشاون", "midelt":"ميدلت",
  "kelaa des sraghna":"قلعة السراغنة", "kelaa sraghna":"قلعة السراغنة",
  "khenifra":"خنيفرة", "sidi kacem":"سيدي قاسم", "sidi slimane":"سيدي سليمان",
  "taounate":"تاونات", "mohammedia":"المحمدية", "temara":"تمارة",
  "khemisset":"الخميسات", "guelmim":"كلميم", "sefrou":"صفرو", "azrou":"أزرو",
  "ouezzane":"وزان", "ben guerir":"بن جرير", "youssoufia":"اليوسفية",
  "guercif":"جرسيف", "sidi bennour":"سيدي بنور", "boujdour":"بوجدور",
  "smara":"السمارة", "assa zag":"أسا زاك", "tan tan":"طانطان", "tantan":"طانطان",
  "azilal":"أزيلال", "demnate":"دمنات", "chichaoua":"شيشاوة", "el kelaa":"قلعة",
  "bouarfa":"بوعرفة", "figuig":"فجيج", "jerada":"جرادة", "taourirt":"تاوريرت",
  "ksar el kebir":"القصر الكبير", "asilah":"أصيلة", "martil":"مرتيل",
  "fnideq":"الفنيدق", "mdiq":"المضيق", "sidi ifni":"سيدي إفني",
  "moulay yacoub":"مولاي يعقوب", "ouislane":"ويسلان", "ain harrouda":"عين حرودة",
  "bouznika":"بوزنيقة", "skhirate":"الصخيرات", "had soualem":"حد السوالم",
  "driouch":"الدريوش", "imzouren":"إمزورن", "targuist":"تارجيست",
};

function wordMatch(haystack: string, needle: string): boolean {
  // Vérifie needle comme MOT ENTIER dans haystack (limites de mots), pas une
  // simple sous-chaîne — sinon "saleh" matche à tort avec "sale" (Salé).
  const re = new RegExp(`(^|[^a-z])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "i");
  return re.test(haystack);
}

function cityArabicLabel(cityName: string): string | null {
  const norm = stripAccents(cityName.trim().toLowerCase());
  for (const [fr, ar] of Object.entries(CITY_FR_TO_AR)) {
    if (wordMatch(norm, fr)) return ar;
  }
  // Ville pas dans le dictionnaire précis (Maroc = 1500+ communes, impossible
  // de toutes les lister à la main) — translittération phonétique automatique
  // en secours, pour qu'il y ait TOUJOURS un affichage arabe, même approximatif.
  return transliterateToArabic(cityName.trim());
}

/** Translittération phonétique français → arabe, lettre par lettre (approximative
 * mais lisible) — sert de filet de sécurité pour les villes non répertoriées. */
function transliterateToArabic(name: string): string {
  const s = stripAccents(name.toLowerCase());
  const digraphs: [string, string][] = [
    ["ch","ش"], ["gh","غ"], ["kh","خ"], ["th","ث"], ["ou","و"], ["ain","عين"],
    ["sh","ش"], ["dh","ذ"], ["ph","ف"],
  ];
  const singles: Record<string, string> = {
    a:"ا", b:"ب", c:"ك", d:"د", e:"ي", f:"ف", g:"ڭ", h:"ه", i:"ي", j:"ج",
    k:"ك", l:"ل", m:"م", n:"ن", o:"و", p:"ب", q:"ق", r:"ر", s:"س", t:"ت",
    u:"و", v:"ف", w:"و", x:"كس", y:"ي", z:"ز", " ":" ", "-":" ", "'":"",
  };
  let out = "";
  let i = 0;
  while (i < s.length) {
    let matched = false;
    for (const [d, ar] of digraphs) {
      if (s.slice(i, i + d.length) === d) { out += ar; i += d.length; matched = true; break; }
    }
    if (matched) continue;
    out += singles[s[i]] ?? s[i];
    i++;
  }
  return out.trim();
}

// Recherche en arabe sur des villes affichées en français (Digylog) — ne
// change JAMAIS ce qui est affiché/stocké/envoyé à Digylog ou aux sheets,
// sert UNIQUEMENT à faire matcher la saisie arabe du client avec la bonne ville.
const CITY_AR_TO_FR: Record<string, string> = {
  "الدار البيضاء":"casablanca", "كازا":"casablanca", "كازابلانكا":"casablanca",
  "الرباط":"rabat", "مراكش":"marrakech", "فاس":"fes fez", "طنجة":"tanger tangier",
  "أكادير":"agadir", "مكناس":"meknes", "وجدة":"oujda", "القنيطرة":"kenitra",
  "تطوان":"tetouan", "سلا":"sale", "الجديدة":"jadida", "خريبكة":"khouribga",
  "بني ملال":"beni mellal", "تازة":"taza", "الناظور":"nador", "سطات":"settat",
  "آسفي":"safi", "العرائش":"larache", "الحسيمة":"hoceima", "الرشيدية":"rachidia errachidia",
  "ورزازات":"ouarzazate", "إفران":"ifrane", "زاكورة":"zagora", "طاطا":"tata",
  "العيون":"laayoune", "الداخلة":"dakhla", "برشيد":"berrechid", "الفقيه بن صالح":"fquih ben saleh",
  "تارودانت":"taroudant", "تيفلت":"tiflet", "بركان":"berkane", "الصويرة":"essaouira",
  "شفشاون":"chefchaouen", "ميدلت":"midelt", "قلعة السراغنة":"kelaa sraghna", "خنيفرة":"khenifra",
  "سيدي قاسم":"sidi kacem", "سيدي سليمان":"sidi slimane", "تاونات":"taounate",
};

/** Translittération inverse arabe → latin approximative, pour la recherche
 * en secours sur les villes non répertoriées dans CITY_AR_TO_FR. */
function transliterateArabicToLatin(s: string): string {
  const map: Record<string, string> = {
    "ا":"a", "ب":"b", "ت":"t", "ث":"th", "ج":"j", "ح":"h", "خ":"kh", "د":"d",
    "ذ":"dh", "ر":"r", "ز":"z", "س":"s", "ش":"ch", "ص":"s", "ض":"d", "ط":"t",
    "ظ":"z", "ع":"a", "غ":"gh", "ف":"f", "ق":"q", "ك":"k", "ل":"l", "م":"m",
    "ن":"n", "ه":"h", "و":"ou", "ي":"i", "ى":"a", "ة":"a", "ء":"", " ":" ",
  };
  return s.split("").map((c) => map[c] ?? c).join("");
}

/** Ville de la liste la plus proche de ce que le client a écrit (null si rien de sûr). */
function bestCity(cities: string[], typed: string): string | null {
  const q = stripAccents(typed.trim().toLowerCase());
  if (q.length < 3 && !/[\u0600-\u06FF]{2,}/.test(q)) return null;
  const norm = (c: string) => stripAccents(c.toLowerCase());
  const exact = cities.find((c) => norm(c) === q || c === typed.trim());
  if (exact) return exact;
  const hits = cities.filter((c) => citySearchMatches(c, typed));
  if (!hits.length) return null;
  const starts = hits.filter((c) => norm(c).startsWith(q));
  return (starts.length ? starts : hits).sort((a, b) => a.length - b.length)[0];
}

function citySearchMatches(cityName: string, query: string): boolean {
  if (!query) return true;
  const q = query.trim().toLowerCase();
  const cityNorm = stripAccents(cityName.toLowerCase());
  if (cityNorm.includes(stripAccents(q)) || cityName.includes(query)) return true;
  // Recherche arabe: 1) match direct via le dictionnaire précis (~75 villes)
  for (const [ar, fr] of Object.entries(CITY_AR_TO_FR)) {
    if (ar.includes(q) || q.includes(ar)) {
      if (fr.split(" ").some((token) => cityNorm.includes(token))) return true;
    }
  }
  // 2) secours: translittération phonétique arabe→latin, pour toutes les
  // autres villes (pas besoin d'être dans le dictionnaire pour être trouvée)
  const isArabicQuery = /[\u0600-\u06FF]/.test(q);
  if (isArabicQuery) {
    const transliterated = transliterateArabicToLatin(q).replace(/\s+/g, " ").trim();
    if (transliterated.length >= 3 && cityNorm.includes(transliterated)) return true;
  }
  return false;
}

export const FALLBACK_CITIES = [
  "الدار البيضاء","الرباط","مراكش","فاس","طنجة","أكادير","مكناس","وجدة",
  "القنيطرة","تطوان","سلا","الجديدة","خريبكة","بني ملال","تازة","الناظور",
  "سطات","آسفي","العرائش","الحسيمة","الرشيدية","ورزازات","إفران","زاكورة",
  "طاطا","العيون","الداخلة","مدينة أخرى",
];
