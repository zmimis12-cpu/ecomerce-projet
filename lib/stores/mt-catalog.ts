import { getLandingPage } from "@/lib/public/queries";
import { getLpDesignFor } from "@/lib/store/lp-design";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { viaCdn } from "@/lib/media";
import type { StoreConfig } from "@/lib/stores/config";
import { DEMO_PRODUCTS, type Product } from "@/components/montreliya/demo-catalog";

/** Catalogue de la boutique : vrais produits (landing pages listées dans la config, gérés dans GestionPro) ; sinon démo NON commandable. */
export async function getMtCatalog(s: StoreConfig): Promise<{ products: Product[]; demo: boolean }> {
  if (s.products.length === 0) return { products: DEMO_PRODUCTS.map((p) => ({ ...p, demo: true, categories: [p.category, ...(p.isNew ? ["nouveautes"] : []), ...(p.compareAtMad ? ["promotions"] : [])] })), demo: true };
  const out: Product[] = [];
  for (const slug of s.products) {
    try {
      const raw = await getLandingPage(slug);
      if (!raw) continue;
      const page = viaCdn(raw) as typeof raw;
      const [{ data: lpRaw }, d] = await Promise.all([
        supabaseAdmin.from("landing_pages").select("*").eq("slug", slug).eq("is_active", true).maybeSingle(),
        getLpDesignFor(slug).then(viaCdn),
      ]);
      const lp = (viaCdn(lpRaw) ?? {}) as Record<string, unknown>;
      const imgs = [...new Set([d.heroImage, ...page.product.images.map((i) => i.public_url)].filter(Boolean) as string[])].slice(0, 8);
      const cols = s.collections.filter((c) => c.products.includes(slug)).map((c) => c.slug);
      const old = d.showOldPrice ? parseInt(String(lp.old_price_text ?? "").replace(/[^\d]/g, "")) || 0 : 0;
      const vo = (Array.isArray(lp.variant_options) ? lp.variant_options : []) as { name: string; options: { label: string; image?: string }[] }[];
      const g0 = vo[0];
      const bullets = String(d.bulletGroups ?? "").split("\n").map((l) => l.trim()).filter((l) => /^[-•✅*]/.test(l)).map((l) => l.replace(/^[-•✅*]\s*/, ""));
      out.push({
        id: page.product.id, slug, name: String(lp.hero_headline ?? page.title), subtitle: page.subtitle ?? "",
        category: cols[0] ?? "", categories: cols, isNew: cols.includes("nouveautes"),
        priceMad: page.product.sale_price_mad, compareAtMad: old > page.product.sale_price_mad ? old : undefined,
        style: "", inStock: true, images: imgs.length ? imgs : [], bullets, groupName: g0?.name,
        variants: g0 ? g0.options.map((o, i) => ({ id: `${slug}-${i}`, label: o.label, colorHex: "#E4DFD5", image: o.image ?? imgs[0] ?? "", inStock: true })) : [{ id: `${slug}-0`, label: "Standard", colorHex: "#E4DFD5", image: imgs[0] ?? "", inStock: true }],
        specs: {}, benefits: [],
      });
    } catch { /* produit indisponible : ignoré */ }
  }
  return { products: out, demo: false };
}
