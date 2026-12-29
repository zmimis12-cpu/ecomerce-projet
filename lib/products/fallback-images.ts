/**
 * Photo de secours d'un produit quand product_images est vide (produits créés via leur LP / boutique montres).
 * Ordre : photo produit → 1re photo de la galerie de sa landing page (lp_design) → photo Montreliya statique.
 */
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MT_PRODUCTS } from "@/components/montreliya/v3-data";

export async function fallbackImages(productIds: string[], have: Map<string, string>): Promise<Map<string, string>> {
  const out = new Map(have);
  const missing = productIds.filter((id) => !out.get(id));
  if (!missing.length) return out;
  try {
    const [{ data: lps }, { data: ds }] = await Promise.all([
      supabaseAdmin.from("landing_pages").select("product_id, slug").in("product_id", missing),
      supabaseAdmin.from("app_settings").select("value").eq("key", "lp_design").maybeSingle(),
    ]);
    let per: Record<string, { galleryImages?: string[]; heroImage?: string }> = {};
    try {
      const raw = (ds as { value?: unknown } | null)?.value;
      const v = typeof raw === "string" ? JSON.parse(raw) : raw;
      per = (v as { perSlug?: typeof per } | null)?.perSlug ?? {};
    } catch { /* ignore */ }
    const mt = new Map(MT_PRODUCTS.map((m) => [m.id, m.images[0]]));
    for (const l of (lps ?? []) as { product_id: string; slug: string }[]) {
      if (out.get(l.product_id)) continue;
      const g = per[l.slug];
      const img = g?.galleryImages?.find((x) => typeof x === "string" && x) || g?.heroImage || mt.get(l.slug);
      if (img) out.set(l.product_id, img);
    }
  } catch { /* la photo reste vide, jamais bloquant */ }
  return out;
}
