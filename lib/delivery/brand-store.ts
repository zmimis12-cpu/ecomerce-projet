import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Boutique Digylog par marque (même compte/token, boutiques séparées pour
 * séparer BL, colis et facturation). Réglage app_settings `digylog_store_by_brand`
 * ex. {"watch":"magana.ma"}. Sans entrée → boutique par défaut (Hajtek).
 */
export async function digylogStoreForBrand(brand: string | null | undefined, fallback: string): Promise<string> {
  if (!brand) return fallback;
  try {
    const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", "digylog_store_by_brand").maybeSingle();
    let v = (data as { value?: unknown } | null)?.value;
    if (typeof v === "string") v = JSON.parse(v);
    const name = (v as Record<string, string> | null)?.[brand];
    return name && String(name).trim() ? String(name).trim() : fallback;
  } catch {
    return fallback;
  }
}

/** Ligne delivery_stores correspondant à la boutique Digylog (pour rattacher la commande, le BL du jour et le recap à sa boutique). */
export async function deliveryStoreRowId(storeName: string): Promise<string | null> {
  try {
    const { data } = await supabaseAdmin.from("delivery_stores").select("id").ilike("name", storeName).limit(1).maybeSingle();
    return (data as { id?: string } | null)?.id ?? null;
  } catch {
    return null;
  }
}
