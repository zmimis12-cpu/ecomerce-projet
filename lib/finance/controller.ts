/**
 * lib/finance/controller.ts — PROFIT CONTROLLER (lecture seule, aucune action sur les campagnes).
 *
 * Pour chaque campagne et chaque créatif (attribution fiable : utm_campaign / creative_code) :
 * CPL réel (pub ÷ commandes reçues) comparé au CPL cible (break-even ÷ (1 + objectif %)) et au break-even
 * du produit, calculés par le moteur (engine.ts) avec les taux HISTORIQUES du produit.
 * Résultat prévisionnel = commandes × break-even CPL − pub : une estimation, jamais un bénéfice garanti.
 */
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getProductFinance, getFinanceConfig, all } from "./data";
import { breakEven, targetsFromAdRoi, trafficLight, r2, type Light } from "./engine";

export interface CtrlLine {
  id: string; name: string; productId: string | null; productName: string; spend: number; leads: number; confirmed: number;
  cpl: number | null; cplTarget: number | null; cplBreakEven: number | null; light: Light; projected: number | null; spendToday: number; leadsToday: number;
}
export interface CtrlProduct {
  productId: string; name: string; light: Light; spend: number; spendToday: number; leads: number; leadsToday: number; cpl: number | null;
  cplTarget: number | null; cplBreakEven: number; cpaConfirmedTarget: number | null; cpaDeliveredTarget: number | null; cpaDeliveredBreakEven: number | null;
  q: number; c: number; closed: number; projected: number; projectedToday: number; testSpend: number; testRemaining: number; lossRoom: number;
  dailyAvgSpend: number; leadsNeeded: number | null; deliveriesNeeded: number | null; expectedNet: number | null; advice: string; profitableEvenWithFreeAds: boolean;
}
export interface CtrlAlert { level: "rouge" | "orange"; text: string }

const SHIPPED = new Set(["confirmed", "sent_to_delivery", "in_transit", "delivered", "paid", "exchanged", "returned", "refused_delivery"]);

export async function getProfitController() {
  const cfg = await getFinanceConfig();
  const nowMa = Date.now() + 3600_000;
  const today = new Date(nowMa).toISOString().slice(0, 10);
  const from = new Date(nowMa - (cfg.controllerDays - 1) * 86400_000).toISOString().slice(0, 10);
  const from90 = new Date(nowMa - 89 * 86400_000).toISOString().slice(0, 10);

  const [fin, spendRows, orders, cAds, creatives] = await Promise.all([
    getProductFinance({ from: from90, to: today, mode: "acquisition" }),
    all<{ campaign_id: string; campaign_name: string | null; ad_id: string; product_id: string | null; spend_mad: number; spend_date: string }>((a, b) =>
      supabaseAdmin.from("ad_spend_detail" as never).select("campaign_id, campaign_name, ad_id, product_id, spend_mad, spend_date").eq("platform", "meta").gte("spend_date", from).order("id").range(a, b)),
    all<{ status: string; created_at: string; creative_code: string | null; utm_campaign: string | null; customer_name: string | null; is_duplicate: boolean | null }>((a, b) =>
      supabaseAdmin.from("orders").select("status, created_at, creative_code, utm_campaign:metadata->>utm_campaign, customer_name, is_duplicate")
        .gte("created_at", `${from}T00:00:00+01:00`).order("created_at").range(a, b)),
    all<{ ad_id: string; creative_id: string }>((a, b) => supabaseAdmin.from("creative_ads").select("ad_id, creative_id").eq("platform", "meta").range(a, b)),
    all<{ id: string; code: string }>((a, b) => supabaseAdmin.from("creatives").select("id, code").range(a, b)),
  ]);

  const prod = new Map(fin.rows.map((r) => {
    const h = r.histRates; const c = h.c ?? 0, s = h.s ?? 0, d = h.d ?? 0;
    const be = breakEven(r.pf, c, s, d);
    return [r.product_id, { r, c, be, tg: targetsFromAdRoi(be, c, s, cfg.adProfitTargetPct) }] as const;
  }));
  const realOrders = orders.filter((o) => !/^TEST/i.test(o.customer_name ?? "") && !o.is_duplicate);
  const day = (iso: string) => new Date(new Date(iso).getTime() + 3600_000).toISOString().slice(0, 10);
  const codeOf = new Map(creatives.map((c) => [c.id, c.code]));
  const creativeOfAd = new Map(cAds.map((a) => [a.ad_id, codeOf.get(a.creative_id) ?? ""]));

  // ── agrégation par campagne et par créatif ──
  type Agg = { name: string; productId: string | null; spend: number; spendToday: number; leads: number; confirmed: number; leadsToday: number };
  const mk = (): Agg => ({ name: "", productId: null, spend: 0, spendToday: 0, leads: 0, confirmed: 0, leadsToday: 0 });
  const camp = new Map<string, Agg>(), cre = new Map<string, Agg>();
  for (const d of spendRows) {
    const a = camp.get(d.campaign_id) ?? mk(); a.name = d.campaign_name ?? d.campaign_id; a.productId = a.productId ?? d.product_id;
    a.spend += d.spend_mad; if (d.spend_date === today) a.spendToday += d.spend_mad; camp.set(d.campaign_id, a);
    const code = creativeOfAd.get(d.ad_id);
    if (code) { const c = cre.get(code) ?? mk(); c.name = code; c.productId = c.productId ?? d.product_id; c.spend += d.spend_mad; if (d.spend_date === today) c.spendToday += d.spend_mad; cre.set(code, c); }
  }
  for (const o of realOrders) {
    const conf = SHIPPED.has(o.status) ? 1 : 0, t = day(o.created_at) === today ? 1 : 0;
    if (o.utm_campaign && camp.has(o.utm_campaign)) { const a = camp.get(o.utm_campaign)!; a.leads++; a.confirmed += conf; a.leadsToday += t; }
    if (o.creative_code && cre.has(o.creative_code)) { const a = cre.get(o.creative_code)!; a.leads++; a.confirmed += conf; a.leadsToday += t; }
  }
  const line = (id: string, a: Agg): CtrlLine => {
    const p = a.productId ? prod.get(a.productId) : undefined;
    const be = p?.be.cplBreakEven ?? null;
    const lowData = !!p && p.r.histRates.closedCount < cfg.minClosed; // taux de livraison inconnu → pas de verdict
    const lt = lowData ? { light: "insuffisant" as Light, cpl: a.leads ? r2(a.spend / a.leads) : null } : be != null && be > 0 ? trafficLight(a.spend, a.leads, p?.tg?.cplTarget ?? null, be) : { light: "insuffisant" as Light, cpl: a.leads ? r2(a.spend / a.leads) : null };
    return { id, name: a.name, productId: a.productId, productName: p?.r.name ?? "Non attribué", spend: r2(a.spend), leads: a.leads, confirmed: a.confirmed, cpl: lt.cpl,
      cplTarget: p?.tg?.cplTarget ?? null, cplBreakEven: be, light: lt.light, projected: be != null ? r2(a.leads * be - a.spend) : null, spendToday: r2(a.spendToday), leadsToday: a.leadsToday };
  };
  const campaigns = [...camp].map(([id, a]) => line(id, a)).filter((l) => l.spend > 0).sort((a, b) => b.spend - a.spend);
  const creativesL = [...cre].map(([id, a]) => line(id, a)).filter((l) => l.spend > 0).sort((a, b) => b.spend - a.spend);

  // ── synthèse par produit + protection du capital ──
  const products: CtrlProduct[] = [];
  const alerts: CtrlAlert[] = [];
  for (const [pid, p] of prod) {
    const cs = campaigns.filter((l) => l.productId === pid);
    const spend = cs.reduce((t, l) => t + l.spend, 0);
    if (spend === 0 && !cs.length) continue;
    const spendToday = cs.reduce((t, l) => t + l.spendToday, 0);
    const leads = realOrders.filter((o) => cs.some((l) => l.id === o.utm_campaign)).length;
    const leadsToday = cs.reduce((t, l) => t + l.leadsToday, 0);
    const be = p.be, tg = p.tg;
    const lowData = p.r.histRates.closedCount < cfg.minClosed;
    const lt = lowData ? { light: "insuffisant" as Light, cpl: leads ? r2(spend / leads) : null } : trafficLight(spend, leads, tg?.cplTarget ?? null, be.cplBreakEven);
    const projected = r2(leads * be.cplBreakEven - spend);
    const projectedToday = r2(leadsToday * be.cplBreakEven - spendToday);
    const testSpend = campaigns.filter((l) => l.productId === pid && /test/i.test(l.name)).reduce((t, l) => t + l.spend, 0);
    const dailyAvg = spend / cfg.controllerDays;
    const closed = p.r.histRates.closedCount;
    const leadsNeeded = tg && tg.cplTarget > 0 ? r2(dailyAvg / tg.cplTarget) : null;
    let advice = "Données insuffisantes : ne pas décider, attendre plus de commandes.";
    if (lowData) advice = `Seulement ${closed} colis clôturés (< ${cfg.minClosed}) : taux de livraison inconnu, pas de verdict fiable.`;
    else if (!be.profitableEvenWithFreeAds) advice = "Marge négative même avec pub gratuite : revoir prix / coûts avant toute dépense.";
    else if (lt.light === "vert") advice = closed >= cfg.scaleMinClosed ? "VERT : scaling possible (+20 % max / 48–72 h) — validation Zack requise." : `VERT mais seulement ${closed} colis clôturés (< ${cfg.scaleMinClosed}) : maintenir, ne pas scaler encore.`;
    else if (lt.light === "orange") advice = "ORANGE : rentable mais sous l'objectif — maintenir, ne pas augmenter ; améliorer créatif / taux de confirmation.";
    else if (lt.light === "rouge") advice = "ROUGE : CPL > break-even — proposer pause ou réduction (validation Zack requise).";
    products.push({
      productId: pid, name: p.r.name, light: lt.light, spend: r2(spend), spendToday: r2(spendToday), leads, leadsToday, cpl: lt.cpl,
      cplTarget: tg?.cplTarget ?? null, cplBreakEven: be.cplBreakEven, cpaConfirmedTarget: tg?.cpaConfirmedTarget ?? null, cpaDeliveredTarget: tg?.cpaDeliveredTarget ?? null,
      cpaDeliveredBreakEven: be.cpaDeliveredBreakEven, q: be.q, c: p.c, closed, projected, projectedToday,
      testSpend: r2(testSpend), testRemaining: r2(cfg.testBudgetPerProduct - testSpend), lossRoom: r2(cfg.maxLossPerProduct + Math.min(0, projected)),
      dailyAvgSpend: r2(dailyAvg), leadsNeeded, deliveriesNeeded: leadsNeeded != null ? r2(leadsNeeded * be.q) : null,
      expectedNet: tg ? r2(leadsNeeded! * be.cplBreakEven - dailyAvg) : null, advice, profitableEvenWithFreeAds: be.profitableEvenWithFreeAds,
    });
    if (!lowData && -projected > cfg.maxLossPerProduct) alerts.push({ level: "rouge", text: `${p.r.name} : perte prévisionnelle ${Math.round(-projected)} DH sur ${cfg.controllerDays} j > plafond produit ${cfg.maxLossPerProduct} DH` });
    if (testSpend > cfg.testBudgetPerProduct) alerts.push({ level: "orange", text: `${p.r.name} : budget de test dépensé ${Math.round(testSpend)} DH > plafond ${cfg.testBudgetPerProduct} DH` });
    if (!lowData && !be.profitableEvenWithFreeAds) alerts.push({ level: "rouge", text: `${p.r.name} : marge négative même avec pub gratuite (taux historiques) — revoir prix/coûts` });
  }
  const lossToday = products.reduce((t, p) => t + Math.min(0, p.projectedToday), 0);
  if (-lossToday > cfg.maxLossPerDay) alerts.push({ level: "rouge", text: `Perte prévisionnelle du jour ${Math.round(-lossToday)} DH > plafond journalier ${cfg.maxLossPerDay} DH` });
  for (const l of campaigns) {
    if (l.light === "rouge" && l.leads === 0) alerts.push({ level: "rouge", text: `Campagne « ${l.name} » (${l.productName}) : ${Math.round(l.spend)} DH dépensés, 0 commande` });
    else if (l.light === "rouge") alerts.push({ level: "orange", text: `Campagne « ${l.name} » (${l.productName}) : CPL ${Math.round(l.cpl!)} DH > break-even ${Math.round(l.cplBreakEven!)} DH` });
  }
  for (const l of creativesL) if (l.light !== "vert" && l.spend > cfg.testBudgetPerCreative)
    alerts.push({ level: "orange", text: `Créatif ${l.name} (${l.productName}) : ${Math.round(l.spend)} DH > plafond test créatif ${cfg.testBudgetPerCreative} DH sans être VERT` });

  return { cfg, from, to: today, products, campaigns, creatives: creativesL, alerts, lossToday: r2(lossToday), spendTotal: r2(campaigns.reduce((t, l) => t + l.spend, 0)), reconciled: fin.spend.reconciled };
}
