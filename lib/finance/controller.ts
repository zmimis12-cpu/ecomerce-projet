/**
 * lib/finance/controller.ts — PROFIT CONTROLLER (lecture seule, aucune action sur les campagnes).
 *
 * Taux de break-even = cohortes MÛRES (commandes créées il y a plus de `maturityDays` jours) :
 *   q = livrées ÷ TOUTES les commandes reçues (annulées, refusées, retournées, perdues, restées en transit = non livrées).
 * Réalisé = cohortes mûres (pub de leurs jours) · Prévisionnel = cohortes récentes (non mûres) · Encaissé = virements transporteur.
 * Statuts : CPL (pub ÷ commandes reçues) vs CPL cible = break-even ÷ (1 + objectif %).
 * Un résultat prévisionnel est une estimation, jamais un bénéfice garanti.
 */
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getProductFinance, getFinanceConfig, all } from "./data";
import { breakEven, targetsFromAdRoi, trafficLight, riskAllowance, currentLoss, targetBudget, breakEvenBudget, winnerStatus, r2, ratio, type Light, type WinnerStatus, type ProductFinance } from "./engine";

export interface CtrlLine {
  id: string; name: string; productId: string | null; productName: string; spend: number; leads: number; confirmed: number;
  cpl: number | null; cplTarget: number | null; cplBreakEven: number | null; light: Light; projected: number | null; spendToday: number; leadsToday: number; account: string;
  winner: WinnerStatus; matureClosed: number; realResult: number | null; cohorts: number;
}
export interface CtrlProduct {
  productId: string; name: string; light: Light; spend: number; spendToday: number; leads: number; leadsToday: number; cpl: number | null;
  cplTarget: number | null; cplBreakEven: number; cpaConfirmedTarget: number | null; cpaDeliveredTarget: number | null; cpaDeliveredBreakEven: number | null;
  q: number; closed: number; projected: number; projectedToday: number; testSpend: number; testRemaining: number; lossRoom: number;
  dailyAvgSpend: number; leadsNeeded: number | null; deliveriesNeeded: number | null; expectedNet: number | null; advice: string; profitableEvenWithFreeAds: boolean;
  lowData: boolean; winner: WinnerStatus; matureClosed: number; realResult: number | null;
  /** montage vidéo : réel connu vs estimé (cohorte mûre) */
  editor: { known: number; knownCount: number; estimated: number; estimatedCount: number; total: number } | null;
  /** justification du break-even */
  basis: {
    period: string; leads: number; confirmed: number; shipped: number; delivered: number; failed: number; stuck: number;
    c: number | null; s: number | null; d: number | null; qPct: number | null;
    recent: { period: string; leads: number; delivered: number; inTransit: number; pending: number; qPct: number | null };
    charges: { price: number; supplier: number | null; delivery: number; ship: number; confirm: number; fail: number; lead: number; editor?: number };
  };
  realised: number | null; forecastRecent: number | null; cashIn: number; receivable: number;
}
export interface CtrlAlert { level: "rouge" | "orange"; text: string }
export interface CtrlAccount { account: string; spend: number; spendToday: number; leads: number; margin: number; result: number }

const SHIPPED = new Set(["confirmed", "sent_to_delivery", "in_transit", "delivered", "paid", "exchanged", "returned", "refused_delivery"]);

export async function getProfitController(opts: { light?: boolean } = {}) {
  const cfg = await getFinanceConfig();
  const nowMa = Date.now() + 3600_000;
  const iso = (offsetDays: number) => new Date(nowMa - offsetDays * 86400_000).toISOString().slice(0, 10);
  const today = iso(0);
  const from = iso(cfg.controllerDays - 1);
  const matureTo = iso(cfg.maturityDays), matureFrom = iso(cfg.maturityDays + 89), recentFrom = iso(cfg.maturityDays - 1);

  const [fiche, lifeOrders, lifeSpend] = await Promise.all([
    supabaseAdmin.from("products").select("id, sale_price_mad, purchase_price_mad").then((r) => (r.data ?? []) as { id: string; sale_price_mad: number; purchase_price_mad: number | null }[]),
    opts.light ? Promise.resolve([] as { status: string; created_at: string; creative_code: string | null; utm_campaign: string | null; customer_name: string | null; is_duplicate: boolean | null }[]) :
      all<{ status: string; created_at: string; creative_code: string | null; utm_campaign: string | null; customer_name: string | null; is_duplicate: boolean | null }>((a, b) =>
        supabaseAdmin.from("orders").select("status, created_at, creative_code, utm_campaign:metadata->>utm_campaign, customer_name, is_duplicate").gte("created_at", "2026-06-01").order("created_at").range(a, b)),
    opts.light ? Promise.resolve([] as { campaign_id: string; ad_id: string; product_id: string | null; spend_mad: number; spend_date: string }[]) :
      all<{ campaign_id: string; ad_id: string; product_id: string | null; spend_mad: number; spend_date: string }>((a, b) =>
        supabaseAdmin.from("ad_spend_detail" as never).select("campaign_id, ad_id, product_id, spend_mad, spend_date").eq("platform", "meta").order("id").range(a, b)),
  ]);
  const [mature, recent, cash, spendRows, orders, cAds, creatives, otherSpend, pas] = await Promise.all([
    getProductFinance({ from: matureFrom, to: matureTo, mode: "acquisition" }),
    getProductFinance({ from: recentFrom, to: today, mode: "acquisition" }),
    getProductFinance({ from: iso(29), to: today, mode: "tresorerie" }),
    all<{ account_id: string; campaign_id: string; campaign_name: string | null; ad_id: string; product_id: string | null; spend_mad: number; spend_date: string }>((a, b) =>
      supabaseAdmin.from("ad_spend_detail" as never).select("account_id, campaign_id, campaign_name, ad_id, product_id, spend_mad, spend_date").eq("platform", "meta").gte("spend_date", from).order("id").range(a, b)),
    all<{ status: string; created_at: string; creative_code: string | null; utm_campaign: string | null; customer_name: string | null; is_duplicate: boolean | null }>((a, b) =>
      supabaseAdmin.from("orders").select("status, created_at, creative_code, utm_campaign:metadata->>utm_campaign, customer_name, is_duplicate")
        .gte("created_at", `${from}T00:00:00+01:00`).order("created_at").range(a, b)),
    all<{ ad_id: string; creative_id: string }>((a, b) => supabaseAdmin.from("creative_ads").select("ad_id, creative_id").eq("platform", "meta").range(a, b)),
    all<{ id: string; code: string }>((a, b) => supabaseAdmin.from("creatives").select("id, code").range(a, b)),
    all<{ product_id: string; spend_mad: number; platform: string }>((a, b) => supabaseAdmin.from("product_ad_spend").select("product_id, spend_mad, platform").neq("platform", "meta").gte("period_start", from).order("id").range(a, b)),
    all<{ spend_mad: number }>((a, b) => supabaseAdmin.from("product_ad_spend").select("spend_mad").eq("platform", "meta").gte("period_start", from).order("id").range(a, b)),
  ]);

  const recentBy = new Map(recent.rows.map((r) => [r.product_id, r]));
  const nameOf = new Map([...mature.rows, ...recent.rows].map((r) => [r.product_id, r.name]));
  const cashBy = new Map(cash.rows.map((r) => [r.product_id, r]));

  // ── taux de break-even = cohortes mûres ; toutes les commandes reçues au dénominateur ──
  // Seuils de référence = taux des cohortes mûres × CHARGES ACTUELLES (prix/achat de la fiche, confirmation, emballage, livraison, montage du tarif en vigueur).
  // Les charges réelles historiques restent dans `r` (résultats observés) : aucune réécriture rétroactive.
  const ficheOf = new Map(fiche.map((x) => [x.id, x]));
  const pfRefOf = (r: (typeof mature.rows)[number]): ProductFinance => {
    const fx = ficheOf.get(r.product_id);
    return { ...r.pf, pricePerDelivered: fx?.sale_price_mad ?? r.pf.pricePerDelivered, supplierCost: fx?.purchase_price_mad ?? r.pf.supplierCost,
      deliveredCost: cfg.simDeliveryCost, shipCost: cfg.simPackagingCost, confirmCost: cfg.simConfirmCost, failCost: r.pf.failCost, leadCost: r.pf.leadCost, editorCost: cfg.editorCostPerDelivered };
  };
  const prod = new Map(mature.rows.map((r) => {
    const f = r.funnel;
    const c = f.leads ? f.confirmed / f.leads : 0, s = f.confirmed ? f.shipped / f.confirmed : 0, d = f.shipped ? f.delivered / f.shipped : 0;
    const pfRef = pfRefOf(r);
    const be = breakEven(pfRef, c, s, d);
    return [r.product_id, { r, c, s, d, be, pfRef, tg: targetsFromAdRoi(be, c, s, cfg.adProfitTargetPct) }] as const;
  }));
  const realOrders = orders.filter((o) => !/^TEST/i.test(o.customer_name ?? "") && !o.is_duplicate);
  const day = (t: string) => new Date(new Date(t).getTime() + 3600_000).toISOString().slice(0, 10);
  const codeOf = new Map(creatives.map((c) => [c.id, c.code]));
  const creativeOfAd = new Map(cAds.map((a) => [a.ad_id, codeOf.get(a.creative_id) ?? ""]));

  // ── Winner financier : jamais sur le CPL seul. Cohortes mûres + résultat réel après livraison (charges actuelles) ──
  const DELIV = new Set(["delivered", "paid", "exchanged"]), FAILED = new Set(["returned", "refused_delivery"]);
  const matureEnd = new Date(`${matureTo}T23:59:59+01:00`).getTime();
  type LO = (typeof lifeOrders)[number];
  type Life = { pid: string | null; spendAll: number; spendMature: number; orders: LO[] };
  const newLife = (): Life => ({ pid: null, spendAll: 0, spendMature: 0, orders: [] });
  const lifeC = new Map<string, Life>(), lifeR = new Map<string, Life>(), lifeP = new Map<string, Life>();
  for (const d of lifeSpend) {
    const targets: Life[] = [lifeC.get(d.campaign_id) ?? newLife()]; lifeC.set(d.campaign_id, targets[0]);
    const code = creativeOfAd.get(d.ad_id);
    if (code) { const r = lifeR.get(code) ?? newLife(); lifeR.set(code, r); targets.push(r); }
    if (d.product_id) { const pp = lifeP.get(d.product_id) ?? newLife(); lifeP.set(d.product_id, pp); targets.push(pp); }
    for (const L of targets) { L.pid = L.pid ?? d.product_id; L.spendAll += d.spend_mad; if (d.spend_date <= matureTo) L.spendMature += d.spend_mad; }
  }
  for (const o of lifeOrders) {
    if (/^TEST/i.test(o.customer_name ?? "") || o.is_duplicate) continue;
    const c = o.utm_campaign ? lifeC.get(o.utm_campaign) : undefined; if (c) { c.orders.push(o); const pp = c.pid ? lifeP.get(c.pid) : undefined; if (pp) pp.orders.push(o); }
    const r = o.creative_code ? lifeR.get(o.creative_code) : undefined; if (r) r.orders.push(o);
  }
  const wcfg = { minLeads: cfg.minLeads, minClosedFinancial: cfg.winnerMinClosed, minClosedScalable: cfg.winnerScalableMinClosed, minCohortsScalable: cfg.winnerScalableMinCohorts, objectivePct: cfg.adProfitTargetPct };
  const evalLife = (L: Life | undefined): { winner: WinnerStatus; matureClosed: number; realResult: number | null; cohorts: number } => {
    const p = L?.pid ? prod.get(L.pid) : undefined;
    if (!L || !p) return { winner: "aucun", matureClosed: 0, realResult: null, cohorts: 0 };
    const mat = L.orders.filter((o) => new Date(o.created_at).getTime() <= matureEnd);
    const deliv = mat.filter((o) => DELIV.has(o.status)).length, failed = mat.filter((o) => FAILED.has(o.status)).length;
    const conf = mat.filter((o) => SHIPPED.has(o.status)).length, shipped = mat.filter((o) => SHIPPED.has(o.status) && o.status !== "confirmed").length;
    const pf = p.pfRef, unit = (pf.pricePerDelivered ?? 0) - (pf.supplierCost ?? 0) - pf.deliveredCost - (pf.editorCost ?? 0);
    const real = r2(deliv * unit - conf * pf.confirmCost - shipped * pf.shipCost - failed * pf.failCost - L.spendMature);
    const wk = new Map<string, number>();
    for (const o of mat) if (DELIV.has(o.status) || FAILED.has(o.status)) { const k = new Date(Math.floor((new Date(o.created_at).getTime() + 3600_000) / (7 * 86400_000)) * 7 * 86400_000).toISOString().slice(0, 10); wk.set(k, (wk.get(k) ?? 0) + 1); }
    const cohorts = [...wk.values()].filter((n) => n >= 5).length, closed = deliv + failed;
    return { winner: winnerStatus({ spend: L.spendAll, leads: L.orders.length, cplTarget: p.tg?.cplTarget ?? null, matureClosed: closed, realResult: closed ? real : null, cohorts, matureSpend: L.spendMature }, wcfg), matureClosed: closed, realResult: closed ? real : null, cohorts };
  };

  type Agg = { name: string; productId: string | null; account: string; spend: number; spendToday: number; leads: number; confirmed: number; leadsToday: number };
  const mk = (): Agg => ({ name: "", productId: null, account: "", spend: 0, spendToday: 0, leads: 0, confirmed: 0, leadsToday: 0 });
  const camp = new Map<string, Agg>(), cre = new Map<string, Agg>();
  for (const d of spendRows) {
    const a = camp.get(d.campaign_id) ?? mk(); a.name = d.campaign_name ?? d.campaign_id; a.productId = a.productId ?? d.product_id; a.account = d.account_id;
    a.spend += d.spend_mad; if (d.spend_date === today) a.spendToday += d.spend_mad; camp.set(d.campaign_id, a);
    const code = creativeOfAd.get(d.ad_id);
    if (code) { const c = cre.get(code) ?? mk(); c.name = code; c.productId = c.productId ?? d.product_id; c.account = d.account_id; c.spend += d.spend_mad; if (d.spend_date === today) c.spendToday += d.spend_mad; cre.set(code, c); }
  }
  let ordersUnmatched = 0;
  for (const o of realOrders) {
    const conf = SHIPPED.has(o.status) ? 1 : 0, t = day(o.created_at) === today ? 1 : 0;
    if (o.utm_campaign && camp.has(o.utm_campaign)) { const a = camp.get(o.utm_campaign)!; a.leads++; a.confirmed += conf; a.leadsToday += t; } else ordersUnmatched++;
    if (o.creative_code && cre.has(o.creative_code)) { const a = cre.get(o.creative_code)!; a.leads++; a.confirmed += conf; a.leadsToday += t; }
  }
  const lowOf = (pid: string | null) => { const p = pid ? prod.get(pid) : undefined; return !p || p.r.funnel.leads < cfg.minLeads || p.r.funnel.shipped < cfg.minClosed; };
  const line = (id: string, a: Agg, life?: Life): CtrlLine => {
    const p = a.productId ? prod.get(a.productId) : undefined;
    const be = p?.be.cplBreakEven ?? null;
    const lt = lowOf(a.productId) || be == null || be <= 0
      ? { light: "insuffisant" as Light, cpl: a.leads ? r2(a.spend / a.leads) : null }
      : trafficLight(a.spend, a.leads, p?.tg?.cplTarget ?? null, be);
    return { id, name: a.name, productId: a.productId, productName: p?.r.name ?? (a.productId ? nameOf.get(a.productId) ?? "Produit" : "Non attribué"), spend: r2(a.spend), leads: a.leads, confirmed: a.confirmed, cpl: lt.cpl,
      cplTarget: p?.tg?.cplTarget ?? null, cplBreakEven: be, light: lt.light, projected: be != null ? r2(a.leads * be - a.spend) : null, spendToday: r2(a.spendToday), leadsToday: a.leadsToday, account: a.account, ...evalLife(life) };
  };
  const campaigns = [...camp].map(([id, a]) => line(id, a, lifeC.get(id))).filter((l) => l.spend > 0).sort((a, b) => b.spend - a.spend);
  const creativesL = [...cre].map(([id, a]) => line(id, a, lifeR.get(id))).filter((l) => l.spend > 0).sort((a, b) => b.spend - a.spend);

  // ── synthèse par produit ──
  const products: CtrlProduct[] = [];
  const alerts: CtrlAlert[] = [];
  for (const [pid, p] of prod) {
    const cs = campaigns.filter((l) => l.productId === pid);
    if (!cs.length) continue;
    const spend = cs.reduce((t, l) => t + l.spend, 0), spendToday = cs.reduce((t, l) => t + l.spendToday, 0);
    const leads = cs.reduce((t, l) => t + l.leads, 0), leadsToday = cs.reduce((t, l) => t + l.leadsToday, 0);
    const be = p.be, tg = p.tg, f = p.r.funnel;
    const lowData = lowOf(pid);
    const lt = lowData ? { light: "insuffisant" as Light, cpl: leads ? r2(spend / leads) : null } : trafficLight(spend, leads, tg?.cplTarget ?? null, be.cplBreakEven);
    const projected = r2(leads * be.cplBreakEven - spend);
    const projectedToday = r2(leadsToday * be.cplBreakEven - spendToday);
    const testSpend = cs.filter((l) => /test/i.test(l.name)).reduce((t, l) => t + l.spend, 0);
    const dailyAvg = spend / cfg.controllerDays;
    const closed = f.delivered + f.failed;
    const leadsNeeded = tg && tg.cplTarget > 0 ? r2(dailyAvg / tg.cplTarget) : null;
    let advice = "Données insuffisantes : ne pas décider, attendre plus de commandes.";
    if (lowData) advice = `Cohorte mûre trop petite (${f.leads} commandes, ${f.shipped} expédiées) : pas de verdict fiable.`;
    else if (!be.profitableEvenWithFreeAds) advice = "Marge négative même avec pub gratuite : revoir prix / coûts avant toute dépense.";
    else if (lt.light === "vert") advice = closed >= cfg.scaleMinClosed ? "VERT : scaling possible (+20 % max / 48–72 h) — validation Zack requise." : `VERT mais seulement ${closed} colis clôturés (< ${cfg.scaleMinClosed}) : maintenir, ne pas scaler encore.`;
    else if (lt.light === "orange") advice = "ORANGE : rentable mais sous l'objectif — maintenir, ne pas augmenter.";
    else if (lt.light === "rouge") advice = "ROUGE : CPL > break-even — proposer pause ou réduction (validation Zack requise).";
    const rec = recentBy.get(pid), cr = cashBy.get(pid);
    products.push({
      productId: pid, name: p.r.name, light: lt.light, spend: r2(spend), spendToday: r2(spendToday), leads, leadsToday, cpl: lt.cpl,
      cplTarget: tg?.cplTarget ?? null, cplBreakEven: be.cplBreakEven, cpaConfirmedTarget: tg?.cpaConfirmedTarget ?? null, cpaDeliveredTarget: tg?.cpaDeliveredTarget ?? null,
      cpaDeliveredBreakEven: be.cpaDeliveredBreakEven, q: be.q, closed, projected, projectedToday,
      testSpend: r2(testSpend), testRemaining: r2(cfg.testWaveBudget - testSpend), lossRoom: r2(cfg.maxLossPerProduct + Math.min(0, projected)),
      dailyAvgSpend: r2(dailyAvg), leadsNeeded, deliveriesNeeded: leadsNeeded != null ? r2(leadsNeeded * be.q) : null,
      expectedNet: tg && leadsNeeded != null ? r2(leadsNeeded * be.cplBreakEven - dailyAvg) : null, advice, profitableEvenWithFreeAds: be.profitableEvenWithFreeAds, lowData,
      ...(() => { const e = evalLife(lifeP.get(pid)); return { winner: e.winner, matureClosed: e.matureClosed, realResult: e.realResult }; })(), editor: p.r.editor,
      basis: {
        period: `${matureFrom} → ${matureTo}`, leads: f.leads, confirmed: f.confirmed, shipped: f.shipped, delivered: f.delivered, failed: f.failed,
        stuck: Math.max(0, f.shipped - f.delivered - f.failed),
        c: ratio(f.confirmed, f.leads), s: ratio(f.shipped, f.confirmed), d: ratio(f.delivered, f.shipped), qPct: f.leads ? r2(f.delivered / f.leads * 100) : null,
        recent: { period: `${recentFrom} → ${today}`, leads: rec?.funnel.leads ?? 0, delivered: rec?.funnel.delivered ?? 0, inTransit: rec?.funnel.inTransit ?? 0, pending: rec?.funnel.pendingLeads ?? 0,
          qPct: rec && rec.funnel.leads ? r2(rec.funnel.delivered / rec.funnel.leads * 100) : null },
        charges: { price: p.pfRef.pricePerDelivered ?? 0, supplier: p.pfRef.supplierCost, delivery: p.pfRef.deliveredCost, ship: p.pfRef.shipCost, confirm: p.pfRef.confirmCost, fail: p.pfRef.failCost, lead: p.pfRef.leadCost, editor: p.pfRef.editorCost ?? 0 },
      },
      realised: p.r.observed.result, forecastRecent: rec ? rec.forecast.result : null, cashIn: r2(cr?.observed.revenue ?? 0), receivable: r2((p.r.receivable ?? 0) + (rec?.receivable ?? 0)),
    });
    if (!lowData && -projected > cfg.maxLossPerProduct) alerts.push({ level: "rouge", text: `${p.r.name} : perte prévisionnelle ${Math.round(-projected)} DH sur ${cfg.controllerDays} j > plafond produit ${cfg.maxLossPerProduct} DH` });
    if (testSpend > cfg.testWaveBudget) alerts.push({ level: "orange", text: `${p.r.name} : budget de test dépensé ${Math.round(testSpend)} DH > plafond ${cfg.testWaveBudget} DH` });
    if (!lowData && !be.profitableEvenWithFreeAds) alerts.push({ level: "rouge", text: `${p.r.name} : marge négative même avec pub gratuite (taux des cohortes mûres) — revoir prix/coûts` });
  }
  for (const pid of new Set(campaigns.filter((l) => l.productId && !prod.has(l.productId)).map((l) => l.productId!))) {
    const cs = campaigns.filter((l) => l.productId === pid);
    const spend = cs.reduce((t, l) => t + l.spend, 0), leads = cs.reduce((t, l) => t + l.leads, 0);
    const rec = recentBy.get(pid);
    products.push({
      productId: pid, name: nameOf.get(pid) ?? "Produit", light: "insuffisant", spend: r2(spend), spendToday: r2(cs.reduce((t, l) => t + l.spendToday, 0)), leads,
      leadsToday: cs.reduce((t, l) => t + l.leadsToday, 0), cpl: leads ? r2(spend / leads) : null, cplTarget: null, cplBreakEven: 0, cpaConfirmedTarget: null, cpaDeliveredTarget: null,
      cpaDeliveredBreakEven: null, q: 0, closed: 0, projected: 0, projectedToday: 0, testSpend: r2(cs.filter((l) => /test/i.test(l.name)).reduce((t, l) => t + l.spend, 0)),
      testRemaining: r2(cfg.testWaveBudget - cs.filter((l) => /test/i.test(l.name)).reduce((t, l) => t + l.spend, 0)), lossRoom: cfg.maxLossPerProduct, dailyAvgSpend: r2(spend / cfg.controllerDays),
      leadsNeeded: null, deliveriesNeeded: null, expectedNet: null, advice: `Produit trop récent : aucune cohorte mûre (${cfg.maturityDays} j) → pas de break-even fiable. Plafond de test ${cfg.testWaveBudget} DH.`,
      profitableEvenWithFreeAds: true, lowData: true, winner: "aucun", matureClosed: 0, realResult: null, editor: null,
      basis: { period: "—", leads: 0, confirmed: 0, shipped: 0, delivered: 0, failed: 0, stuck: 0, c: null, s: null, d: null, qPct: null,
        recent: { period: `${recentFrom} → ${today}`, leads: rec?.funnel.leads ?? 0, delivered: rec?.funnel.delivered ?? 0, inTransit: rec?.funnel.inTransit ?? 0, pending: rec?.funnel.pendingLeads ?? 0, qPct: null },
        charges: { price: rec?.pf.pricePerDelivered ?? 0, supplier: rec?.pf.supplierCost ?? null, delivery: rec?.pf.deliveredCost ?? 0, ship: rec?.pf.shipCost ?? 0, confirm: rec?.pf.confirmCost ?? 0, fail: rec?.pf.failCost ?? 0, lead: rec?.pf.leadCost ?? 0 } },
      realised: null, forecastRecent: rec ? rec.forecast.result : null, cashIn: 0, receivable: r2(rec?.receivable ?? 0),
    });
    if (cs.reduce((t, l) => t + l.spend, 0) > cfg.testWaveBudget) alerts.push({ level: "orange", text: `${nameOf.get(pid) ?? "Produit"} (sans cohorte mûre) : ${Math.round(spend)} DH dépensés > plafond de test ${cfg.testWaveBudget} DH, ${leads} commande(s)` });
  }
  // Résultat net prévisionnel GLOBAL du jour (tous produits, dépenses non attribuées incluses) → perte déjà prévue
  const spendTodayAll = r2(campaigns.reduce((t, l) => t + l.spendToday, 0));
  const netToday = r2(campaigns.reduce((t, l) => t + l.leadsToday * (l.cplBreakEven ?? 0), 0) - spendTodayAll);
  const lossToday = -currentLoss(netToday);
  if (-lossToday > cfg.maxLossPerDay) alerts.push({ level: "rouge", text: `Perte prévisionnelle du jour ${Math.round(-lossToday)} DH > plafond journalier ${cfg.maxLossPerDay} DH` });
  for (const l of campaigns) {
    if (l.light === "rouge" && l.leads === 0) alerts.push({ level: "rouge", text: `Campagne « ${l.name} » (${l.productName}) : ${Math.round(l.spend)} DH dépensés, 0 commande` });
    else if (l.light === "rouge") alerts.push({ level: "orange", text: `Campagne « ${l.name} » (${l.productName}) : CPL ${Math.round(l.cpl!)} DH > break-even ${Math.round(l.cplBreakEven!)} DH` });
  }
  for (const l of creativesL) if (l.light !== "vert" && l.light !== "insuffisant" && l.spend > cfg.testBudgetPerCreative)
    alerts.push({ level: "orange", text: `Créatif ${l.name} (${l.productName}) : ${Math.round(l.spend)} DH > plafond test créatif ${cfg.testBudgetPerCreative} DH sans être VERT` });

  // ── contrôleur GLOBAL (tous comptes Meta + autres plateformes, tous produits) ──
  const metaTotal = spendRows.reduce((t, d) => t + d.spend_mad, 0);
  const metaAttributed = spendRows.filter((d) => d.product_id).reduce((t, d) => t + d.spend_mad, 0);
  const unmapped = campaigns.filter((l) => !l.productId).map((l) => ({ id: l.id, name: l.name, spend: l.spend }));
  const other = otherSpend.reduce((t, d) => t + d.spend_mad, 0);
  const adsTotal = metaTotal + other;
  const marginBefore = r2(products.reduce((t, p) => t + p.leads * p.cplBreakEven, 0));
  const goalProfit = r2(adsTotal * cfg.adProfitTargetPct / 100);
  const forecast = r2(marginBefore - adsTotal);
  const missing = r2(Math.max(0, adsTotal + goalProfit - marginBefore));
  const decision = forecast < 0 ? "Suspendre les nouveaux tests, ne rien scaler : le prévisionnel est négatif."
    : forecast < goalProfit ? "Pas de nouveau test : rentable mais sous l'objectif — améliorer l'existant avant d'élargir."
      : "Objectif atteint en prévision : nouveaux tests autorisés dans les plafonds, scaling seulement des VERTS validés.";
  const accMap = new Map<string, CtrlAccount>();
  for (const l of campaigns) {
    const a = accMap.get(l.account) ?? { account: l.account, spend: 0, spendToday: 0, leads: 0, margin: 0, result: 0 };
    a.spend += l.spend; a.spendToday += l.spendToday; a.leads += l.leads; a.margin += l.leads * (l.cplBreakEven ?? 0); accMap.set(l.account, a);
  }
  const accounts = [...accMap.values()].map((a) => ({ ...a, spend: r2(a.spend), spendToday: r2(a.spendToday), margin: r2(a.margin), result: r2(a.margin - a.spend) })).sort((a, b) => b.spend - a.spend);
  const spendToday = r2(campaigns.reduce((t, l) => t + l.spendToday, 0));
  const riskRoom = riskAllowance(cfg.maxLossPerDay, netToday);
  const testCamps = campaigns.filter((l) => /test/i.test(l.name));
  const testWaveSpent = r2(testCamps.reduce((t, l) => t + l.spend, 0));
  const testsRoom = r2(Math.max(0, Math.min(riskRoom, cfg.testWaveBudget - testWaveSpent)));
  // plafond de dépense ≠ budget rentable : le plafond restant est seulement une limite haute, jamais une capacité de scaling
  const profitableRoom = r2(Math.max(0, cfg.dailyBudgetCap - spendToday));
  const targetBudgetTotal = r2(products.reduce((t, p) => t + (targetBudget(p.leads, p.cplTarget) ?? 0), 0));
  const breakEvenBudgetTotal = r2(products.reduce((t, p) => t + breakEvenBudget(p.leads, p.cplBreakEven), 0));
  const overTarget = r2(Math.max(0, adsTotal - targetBudgetTotal));
  const potentialLossNow = r2(Math.max(0, adsTotal - breakEvenBudgetTotal));
  const fixedMonthly = r2((cfg.fixedCharges ?? []).reduce((t, c) => t + (Number(c.monthly) || 0), 0));
  const fixedWindow = r2(fixedMonthly * cfg.controllerDays / 30);
  const testingProductsToday = new Set(testCamps.filter((l) => l.spendToday > 0 && l.productId).map((l) => l.productId));
  const testingAccountsToday = new Set(testCamps.filter((l) => l.spendToday > 0).map((l) => l.account));
  if (testingProductsToday.size > cfg.maxTestProducts) alerts.push({ level: "rouge", text: `Méthode de testing : ${testingProductsToday.size} produits testés aujourd'hui (max ${cfg.maxTestProducts})` });
  if (testingAccountsToday.size > cfg.maxTestAccounts) alerts.push({ level: "rouge", text: `Méthode de testing : ${testingAccountsToday.size} comptes de test actifs aujourd'hui (max ${cfg.maxTestAccounts})` });
  if (testWaveSpent > cfg.testWaveBudget) alerts.push({ level: "orange", text: `Vague de test : ${Math.round(testWaveSpent)} DH dépensés > budget initial ${cfg.testWaveBudget} DH` });
  const greenSpendToday = r2(campaigns.filter((l) => l.light === "vert" || l.light === "orange").reduce((t, l) => t + l.spendToday, 0));
  const dashMeta = r2(pas.reduce((t, d) => t + d.spend_mad, 0));

  // réalisé / prévisionnel / encaissé (tous produits)
  const sum = (f: (p: CtrlProduct) => number | null) => r2(products.reduce((t, p) => t + (f(p) ?? 0), 0));
  const matureAll = r2(mature.rows.reduce((t, r) => t + (r.observed.result ?? 0), 0));
  const recentAll = r2(recent.rows.reduce((t, r) => t + r.forecast.result, 0));
  const cashAll = r2(cash.rows.reduce((t, r) => t + (r.observed.revenue ?? 0), 0));

  return {
    cfg, from, to: today, matureFrom, matureTo, recentFrom, products, campaigns, creatives: creativesL, alerts, accounts,
    lossToday: r2(lossToday), spendTotal: r2(campaigns.reduce((t, l) => t + l.spend, 0)),
    global: { adsTotal: r2(adsTotal), metaTotal: r2(metaTotal), metaAttributed: r2(metaAttributed), other: r2(other), unmapped, dashMeta, ordersUnmatched, ordersWindow: realOrders.length,
      marginBefore, goalProfit, forecast, missing, decision, spendToday, riskRoom, testsRoom, profitableRoom, greenSpendToday,
      netToday, targetBudgetTotal, breakEvenBudgetTotal, overTarget, potentialLossNow, testWaveSpent, fixedMonthly, fixedWindow, netAfterFixed: r2(forecast - fixedWindow),
      testingProducts: testingProductsToday.size, testingAccounts: testingAccountsToday.size },
    pnl: { realisedMature: matureAll, forecastRecent: recentAll, cashIn: cashAll, receivable: sum((p) => p.receivable), matureSpend: mature.spend.total, recentSpend: recent.spend.total,
      matureReconciled: mature.spend.reconciled },
  };
}
