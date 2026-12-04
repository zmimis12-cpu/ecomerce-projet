/**
 * lib/finance/ad-attribution.ts — attribution de chaque dirham de pub à un produit.
 *
 * Ordre : 1) mapping stable campaign_id → produit (table campaign_product_map, réglable
 * dans l'admin) ; 2) mot-clé du nom de campagne (repli, marqué « keyword ») ;
 * 3) sinon « unattributed ». Une campagne multi-produits sans répartition = « shared ».
 * Les lignes sont écrites dans ad_spend_detail avec une clé unique → une synchro
 * répétée remplace la ligne, elle ne l'additionne jamais.
 */
import { supabaseAdmin } from "@/lib/supabase/admin";

export interface SpendDetailRow {
  platform: string; account_id: string; campaign_id: string; campaign_name: string | null;
  adset_id: string; ad_id: string; spend_date: string; currency: string;
  spend_original: number; fx_rate: number; fx_source: string; spend_mad: number;
  product_id: string | null; attribution: "mapped" | "keyword" | "shared" | "unattributed";
}

export async function loadAttribution() {
  const [{ data: maps }, { loadCampaignKeywordMap, productByCampaignKeyword }] = await Promise.all([
    supabaseAdmin.from("campaign_product_map" as never).select("platform, campaign_id, product_id, shares"),
    import("@/lib/ads/matcher"),
  ]);
  const kw = await loadCampaignKeywordMap();
  const byId = new Map<string, { product_id: string | null; shares: unknown }>();
  for (const m of (maps ?? []) as { platform: string; campaign_id: string; product_id: string | null; shares: unknown }[]) {
    byId.set(`${m.platform}:${m.campaign_id}`, m);
  }
  return (platform: string, campaignId: string, campaignName: string | null): Pick<SpendDetailRow, "product_id" | "attribution"> => {
    const m = byId.get(`${platform}:${campaignId}`);
    if (m) {
      if (m.product_id) return { product_id: m.product_id, attribution: "mapped" };
      if (m.shares) return { product_id: null, attribution: "shared" };
    }
    const pid = campaignName ? productByCampaignKeyword(campaignName, kw) : null;
    return pid ? { product_id: pid, attribution: "keyword" } : { product_id: null, attribution: "unattributed" };
  };
}

export async function upsertSpendDetail(rows: SpendDetailRow[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabaseAdmin.from("ad_spend_detail" as never)
      .upsert(rows.slice(i, i + 500).map((r) => ({ ...r, synced_at: new Date().toISOString() })) as never,
        { onConflict: "platform,account_id,campaign_id,adset_id,ad_id,spend_date" });
    if (error) throw new Error(error.message);
  }
}
