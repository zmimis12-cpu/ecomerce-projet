import { getLandingPage } from "@/lib/public/queries";
import { viaCdn } from "@/lib/media";

export interface StoreProduct { slug: string; name: string; price: number; image: string | null; collection?: string }

/** Produits d'une boutique = landing pages listées dans sa config (données = admin GestionPro, rien d'inventé) */
export async function getStoreProductCards(slugs: string[], collections: { slug: string; name: string; products: string[] }[] = []): Promise<StoreProduct[]> {
  const out: StoreProduct[] = [];
  for (const slug of slugs) {
    try {
      const p = await getLandingPage(slug);
      if (!p) continue;
      const v = viaCdn(p) as typeof p;
      out.push({ slug, name: v.title, price: v.product.sale_price_mad, image: v.product.images[0]?.public_url ?? null, collection: collections.find((c) => c.products.includes(slug))?.name });
    } catch { /* produit indisponible : ignoré */ }
  }
  return out;
}
