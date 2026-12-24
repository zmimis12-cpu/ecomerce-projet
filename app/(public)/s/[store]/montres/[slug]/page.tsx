import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getLandingPage } from "@/lib/public/queries";
import { OrderFormPublic, FALLBACK_CITIES } from "@/components/landing/order-form-public";
import { LpFunnelTracker } from "@/components/landing/lp-funnel-tracker";
import { normalizeOffers } from "@/lib/landing-pages/offers";
import { getLpDesignFor } from "@/lib/store/lp-design";
import { viaCdn } from "@/lib/media";
import type { LPSection } from "@/lib/templates";
import { getStore } from "@/lib/stores/config";
import { StorePixel } from "@/components/stores/store-pixel";

export const revalidate = 300;

type P = { params: Promise<{ store: string; slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { store, slug } = await params;
  const [s, page] = await Promise.all([getStore(store), getLandingPage(slug).catch(() => null)]);
  if (!s || !page || !s.products.includes(slug)) return {};
  const img = viaCdn(page).product.images[0]?.public_url;
  return { title: page.title, description: page.subtitle || page.description || undefined, openGraph: { title: page.title, images: img ? [img] : [] } };
}

export default async function WatchPage({ params }: P) {
  const { store, slug } = await params;
  const s = await getStore(store);
  if (!s || !s.products.includes(slug)) notFound();

  const [{ data: lpRaw }, pageRaw, dg, d] = await Promise.all([
    supabaseAdmin.from("landing_pages").select("*").eq("slug", slug).eq("is_active", true).maybeSingle(),
    getLandingPage(slug),
    supabaseAdmin.from("digylog_settings").select("config").order("created_at", { ascending: false }).limit(1).maybeSingle().then((r) => r, () => ({ data: null })),
    getLpDesignFor(slug).then(viaCdn),
  ]);
  if (!pageRaw) notFound();
  const page = viaCdn(pageRaw), lp = (viaCdn(lpRaw) ?? {}) as Record<string, unknown>, product = page.product;
  const cfg = (dg?.data as { config?: { cities?: string[] } } | null)?.config;
  const cities = Array.isArray(cfg?.cities) && cfg.cities.length > 0 ? cfg.cities : FALLBACK_CITIES;

  const price = product.sale_price_mad;
  const offers = normalizeOffers(lp.offers, { price, b1: lp.bundle_1_price as number | null, b2: lp.bundle_2_price as number | null, b3: lp.bundle_3_price as number | null });
  const sections = (lp.sections as LPSection[] | undefined) ?? [];
  const faq = ((sections.find((x) => x.type === "faq" && x.enabled !== false) as { items?: { q: string; a: string }[] } | undefined)?.items ?? []).filter((f) => f.q && f.a);
  const imgs = [...new Set([d.heroImage, ...product.images.map((i) => i.public_url)].filter(Boolean) as string[])].slice(0, 8);
  const groups = d.bulletGroups.split(/\n\s*\n/).map((blk) => {
    const lines = blk.split("\n").map((l) => l.trim()).filter(Boolean);
    return { title: lines.find((l) => !/^[-•✅*]/.test(l)) ?? "", items: lines.filter((l) => /^[-•✅*]/.test(l)).map((l) => l.replace(/^[-•✅*]\s*/, "")) };
  }).filter((g) => g.items.length);
  const waRaw = String(s.whatsapp || lp.whatsapp_number || "").replace(/[^\d]/g, "");
  const whatsapp = !waRaw ? "" : waRaw.startsWith("00") ? waRaw.slice(2) : waRaw.startsWith("0") ? `212${waRaw.slice(1)}` : waRaw;
  const title = String(lp.hero_headline ?? page.title);

  return (
    <article className="st-pp">
      <StorePixel pixelId={s.pixelId} tiktokPixelId={s.tiktokPixelId} content={{ id: product.id, name: title, value: price }} />
      <div className="st-gal" aria-label="صور المنتج">
        {imgs.map((src, i) => <img key={src} src={src} alt={`${title} ${i + 1}`} width={720} height={900} {...(i === 0 ? { fetchPriority: "high" as const } : { loading: "lazy" as const })} />)}
      </div>
      <div className="st-info">
        <h1>{title}</h1>
        <p className="st-price"><span className="st-num">{price} DH</span></p>
        {page.subtitle && <p className="st-sub">{page.subtitle}</p>}
        <p className="st-sub">{s.paymentNote} · {s.deliveryNote}</p>
        <div className="st-order" id="order">
          <h2>اطلب الآن</h2>
          <LpFunnelTracker slug={slug} />
          <OrderFormPublic product={product} productSlug={slug} ctaText={String(lp.cta_text ?? "اطلب الآن")} look="bm"
            b1={Number(lp.bundle_1_price || price)} b2={Number(lp.bundle_2_price || Math.round(price * 2 * 0.9))} b3={Number(lp.bundle_3_price || Math.round(price * 3 * 0.8))}
            offers={offers} askAddress={d.askAddress} addressRequired={d.addressRequired}
            pixelId={s.pixelId || undefined} tiktokPixelId={s.tiktokPixelId || undefined}
            variants={(Array.isArray(lp.variant_options) ? lp.variant_options : []) as { name: string; options: { label: string; image?: string }[] }[]}
            whatsapp={whatsapp || undefined} bumps={[]} cities={cities} submitText="تأكيد الطلب" plus={true} />
        </div>
        {groups.length > 0 && (
          <div className="st-spec">
            {groups.map((g, i) => <div key={i}>{g.title && <h3>{g.title}</h3>}<ul>{g.items.map((it, j) => <li key={j}>{it}</li>)}</ul></div>)}
          </div>
        )}
        {faq.length > 0 && (
          <div className="st-faq" style={{ marginTop: 32 }}>
            {faq.map((f, i) => <details key={i}><summary>{f.q}</summary><p>{f.a}</p></details>)}
          </div>
        )}
      </div>
    </article>
  );
}
