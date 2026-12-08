/**
 * lib/finance/engine.ts — MOTEUR DE CALCUL FINANCIER COD (unique source des formules).
 *
 * Fonctions pures, sans accès base : le dashboard, les pages produit, le
 * simulateur et les exports appellent ces fonctions → mêmes résultats partout.
 * Toutes les valeurs sont en MAD. Un taux impossible (dénominateur 0) = null (« N/A »),
 * jamais 0 % ni 100 % inventé.
 */

// ── Types ───────────────────────────────────────────────────────────────────

/** Moment où le coût fournisseur devient dû. */
export type SupplierTerms = "delivered" | "shipped";

/** Fiche financière d'un produit (montants par commande, en MAD). */
export interface ProductFinance {
  /** P : revenu net moyen par commande LIVRÉE (après remises) */
  pricePerDelivered: number | null;
  /** C : coût fournisseur moyen par commande (unités × prix d'achat) */
  supplierCost: number | null;
  supplierTerms: SupplierTerms;
  /** CL : autres coûts d'une livraison réussie (frais transporteur, commission COD…) */
  deliveredCost: number;
  /** CE : coûts communs à chaque expédition (emballage, préparation…) */
  shipCost: number;
  /** CR : coût supplémentaire d'un échec de livraison (retour) */
  failCost: number;
  /** CC : coût par commande confirmée */
  confirmCost: number;
  /** CF : coût par lead */
  leadCost: number;
  /** Objectif de bénéfice par livrée (null = pas défini) */
  targetProfitPerDelivered: number | null;
}

/** Funnel d'une cohorte (commandes uniques, étapes réellement franchies). */
export interface Funnel {
  leads: number;
  confirmed: number;      // ont franchi « confirmé »
  shipped: number;        // ont été remises au transporteur
  delivered: number;      // livrées (payées ou non)
  paid: number;           // livrées ET réglées par le transporteur
  failed: number;         // échecs définitifs après expédition (retours, refus livraison, perdus)
  inTransit: number;      // expédiées, issue inconnue
  toShip: number;         // confirmées, actives, pas encore expédiées
  pendingLeads: number;   // leads pas encore traités (nouveau, pas de réponse…)
}

export type Rate = number | null; // ratio 0–1, null = N/A

// ── Utilitaires ─────────────────────────────────────────────────────────────

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const ratio = (a: number, b: number): Rate => (b > 0 ? a / b : null);
export const pct = (x: Rate) => (x == null ? null : r2(x * 100));
const div = (a: number, b: number): number | null => (b > 0 ? r2(a / b) : null);

/** Coût fournisseur ventilé selon le contrat : dû à la livraison ou à l'expédition. */
function supplierSplit(pf: ProductFinance) {
  const C = pf.supplierCost ?? 0;
  return pf.supplierTerms === "shipped"
    ? { perDelivered: 0, perShipped: C }
    : { perDelivered: C, perShipped: 0 };
}

// ── 1. Taux (formules exactes, base affichée) ───────────────────────────────

export function funnelRates(f: Funnel) {
  const closed = f.delivered + f.failed;
  return {
    confirmation: ratio(f.confirmed, f.leads),
    shipping: ratio(f.shipped, f.confirmed),
    deliveryClosed: ratio(f.delivered, closed),       // livraison sur colis clôturés
    deliveredOverShipped: ratio(f.delivered, f.shipped), // livré à date
    leadToDelivered: ratio(f.delivered, f.leads),
    confirmedToDelivered: ratio(f.delivered, f.confirmed),
    returnClosed: ratio(f.failed, closed),
    carrierPayment: ratio(f.paid, f.delivered),
    maturation: ratio(closed, f.shipped),
    closed,
  };
}

// ── 2. Coûts réellement engagés + résultat observé ──────────────────────────

export function observedResult(pf: ProductFinance, f: Funnel, adSpend: number, revenueDelivered?: number) {
  const sup = supplierSplit(pf);
  const revenue = revenueDelivered ?? (pf.pricePerDelivered ?? 0) * f.delivered;
  const supplier = sup.perDelivered * f.delivered + sup.perShipped * f.shipped;
  const confirmation = pf.confirmCost * f.confirmed;
  const shipping = pf.shipCost * f.shipped;
  const delivery = pf.deliveredCost * f.delivered;
  const returns = pf.failCost * f.failed;
  const leadCosts = pf.leadCost * f.leads;
  const nonAd = supplier + confirmation + shipping + delivery + returns + leadCosts;
  const result = revenue - nonAd - adSpend;
  return {
    revenue: r2(revenue), supplier: r2(supplier), confirmation: r2(confirmation), shipping: r2(shipping),
    delivery: r2(delivery), returns: r2(returns), leadCosts: r2(leadCosts),
    nonAdCosts: r2(nonAd), totalCosts: r2(nonAd + adSpend), adSpend: r2(adSpend),
    marginBeforeAds: r2(revenue - nonAd),
    result: r2(result),
    resultPerDelivered: div(result, f.delivered),
    marginPct: revenue > 0 ? r2(result / revenue * 100) : null,
    cpl: div(adSpend, f.leads),
    cpaConfirmed: div(adSpend, f.confirmed),
    cpaShipped: div(adSpend, f.shipped),
    cpaDelivered: div(adSpend, f.delivered),
    cpaPaid: div(adSpend, f.paid),
    roasDelivered: adSpend > 0 ? r2(revenue / adSpend) : null,
    roiAds: adSpend > 0 ? r2(result / adSpend * 100) : null,
  };
}

// ── 3. Break-even et cibles (formules du cahier des charges §11–12) ─────────

/** c = confirmation, s = expédition / confirmés, d = livraison finale / expédiés */
export function breakEven(pf: ProductFinance, c: number, s: number, d: number) {
  const sup = supplierSplit(pf);
  const P = pf.pricePerDelivered ?? 0;
  const q = c * s * d;
  // M = q(P − C − CL) − c·CC − c·s·CE − c·s·(1−d)·CR − CF
  const M = q * (P - sup.perDelivered - pf.deliveredCost)
    - c * pf.confirmCost
    - c * s * (pf.shipCost + sup.perShipped)
    - c * s * (1 - d) * pf.failCost
    - pf.leadCost;
  return {
    q: r2(q * 10000) / 10000,
    marginPerLead: r2(M),            // = CPL break-even
    cplBreakEven: r2(M),
    cpaConfirmedBreakEven: c > 0 ? r2(M / c) : null,
    cpaShippedBreakEven: c * s > 0 ? r2(M / (c * s)) : null,
    cpaDeliveredBreakEven: q > 0 ? r2(M / q) : null,
    profitableEvenWithFreeAds: M > 0,
  };
}

export function targets(be: ReturnType<typeof breakEven>, c: number, target: number | null) {
  if (target == null) return null;
  const cpl = be.cplBreakEven - be.q * target;
  return {
    cplTarget: r2(cpl),
    cpaConfirmedTarget: c > 0 ? r2(cpl / c) : null,
    cpaDeliveredTarget: be.cpaDeliveredBreakEven != null ? r2(be.cpaDeliveredBreakEven - target) : null,
  };
}

/**
 * Objectif de rentabilité publicitaire en % (bénéfice net ÷ pub, ex. 33,33 %).
 * Target CPL = break-even CPL ÷ (1 + objectif). Pour 52,08 DH et 33,33 % → 39,06 DH.
 */
export function targetsFromAdRoi(be: ReturnType<typeof breakEven>, c: number, s: number, roiPct: number | null) {
  if (roiPct == null || roiPct < 0 || be.cplBreakEven <= 0) return null;
  const k = 1 + roiPct / 100;
  const cpl = be.cplBreakEven / k;
  return {
    cplTarget: r2(cpl),
    cpaConfirmedTarget: c > 0 ? r2(cpl / c) : null,
    cpaShippedTarget: c * s > 0 ? r2(cpl / (c * s)) : null,
    cpaDeliveredTarget: be.cpaDeliveredBreakEven != null ? r2(be.cpaDeliveredBreakEven / k) : null,
  };
}

export type Light = "vert" | "orange" | "rouge" | "insuffisant";

/**
 * Feu tricolore sur le CPL (pub ÷ commandes reçues) d'une campagne / ad set / créatif.
 * VERT ≤ target · ORANGE ≤ break-even · ROUGE > break-even · INSUFFISANT si l'échantillon est trop petit
 * (dépense < 1,5 × break-even CPL et moins de minLeads commandes). Dépense ≥ 2 × break-even sans commande = ROUGE.
 */
export function trafficLight(spend: number, leads: number, cplTarget: number | null, cplBreakEven: number, minLeads = 5): { light: Light; cpl: number | null } {
  const cpl = leads > 0 ? r2(spend / leads) : null;
  if (cplBreakEven <= 0) return { light: "rouge", cpl };
  if (leads === 0) return { light: spend >= 2 * cplBreakEven ? "rouge" : "insuffisant", cpl };
  if (leads < minLeads && spend < 1.5 * cplBreakEven * leads) return { light: "insuffisant", cpl };
  if (cplTarget != null && cpl! <= cplTarget) return { light: "vert", cpl };
  return { light: cpl! <= cplBreakEven ? "orange" : "rouge", cpl };
}

/** Budget pub max (0 profit) et ROAS break-even pour un nombre de leads donné. */
export function budgetBreakEven(pf: ProductFinance, leads: number, c: number, s: number, d: number) {
  const be = breakEven(pf, c, s, d);
  const budget = be.marginPerLead * leads;
  const expectedRevenue = (pf.pricePerDelivered ?? 0) * leads * be.q;
  return { budget: r2(budget), expectedRevenue: r2(expectedRevenue), roasBreakEven: budget > 0 ? r2(expectedRevenue / budget) : null };
}

/** Taux de livraison minimum pour être rentable à un CPL donné (null si impossible). */
export function minDeliveryRate(pf: ProductFinance, c: number, s: number, cpl: number): Rate {
  const sup = supplierSplit(pf);
  const P = pf.pricePerDelivered ?? 0;
  const k = c * s * (P - sup.perDelivered - pf.deliveredCost + pf.failCost);
  if (k <= 0) return null;
  const need = cpl + c * pf.confirmCost + c * s * (pf.shipCost + sup.perShipped) + c * s * pf.failCost + pf.leadCost;
  const d = need / k;
  return d > 1 ? null : Math.max(0, r2(d * 10000) / 10000);
}

// ── 4. Simulateur de scénarios (taux de livraison configurable) ─────────────

export function scenario(pf: ProductFinance, leads: number, c: number, s: number, d: number, adSpend: number) {
  const sup = supplierSplit(pf);
  const P = pf.pricePerDelivered ?? 0;
  const confirmed = leads * c, shipped = confirmed * s, delivered = shipped * d, failed = shipped - delivered;
  const revenue = delivered * P;
  const supplier = delivered * sup.perDelivered + shipped * sup.perShipped;
  const logistics = confirmed * pf.confirmCost + shipped * pf.shipCost + delivered * pf.deliveredCost + leads * pf.leadCost;
  const returns = failed * pf.failCost;
  const result = revenue - supplier - logistics - returns - adSpend;
  const be = breakEven(pf, c, s, d);
  const bb = budgetBreakEven(pf, leads, c, s, d);
  return {
    deliveryRate: d, delivered: r2(delivered), revenue: r2(revenue), supplier: r2(supplier),
    logistics: r2(logistics), returns: r2(returns), adSpend: r2(adSpend), result: r2(result),
    resultPerDelivered: delivered > 0 ? r2(result / delivered) : null,
    ...be, targets: targets(be, c, pf.targetProfitPerDelivered),
    roasBreakEven: bb.roasBreakEven, budgetBreakEven: bb.budget,
    minDeliveryRate: leads > 0 ? minDeliveryRate(pf, c, s, adSpend / leads) : null,
  };
}

// ── 5. Prévision des commandes en attente ───────────────────────────────────

/** Seules les commandes NON clôturées reçoivent une probabilité. Les livrées restent acquises. */
export function forecastFunnel(f: Funnel, hist: { c: number; s: number; d: number }): Funnel {
  const extraShipped = f.toShip * hist.s + f.pendingLeads * hist.c * hist.s;
  const extraDelivered = (f.inTransit + extraShipped) * hist.d;
  const extraFailed = (f.inTransit + extraShipped) - extraDelivered;
  return {
    ...f,
    confirmed: f.confirmed + f.pendingLeads * hist.c,
    shipped: f.shipped + extraShipped,
    delivered: f.delivered + extraDelivered,
    failed: f.failed + extraFailed,
    inTransit: 0, toShip: 0, pendingLeads: 0,
  };
}

// ── 6. Statut économique du produit ─────────────────────────────────────────

export interface ClassifyConfig { minLeads: number; minClosed: number; minMaturation: number; breakEvenBand: number; scaleMinClosed: number }
export const DEFAULT_CLASSIFY: ClassifyConfig = { minLeads: 20, minClosed: 10, minMaturation: 0.6, breakEvenBand: 10, scaleMinClosed: 30 };

export type EconomicStatus =
  | "couts_incomplets" | "depenses_non_reconciliees" | "donnees_insuffisantes" | "en_maturation"
  | "deficitaire" | "break_even" | "rentable_sous_objectif" | "objectif_atteint" | "candidat_scaling";

export const STATUS_LABEL: Record<EconomicStatus, string> = {
  couts_incomplets: "Coûts financiers incomplets",
  depenses_non_reconciliees: "Dépenses non réconciliées",
  donnees_insuffisantes: "Données insuffisantes",
  en_maturation: "En attente de maturation",
  deficitaire: "Déficitaire",
  break_even: "Break-even",
  rentable_sous_objectif: "Rentable sous objectif",
  objectif_atteint: "Rentable — objectif atteint",
  candidat_scaling: "Candidat au scaling",
};

export function classify(
  pf: ProductFinance, f: Funnel, forecastResultPerDelivered: number | null,
  opts: { spendReconciled: boolean; cfg?: ClassifyConfig },
): EconomicStatus {
  const cfg = opts.cfg ?? DEFAULT_CLASSIFY;
  if (pf.pricePerDelivered == null || pf.supplierCost == null) return "couts_incomplets";
  if (!opts.spendReconciled) return "depenses_non_reconciliees";
  const rt = funnelRates(f);
  if (f.leads < cfg.minLeads || rt.closed < cfg.minClosed) return "donnees_insuffisantes";
  if ((rt.maturation ?? 0) < cfg.minMaturation) return "en_maturation";
  const v = forecastResultPerDelivered;
  if (v == null || v < -cfg.breakEvenBand) return "deficitaire";
  if (v <= cfg.breakEvenBand) return "break_even";
  const t = pf.targetProfitPerDelivered;
  if (t == null || v < t) return "rentable_sous_objectif";
  return rt.closed >= cfg.scaleMinClosed ? "candidat_scaling" : "objectif_atteint";
}
