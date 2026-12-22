/**
 * lib/finance/data.ts — charge les données réelles et les passe au moteur (engine.ts).
 *
 * 3 modes :
 *  - acquisition  : commandes CRÉÉES sur la période (+ leur devenir) face à la pub de la période ;
 *  - operationnel : événements de la période (confirmées / livrées / payées / retours à leur date) ;
 *  - tresorerie   : argent encaissé (virements transporteur) et dépensé (pub, fournisseur, confirmation).
 * Dates en heure du Maroc (UTC+1). La dépense Meta suit le jour du fuseau de chaque compte.
 */
import { orderConfirmCost, whatsappFee } from "@/lib/finance/confirm-cost";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  type Funnel, type ProductFinance, funnelRates, observedResult, breakEven, targets, budgetBreakEven,
  minDeliveryRate, forecastFunnel, classify, splitEditorCost, STATUS_LABEL, DEFAULT_CLASSIFY, r2, type ClassifyConfig,
} from "./engine";
import type { CostSnapshot } from "./snapshot";

export type FinanceMode = "acquisition" | "operationnel" | "tresorerie";
const TZ = "+01:00";
const DELIVERED = new Set(["delivered", "paid", "exchanged"]);
const FAILED = new Set(["returned", "refused_delivery"]);
const SHIPPED_ST = new Set(["sent_to_delivery", "in_transit", "delivered", "paid", "exchanged", "returned", "refused_delivery"]);
const PENDING = new Set(["new", "pending", "no_answer", "callback"]);

type O = {
  id: string; order_number: string; created_at: string; status: string; is_paid: boolean; paid_at: string | null;
  confirmed_at: string | null; delivered_at: string | null; total_amount_mad: number | null; actual_cod_collected_mad: number | null;
  actual_delivery_cost: number | null; expected_delivery_cost: number | null; assigned_to: string | null; is_exchange: boolean | null;
  fulfillment_type: string | null; metadata: Record<string, unknown> | null; cost_snapshot: CostSnapshot | null; customer_name: string | null; editor_earning_mad?: number | null;
};
type Prod = { id: string; name: string; sku: string | null; sale_price_mad: number; purchase_price_mad: number | null; packaging_cost_mad: number | null;
  shipping_cost_mad: number | null; supplier_terms: string | null; fail_cost_mad: number | null; lead_cost_mad: number | null; target_profit_per_delivered_mad: number | null };

export interface FinanceConfig extends ClassifyConfig {
  /** Tarif d'un message WhatsApp Utility facturable (DH) */
  waFeeMad: number;
  confirmCostDefault: number; confirmCostByAgent: Record<string, number>; targetProfitDefault: number | null;
  /** Profit Controller : objectif bénéfice net ÷ pub (%), plafonds de protection (DH), fenêtre d'analyse (jours) */
  adProfitTargetPct: number; testBudgetPerProduct: number; testBudgetPerCreative: number;
  maxLossPerDay: number; maxLossPerProduct: number; controllerDays: number; maturityDays: number; dailyBudgetCap: number;
  /** Montage vidéo : tarif actuel par livrée (sert d'ESTIMATION quand aucun gain n'est enregistré sur la commande) */
  editorCostPerDelivered: number;
  /** Valeurs de référence des NOUVELLES simulations / seuils (n'écrasent jamais les charges réelles historiques) */
  simConfirmCost: number; simPackagingCost: number; simDeliveryCost: number;
  /** Charges fixes mensuelles (DH) : libellé + montant, éditables dans le Profit Controller */
  fixedCharges: { label: string; monthly: number }[];
  /** Méthode de testing */
  testWaveBudget: number; maxTestProducts: number; maxTestAccounts: number; testCreativesPerWave: number;
  /** Statuts winner */
  winnerMinClosed: number; winnerScalableMinClosed: number; winnerScalableMinCohorts: number;
}

export async function getFinanceConfig(): Promise<FinanceConfig> {
  const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", "finance_config").maybeSingle();
  let v: Partial<FinanceConfig> = {};
  try { const raw = (data as { value?: unknown } | null)?.value; v = (typeof raw === "string" ? JSON.parse(raw) : raw) ?? {}; } catch { v = {}; }
  return { ...DEFAULT_CLASSIFY, confirmCostDefault: 6, confirmCostByAgent: {}, targetProfitDefault: null, waFeeMad: 0.23,
    adProfitTargetPct: 33.33, testBudgetPerProduct: 300, testBudgetPerCreative: 100, maxLossPerDay: 200, maxLossPerProduct: 400, controllerDays: 7, maturityDays: 14, dailyBudgetCap: 1960,
    editorCostPerDelivered: 15, simConfirmCost: 10, simPackagingCost: 5, simDeliveryCost: 35, fixedCharges: [],
    testWaveBudget: 300, maxTestProducts: 1, maxTestAccounts: 1, testCreativesPerWave: 4,
    winnerMinClosed: 30, winnerScalableMinClosed: 60, winnerScalableMinCohorts: 2, ...v } as FinanceConfig;
}

export async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const { data } = await build(i, i + 999);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

const inRange = (iso: string | null | undefined, from: string, to: string) => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= new Date(`${from}T00:00:00${TZ}`).getTime() && t < new Date(`${to}T00:00:00${TZ}`).getTime() + 86_400_000;
};

export async function getProductFinance(opts: { from: string; to: string; mode: FinanceMode }) {
  const { from, to, mode } = opts;
  const cfg = await getFinanceConfig();
  const [orders, items, prods, hist, detail, otherSpend, waLogs, waTpl] = await Promise.all([
    all<O>((a, b) => supabaseAdmin.from("orders").select("id, order_number, created_at, status, is_paid, paid_at, confirmed_at, delivered_at, total_amount_mad, actual_cod_collected_mad, actual_delivery_cost, expected_delivery_cost, assigned_to, is_exchange, fulfillment_type, metadata, cost_snapshot, customer_name, editor_earning_mad").order("created_at").range(a, b)),
    all<{ order_id: string; product_id: string | null; quantity: number | null }>((a, b) => supabaseAdmin.from("order_items").select("order_id, product_id, quantity").order("id").range(a, b)),
    supabaseAdmin.from("products").select("id, name, sku, sale_price_mad, purchase_price_mad, packaging_cost_mad, shipping_cost_mad, supplier_terms, fail_cost_mad, lead_cost_mad, target_profit_per_delivered_mad").then((r) => (r.data ?? []) as unknown as Prod[]),
    all<{ order_id: string; to_status: string; created_at: string }>((a, b) => supabaseAdmin.from("order_status_history").select("order_id, to_status, created_at").in("to_status", ["confirmed", "sent_to_delivery", "in_transit", "returned", "refused_delivery"]).order("id").range(a, b)),
    all<{ product_id: string | null; attribution: string; spend_mad: number; spend_date: string; spend_original: number; currency: string; fx_rate: number }>((a, b) => supabaseAdmin.from("ad_spend_detail" as never).select("product_id, attribution, spend_mad, spend_date, spend_original, currency, fx_rate").gte("spend_date", from).lte("spend_date", to).order("id").range(a, b)),
    all<{ product_id: string; spend_mad: number; platform: string }>((a, b) => supabaseAdmin.from("product_ad_spend").select("product_id, spend_mad, platform").neq("platform", "meta").gte("period_start", from).lte("period_end", to).order("id").range(a, b)),
    all<{ order_id: string | null; created_at: string }>((a, b) => supabaseAdmin.from("whatsapp_message_log").select("order_id, created_at").eq("message_type", "confirmation_template").eq("status", "sent").order("created_at").range(a, b)),
    supabaseAdmin.from("app_settings").select("value").eq("key", "whatsapp_template").maybeSingle().then((r) => !!((r.data as { value?: { name?: string } } | null)?.value?.name)),
  ]);
  const waByOrder = new Map<string, string[]>(); // commande → dates des messages facturables
  for (const l of waLogs) if (l.order_id) (waByOrder.get(l.order_id) ?? waByOrder.set(l.order_id, []).get(l.order_id)!).push(l.created_at);

  const real = orders.filter((o) => !/^TEST/i.test(o.customer_name ?? ""));
  const everConf = new Set<string>(), everShip = new Set<string>();
  const shipDate = new Map<string, string>(), failDate = new Map<string, string>();
  for (const h of hist) {
    if (h.to_status === "confirmed") everConf.add(h.order_id);
    else if (h.to_status === "sent_to_delivery" || h.to_status === "in_transit") { everShip.add(h.order_id); if (!shipDate.has(h.order_id)) shipDate.set(h.order_id, h.created_at); }
    else failDate.set(h.order_id, h.created_at);
  }
  const prodOf = new Map<string, { product_id: string; qty: number }[]>();
  for (const it of items) {
    if (!it.product_id) continue;
    const l = prodOf.get(it.order_id) ?? []; l.push({ product_id: it.product_id, qty: it.quantity ?? 1 }); prodOf.set(it.order_id, l);
  }
  const P = new Map(prods.map((p) => [p.id, p]));

  // ── coûts réels d'une commande (snapshot figé, sinon fiche actuelle) ──
  // Le snapshot n'est valable que si ses quantités = celles de la commande (qty modifiée après coup : 1 → 3 pièces) ;
  // sinon on retombe sur la fiche produit × quantité réelle.
  const snapFor = (o: O, pid: string) => {
    const snap = o.cost_snapshot?.items?.filter((i) => i.product_id === pid);
    if (!snap?.length) return snap;
    const real = prodOf.get(o.id)?.filter((x) => x.product_id === pid).reduce((s, x) => s + x.qty, 0) ?? 1;
    return snap.reduce((s, i) => s + i.qty, 0) === real ? snap : undefined;
  };
  const supplierCost = (o: O, pid: string) => {
    if (o.is_exchange) return 0; // échange = l'ancien produit revient en stock
    const snap = snapFor(o, pid);
    if (snap?.length) return snap.reduce((s, i) => s + (i.unit_purchase ?? 0) * i.qty, 0);
    const p = P.get(pid); return (p?.purchase_price_mad ?? 0) * (prodOf.get(o.id)?.find((x) => x.product_id === pid)?.qty ?? 1);
  };
  const packCost = (o: O, pid: string) => {
    const snap = snapFor(o, pid);
    if (snap?.length) return snap.reduce((s, i) => s + i.unit_packaging * i.qty, 0);
    return Number(P.get(pid)?.packaging_cost_mad ?? 0) * (prodOf.get(o.id)?.find((x) => x.product_id === pid)?.qty ?? 1);
  };
  const deliveryFee = (o: O) => o.fulfillment_type === "self_delivery"
    ? Math.max(0, Number((o.metadata as { self_delivery_fee?: unknown } | null)?.self_delivery_fee ?? 0) || 0)
    : Number(o.actual_delivery_cost ?? o.expected_delivery_cost ?? 35);
  const confirmCost = (o: O) => orderConfirmCost(o, cfg);
  // Part d'une commande multi-produits attribuée à un produit (au prorata des pièces)
  const share = (o: O, pid: string) => {
    const l = prodOf.get(o.id) ?? []; const tot = l.reduce((s, x) => s + x.qty, 0) || 1;
    return (l.find((x) => x.product_id === pid)?.qty ?? 0) / tot;
  };

  const isConf = (o: O) => everConf.has(o.id) || o.status === "confirmed" || SHIPPED_ST.has(o.status);
  const isShip = (o: O) => everShip.has(o.id) || SHIPPED_ST.has(o.status) || (o.status === "cancelled" && everShip.has(o.id));

  // Dépense par produit (Meta détaillée + Google/TikTok)
  const spendBy = new Map<string, number>();
  let spendTotal = 0, spendUnattributed = 0, spendShared = 0;
  for (const d of detail) {
    spendTotal += d.spend_mad;
    if (d.product_id) spendBy.set(d.product_id, (spendBy.get(d.product_id) ?? 0) + d.spend_mad);
    else if (d.attribution === "shared") spendShared += d.spend_mad;
    else spendUnattributed += d.spend_mad;
  }
  for (const s of otherSpend) { spendTotal += s.spend_mad; spendBy.set(s.product_id, (spendBy.get(s.product_id) ?? 0) + s.spend_mad); }
  const reconciled = spendTotal === 0 || (spendUnattributed + spendShared) / spendTotal < 0.05;

  const rows = prods.map((p) => {
    const mine = real.filter((o) => (prodOf.get(o.id) ?? []).some((x) => x.product_id === p.id));
    // Historique complet du produit → taux des cohortes clôturées (pour le break-even et la prévision)
    const closedHist = mine.filter((o) => DELIVERED.has(o.status) || FAILED.has(o.status));
    const decided = mine.filter((o) => !PENDING.has(o.status));
    const hc = decided.length ? decided.filter(isConf).length / decided.length : null;
    const confAll = mine.filter(isConf);
    const hs = confAll.length ? confAll.filter((o) => isShip(o) && o.status !== "confirmed").length / Math.max(1, confAll.filter((o) => o.status !== "confirmed").length) : null;
    const hd = closedHist.length ? closedHist.filter((o) => DELIVERED.has(o.status)).length / closedHist.length : null;

    // Cohorte / événements de la période
    let set: O[]; let f: Funnel;
    if (mode === "acquisition") {
      set = mine.filter((o) => inRange(o.created_at, from, to));
      f = {
        leads: set.length, confirmed: set.filter(isConf).length, shipped: set.filter(isShip).length,
        delivered: set.filter((o) => DELIVERED.has(o.status)).length, paid: set.filter((o) => DELIVERED.has(o.status) && o.is_paid).length,
        failed: set.filter((o) => FAILED.has(o.status) || (o.status === "cancelled" && everShip.has(o.id))).length,
        inTransit: set.filter((o) => o.status === "sent_to_delivery" || o.status === "in_transit").length,
        toShip: set.filter((o) => o.status === "confirmed").length,
        pendingLeads: set.filter((o) => PENDING.has(o.status)).length,
      };
    } else {
      set = mine;
      const del = mine.filter((o) => DELIVERED.has(o.status) && inRange(o.delivered_at ?? o.paid_at, from, to));
      const fail = mine.filter((o) => FAILED.has(o.status) && inRange(failDate.get(o.id), from, to));
      f = {
        leads: mine.filter((o) => inRange(o.created_at, from, to)).length,
        confirmed: mine.filter((o) => inRange(o.confirmed_at, from, to)).length,
        shipped: mine.filter((o) => inRange(shipDate.get(o.id), from, to)).length,
        delivered: del.length, paid: mine.filter((o) => o.is_paid && inRange(o.paid_at, from, to)).length,
        failed: fail.length, inTransit: 0, toShip: 0, pendingLeads: 0,
      };
    }

    const delivered = mode === "tresorerie"
      ? set.filter((o) => o.is_paid && inRange(o.paid_at, from, to))
      : mode === "operationnel"
        ? set.filter((o) => DELIVERED.has(o.status) && inRange(o.delivered_at ?? o.paid_at, from, to))
        : set.filter((o) => DELIVERED.has(o.status));
    const shippedSet = mode === "acquisition" ? set.filter(isShip) : set.filter((o) => inRange(shipDate.get(o.id), from, to));
    const confSet = mode === "acquisition" ? set.filter(isConf) : set.filter((o) => inRange(o.confirmed_at, from, to));

    const revenue = delivered.reduce((s, o) => s + Number(mode === "tresorerie" ? (o.actual_cod_collected_mad ?? o.total_amount_mad ?? 0) : (o.total_amount_mad ?? 0)) * share(o, p.id), 0);
    const supplierTot = delivered.reduce((s, o) => s + supplierCost(o, p.id), 0);
    const deliveryTot = delivered.reduce((s, o) => s + deliveryFee(o) * share(o, p.id), 0);
    const packTot = shippedSet.reduce((s, o) => s + packCost(o, p.id), 0);
    const confTot = confSet.reduce((s, o) => s + confirmCost(o) * share(o, p.id), 0);
    const ads = spendBy.get(p.id) ?? 0;
    // Frais WhatsApp : messages facturables des commandes de la période (acquisition = commande créée dans la période ; sinon message envoyé dans la période), au prorata des pièces
    const waMsgs = mine.reduce((s, o) => {
      const d = waByOrder.get(o.id); if (!d) return s;
      const n = mode === "acquisition" ? (inRange(o.created_at, from, to) ? d.length : 0) : d.filter((x) => inRange(x, from, to)).length;
      return s + n * share(o, p.id);
    }, 0);
    const waFeeTot = whatsappFee(waMsgs, cfg.waFeeMad);
    // Montage vidéo : réel connu (montant enregistré) vs estimé (aucun montant → tarif de référence), au prorata des pièces
    const edSplit = splitEditorCost(delivered.map((o) => (o.editor_earning_mad == null ? null : Number(o.editor_earning_mad) * share(o, p.id))), cfg.editorCostPerDelivered * 1);
    const missingCosts = p.purchase_price_mad == null;

    // Fiche équivalente (moyennes réelles = totaux ÷ nombres → le moteur reproduit les totaux)
    const fichePrice = delivered.length ? revenue / delivered.length : p.sale_price_mad;
    const pf: ProductFinance = {
      pricePerDelivered: fichePrice,
      supplierCost: missingCosts ? null : (delivered.length ? supplierTot / delivered.length : p.purchase_price_mad),
      supplierTerms: p.supplier_terms === "shipped" ? "shipped" : "delivered",
      deliveredCost: delivered.length ? deliveryTot / delivered.length : Number(p.shipping_cost_mad ?? 35),
      shipCost: shippedSet.length ? packTot / shippedSet.length : Number(p.packaging_cost_mad ?? 0),
      failCost: Number(p.fail_cost_mad ?? 0),
      confirmCost: confSet.length ? confTot / confSet.length : cfg.confirmCostDefault,
      leadCost: Number(p.lead_cost_mad ?? 0),
      waFee: f.leads ? waFeeTot / f.leads : 0,
      targetProfitPerDelivered: p.target_profit_per_delivered_mad ?? cfg.targetProfitDefault,
      editorCost: delivered.length ? edSplit.total / delivered.length : cfg.editorCostPerDelivered,
    };
    const fObs: Funnel = mode === "tresorerie" ? { ...f, delivered: delivered.length } : f;
    const obs = observedResult(pf, fObs, ads, revenue);
    const rates = funnelRates(f);
    const histRates = { c: hc ?? 0, s: hs ?? 0, d: hd ?? 0 };
    // Seuils/simulations = barème ACTUEL (confirmation + emballage facturés à la livraison). Résultats observés = charges réelles historiques (inchangées).
    const pfFwd: ProductFinance = { ...pf, waFee: Math.max(pf.waFee ?? 0, waTpl ? cfg.waFeeMad : 0), confirmCost: cfg.simConfirmCost, shipCost: cfg.simPackagingCost, deliveredCost: cfg.simDeliveryCost, chargesOnDelivery: true };
    const be = breakEven(pfFwd, histRates.c, histRates.s, histRates.d);
    const tg = targets(be, histRates.c, pf.targetProfitPerDelivered);
    const fc = mode === "acquisition" ? forecastFunnel(f, histRates) : f;
    const fcRes = mode === "acquisition" ? observedResult(pf, fc, ads, revenue + (fc.delivered - f.delivered) * (pf.pricePerDelivered ?? 0)) : obs;
    const status = classify(pf, f, fcRes.resultPerDelivered, { spendReconciled: reconciled, cfg });
    const bb = budgetBreakEven(pfFwd, f.leads, histRates.c, histRates.s, histRates.d);
    return {
      product_id: p.id, name: p.name, sku: p.sku, funnel: f, rates, ads: r2(ads),
      histRates: { c: hc, s: hs, d: hd, closedCount: closedHist.length },
      observed: obs, forecast: { delivered: r2(fc.delivered), result: fcRes.result, resultPerDelivered: fcRes.resultPerDelivered },
      breakEven: be, targets: tg, budgetBreakEven: bb,
      minDeliveryRate: f.leads ? minDeliveryRate(pfFwd, histRates.c, histRates.s, ads / f.leads) : null,
      receivable: r2(set.filter((o) => DELIVERED.has(o.status) && !o.is_paid).reduce((s, o) => s + Number(o.total_amount_mad ?? 0) * share(o, p.id) - deliveryFee(o) * share(o, p.id), 0)),
      potentialRevenue: r2(set.filter((o) => !["cancelled", "refused", "returned", "refused_delivery"].includes(o.status)).reduce((s, o) => s + Number(o.total_amount_mad ?? 0) * share(o, p.id), 0)),
      pf: { ...pf, pricePerDelivered: r2(pf.pricePerDelivered ?? 0), supplierCost: pf.supplierCost == null ? null : r2(pf.supplierCost), deliveredCost: r2(pf.deliveredCost), shipCost: r2(pf.shipCost), confirmCost: r2(pf.confirmCost) },
      pfFwd,
      editor: edSplit,
      missingCosts, status, statusLabel: STATUS_LABEL[status],
    };
  }).filter((r) => r.funnel.leads > 0 || r.ads > 0 || r.funnel.delivered > 0);

  return {
    mode, from, to, rows,
    spend: { total: r2(spendTotal), attributed: r2(spendTotal - spendUnattributed - spendShared), shared: r2(spendShared), unattributed: r2(spendUnattributed), reconciled },
    fx: detail.length ? { rate: detail[detail.length - 1].fx_rate } : null,
    config: cfg,
  };
}
