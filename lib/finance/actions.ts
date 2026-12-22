"use server";
/** Réglages du moteur financier : fiche financière produit (historisée), coûts de confirmation, taux USDT. */
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { getFinanceConfig } from "./data";

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export async function saveProductFinance(formData: FormData) {
  const session = await requireRole(["super_admin", "admin"]);
  const id = String(formData.get("product_id") ?? "");
  if (!id) return;
  const values = {
    supplier_terms: formData.get("supplier_terms") === "shipped" ? "shipped" : "delivered",
    fail_cost_mad: num(formData.get("fail_cost_mad")) ?? 0,
    lead_cost_mad: num(formData.get("lead_cost_mad")) ?? 0,
    target_profit_per_delivered_mad: num(formData.get("target_profit_per_delivered_mad")),
  };
  const { data: before } = await supabaseAdmin.from("products")
    .select("purchase_price_mad, packaging_cost_mad, confirmation_cost_mad, shipping_cost_mad, supplier_terms, fail_cost_mad, lead_cost_mad, target_profit_per_delivered_mad")
    .eq("id", id).maybeSingle();
  await supabaseAdmin.from("products").update(values as never).eq("id", id);
  await supabaseAdmin.from("product_finance_history" as never).insert({
    product_id: id, changed_by: session.authId ?? null, values: { before, after: values },
  } as never);
  revalidatePath("/admin/finance/produits");
}

export async function saveFinanceConfig(formData: FormData) {
  await requireRole(["super_admin", "admin"]);
  const cfg = await getFinanceConfig();
  const next = {
    ...cfg,
    confirmCostDefault: num(formData.get("confirmCostDefault")) ?? cfg.confirmCostDefault,
    waFeeMad: num(formData.get("waFeeMad")) ?? cfg.waFeeMad,
    targetProfitDefault: num(formData.get("targetProfitDefault")),
    minLeads: num(formData.get("minLeads")) ?? cfg.minLeads,
    minClosed: num(formData.get("minClosed")) ?? cfg.minClosed,
    scaleMinClosed: num(formData.get("scaleMinClosed")) ?? cfg.scaleMinClosed,
  };
  for (const [k, v] of formData.entries()) {
    if (k.startsWith("agent_")) { const n = num(v); if (n != null) next.confirmCostByAgent[k.slice(6)] = n; }
  }
  const usdt = num(formData.get("fx_usdt_mad"));
  await supabaseAdmin.from("app_settings").upsert([
    { key: "finance_config", value: JSON.stringify(next), category: "finance", label: "Réglages moteur financier" },
    { key: "fx_usdt_mad", value: usdt == null ? "" : String(usdt), category: "ads", label: "Prix réel d'1 USDT en DH (paiement pub)" },
  ] as never, { onConflict: "key" });
  revalidatePath("/admin/finance/produits");
}

/** Associe une campagne à un produit par son ID (stable) et ré-attribue sa dépense déjà importée. */
export async function mapCampaignToProduct(formData: FormData) {
  await requireRole(["super_admin", "admin"]);
  const platform = String(formData.get("platform") ?? "meta");
  const campaignId = String(formData.get("campaign_id") ?? "");
  const productId = String(formData.get("product_id") ?? "");
  if (!campaignId) return;
  if (productId === "__shared") {
    await supabaseAdmin.from("campaign_product_map" as never).upsert({ platform, campaign_id: campaignId, product_id: null, shares: {}, updated_at: new Date().toISOString() } as never, { onConflict: "platform,campaign_id" });
    await supabaseAdmin.from("ad_spend_detail" as never).update({ product_id: null, attribution: "shared" } as never).eq("platform", platform).eq("campaign_id", campaignId);
  } else if (productId) {
    await supabaseAdmin.from("campaign_product_map" as never).upsert({ platform, campaign_id: campaignId, product_id: productId, shares: null, updated_at: new Date().toISOString() } as never, { onConflict: "platform,campaign_id" });
    await supabaseAdmin.from("ad_spend_detail" as never).update({ product_id: productId, attribution: "mapped" } as never).eq("platform", platform).eq("campaign_id", campaignId);
  }
  revalidatePath("/admin/finance/pub");
  revalidatePath("/admin/finance/produits");
}

/** Réglages du Profit Controller (objectif % de rentabilité pub, plafonds de protection) — ne touche pas aux autres réglages. */
export async function saveControllerConfig(formData: FormData) {
  await requireRole(["super_admin", "admin"]);
  const cfg = await getFinanceConfig();
  const n = (k: string, d: number) => { const v = num(formData.get(k)); return v == null || v < 0 ? d : v; };
  const next = {
    ...cfg,
    adProfitTargetPct: n("adProfitTargetPct", cfg.adProfitTargetPct),
    testBudgetPerProduct: n("testBudgetPerProduct", cfg.testBudgetPerProduct),
    testBudgetPerCreative: n("testBudgetPerCreative", cfg.testBudgetPerCreative),
    maxLossPerDay: n("maxLossPerDay", cfg.maxLossPerDay),
    maxLossPerProduct: n("maxLossPerProduct", cfg.maxLossPerProduct),
    controllerDays: Math.max(1, Math.min(30, Math.round(n("controllerDays", cfg.controllerDays)))),
    maturityDays: Math.max(7, Math.min(45, Math.round(n("maturityDays", cfg.maturityDays)))),
    dailyBudgetCap: n("dailyBudgetCap", cfg.dailyBudgetCap),
    editorCostPerDelivered: n("editorCostPerDelivered", cfg.editorCostPerDelivered),
    simConfirmCost: n("simConfirmCost", cfg.simConfirmCost), simPackagingCost: n("simPackagingCost", cfg.simPackagingCost), simDeliveryCost: n("simDeliveryCost", cfg.simDeliveryCost),
    testWaveBudget: n("testWaveBudget", cfg.testWaveBudget), maxTestProducts: Math.max(1, Math.round(n("maxTestProducts", cfg.maxTestProducts))),
    maxTestAccounts: Math.max(1, Math.round(n("maxTestAccounts", cfg.maxTestAccounts))), testCreativesPerWave: Math.max(1, Math.round(n("testCreativesPerWave", cfg.testCreativesPerWave))),
    winnerMinClosed: Math.round(n("winnerMinClosed", cfg.winnerMinClosed)), winnerScalableMinClosed: Math.round(n("winnerScalableMinClosed", cfg.winnerScalableMinClosed)),
    winnerScalableMinCohorts: Math.max(1, Math.round(n("winnerScalableMinCohorts", cfg.winnerScalableMinCohorts))),
    // Charges fixes mensuelles : une ligne « libellé ; montant » par charge
    fixedCharges: String(formData.get("fixedCharges") ?? "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const i = l.lastIndexOf(";"); const label = (i >= 0 ? l.slice(0, i) : l).trim(); const monthly = Number((i >= 0 ? l.slice(i + 1) : "0").replace(/[^\d.,-]/g, "").replace(",", ".")) || 0;
      return { label: label.slice(0, 80), monthly: Math.max(0, monthly) };
    }),
  };
  await supabaseAdmin.from("app_settings").upsert([
    { key: "finance_config", value: JSON.stringify(next), category: "finance", label: "Réglages moteur financier" },
  ] as never, { onConflict: "key" });
  revalidatePath("/admin/finance/controller");
}
