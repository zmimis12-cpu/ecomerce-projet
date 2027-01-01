/**
 * lib/dashboard/queries.ts
 * Server-side dashboard data queries — Real Finance System.
 * All finance data requires manager+ role — enforced by callers.
 */
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fallbackImages } from "@/lib/products/fallback-images";
import { normalizeCity, getExpectedDeliveryCost } from "@/lib/delivery/reconciliation-utils";

export interface DashboardSummary {
  total_leads:            number;
  confirmed_count:        number;
  sent_to_delivery_count: number;
  in_transit_count:       number;
  delivered_count:        number;
  paid_count:             number;
  returned_count:         number;
  refused_count:          number;
  no_answer_count:        number;
  cancelled_count:        number;
  cancelled_after_confirm: number; // Annulés après avoir été confirmés (pour le taux d'annulation)
  shipped_count:           number; // Expédiés (envoyés à la livraison, quelle que soit la suite)
  estimated_revenue:      number;
  real_revenue:           number;
  estimated_profit:       number;
  real_profit:            number;
  total_cogs:             number;
  total_delivery_cost:    number;
  total_return_losses:    number;
  pending_collection:     number;
  net_a_recevoir:         number;
  /** Net à recevoir par société de livraison (livrées non payées, après frais) */
  net_a_recevoir_by_carrier?: { carrier: "digylog" | "speedaf" | "self"; label: string; amount: number; count: number }[];
  net_collected:          number;  // Argent déjà collecté par Digylog, net des frais de livraison
  self_delivery_count:    number;  // Commandes livrées par un livreur propre (pas Digylog)
  self_delivery_revenue:  number;
  digylog_count:          number;
  speedaf_count?:         number;
  total_ads_spend:        number;  // Meta (réel, synced) + TikTok/Google/autre (saisie manuelle)
  ads_spent_info?:        number;  // dépense pub (Meta Ads Manager) — info
  ads_charged_meta?:      number;  // prélevé réellement par Meta (MAD, TVA incluse)
  ads_charged_error?:     string | null;
  real_profit_net_ads:    number;  // real_profit - total_ads_spend
  total_call_center_cost: number;  // commissions agents sur commandes payées de la période
  total_other_expenses:   number;  // domaine, abonnements, etc. (table expenses)
  true_final_profit:      number;  // TOUTES les livrées (payées + en attente de virement) − pub réelle − call center − éditeurs
  profit_encaisse?:       number;  // ancien calcul : seulement les commandes déjà payées
  real_profit_before_ads: number;  // profit des commandes payées AVANT pub et confirmation
  pending_profit:         number;  // marge des commandes livrées non payées + en transit (pas encore encaissée)
  pending_orders_count:   number;
  total_editor_cost:      number;  // gains éditeurs vidéo sur commandes payées
  transit_margin:         number;  // info : marge possible des commandes en transit (NON comptée)
  transit_count:          number;
  confirmation_rate:      number;  // Confirmés / Leads
  cancellation_rate:      number;  // Annulés après confirmation / Confirmés
  shipping_rate:          number;  // Expédiés / Confirmés
  delivery_rate:          number;  // Livrés / Expédiés
  return_rate:            number;  // Retours / Expédiés
  // New real finance fields
  total_delivery_margin:  number;  // +10 MAD per Casa order
  total_delivery_overcharge: number; // Digylog overcharged us
  casa_orders_count:      number;
  net_margin_pct:         number;
  roi:                    number;
  // ── Calcul e-commerce COD (04/12) ──
  profit_total_livre:     number; // toutes les livrées (payées + à recevoir) − pub − confirmation − éditeurs
  marge_par_livree:       number; // DH, avant pub (après produit, emballage, livraison, confirmation, éditeurs)
  livrees_par_commande:   number; // livrées ÷ commandes terminées (hors commandes encore en cours)
  cpa_breakeven:          number; // DH de pub max par commande pour 0 profit
  cpa_cible_5050:         number; // DH : moitié de la marge pour la pub, moitié pour le profit
  cpa_actuel:             number; // DH : pub ÷ commandes reçues
  pub_par_livree:         number; // DH : pub ÷ livrées
  roas:                   number; // CA livré ÷ pub
  roas_breakeven:         number; // ROAS minimum pour 0 profit
  finished_ship_count:    number; // colis clôturés (livrés + retours + perdus)
  open_ship_count:        number; // colis expédiés encore en route
  delivered_over_shipped: number | null; // % livrés ÷ expédiés à date
  delivered_over_leads:   number | null; // % livrés ÷ leads
  maturation_rate:        number | null; // % colis clôturés ÷ expédiés
}

export interface FinanceAnomaly {
  id:              string;
  order_id:        string;
  tracking_number: string | null;
  anomaly_type:    string;
  expected_value:  number;
  actual_value:    number;
  difference:      number;
  description:     string | null;
  resolved:        boolean;
  created_at:      string;
}

export interface ProductPerformance {
  product_id:          string;
  product_name:        string;
  sku:                 string;
  image_url:           string | null;
  sale_price_mad:      number;
  total_cost_mad:      number;
  unit_profit:         number;
  ads_cost_mad:        number;
  is_real_ad_spend:    boolean;
  lead_count:          number;
  confirmed_count:     number;
  cancelled_after_confirm: number;
  shipped_count:       number;
  delivered_count:     number;
  returned_count:      number;
  refused_count:       number;
  confirmation_rate:   number;  // Confirmés / Leads
  cancellation_rate:   number;  // Annulés après confirmation / Confirmés
  shipping_rate:       number;  // Expédiés / Confirmés
  delivery_rate:       number;  // Livrés / Expédiés
  refusal_rate:        number;  // Retours / Expédiés
  total_revenue:       number;
  real_revenue:        number;
  estimated_profit:    number;
  real_profit:         number;
  total_cogs:          number;
  total_delivery_cost: number;
  return_losses:       number;
  real_margin_pct:     number;
  performance_status:  "profitable" | "losing" | "needs_review" | "no_data";
  // Ads budget analysis columns
  ads_total:           number;   // Total dépensé en pub pour ce produit (réel ou estimé)
  ads_max_estimation:  number;   // Budget max estimé (marge × taux_conf × taux_livr)
  ads_max_real:        number;   // Budget max réel ajusté avec vrais taux
  cost_per_delivered:  number;   // Coût ads par commande livrée
  cost_per_lead:       number;   // Coût ads par lead
  ads_live:            number | null; // Spend live du jour depuis l'API (null = non connecté)
  marge_par_livree:    number; // DH avant pub (réelle si livrées, sinon fiche)
  livrees_par_commande: number; // livrées ÷ commandes terminées (0–1)
  cpa_breakeven:       number; // DH de pub max par commande (0 profit)
  cpa_cible_5050:      number; // DH : 50 % marge pub / 50 % profit
  en_cours_count:      number; // commandes pas encore terminées (nouvelles, confirmées, en route…)
  finished_count:      number; // colis terminés (livrés + retours + perdus)
}

export interface DailyFinance {
  day:               string;
  leads:             number;
  confirmed:         number;
  delivered:         number;
  returned:          number;
  estimated_revenue: number;
  real_revenue:      number;
  estimated_profit:  number;
  real_profit:       number;
}

export interface DeliveryClaim {
  id:                       string;
  order_number:             string;
  customer_name:            string;
  customer_phone:           string;
  delivery_tracking_number: string | null;
  total_amount_mad:         number;
  status:                   string;
  is_paid:                  boolean;
  return_cost_mad:          number;
  delivery_cost_real_mad:   number;
  claim_amount:             number;
  claim_type:               "pending_collection" | "return_claim" | "other";
  updated_at:               string;
}

export interface DateFilter {
  from: string;
  to:   string;
  storeId?:   string;
  providerId?: string;
}

// ── Ad spend breakdown by platform (Meta/TikTok/Google/Non attribué) ────────
export interface AdSpendPlatformRow {
  platform: string;
  label: string;
  matched_mad: number;    // attribué à un produit
  unmatched_mad: number;  // pas attribué (campagne sans SKU/assignation)
  total_mad: number;
}

const PLATFORM_LABELS: Record<string, string> = {
  meta: "Meta", tiktok: "TikTok", google: "Google Ads", other: "Autre",
};

/** Lit une table filtrée par une longue liste d'IDs, par lots de 150 en parallèle (URL trop longue sinon). */
async function inChunks<T>(ids: string[], run: (chunk: string[]) => PromiseLike<{ data: unknown[] | null }>): Promise<T[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
  const res = await Promise.all(chunks.map((c) => run(c)));
  return res.flatMap((r) => (r.data ?? []) as T[]);
}

export async function getAdSpendByPlatform(filter?: DateFilter): Promise<{
  rows: AdSpendPlatformRow[];
  grand_total: number;
}> {
  let matchedQ   = supabaseAdmin.from("product_ad_spend").select("platform, spend_mad");
  let unmatchedQ = supabaseAdmin.from("unmatched_ad_spend").select("platform, spend_mad");
  let manualQ    = supabaseAdmin.from("manual_ad_spend").select("platform, amount_mad");
  if (filter) {
    matchedQ   = matchedQ.gte("period_start", filter.from).lte("period_end", filter.to);
    unmatchedQ = unmatchedQ.gte("period_start", filter.from).lte("period_end", filter.to);
    manualQ    = manualQ.gte("spend_date", filter.from).lte("spend_date", filter.to);
  }
  const [{ data: matchedRows }, { data: unmatchedRows }, { data: manualRows }] =
    await Promise.all([matchedQ, unmatchedQ, manualQ]);

  const byPlatform = new Map<string, { matched: number; unmatched: number }>();
  const bump = (platform: string, key: "matched" | "unmatched", amount: number) => {
    const cur = byPlatform.get(platform) ?? { matched: 0, unmatched: 0 };
    cur[key] += amount;
    byPlatform.set(platform, cur);
  };
  for (const r of (matchedRows ?? []) as { platform: string; spend_mad: number }[]) {
    bump(r.platform, "matched", r.spend_mad ?? 0);
  }
  for (const r of (unmatchedRows ?? []) as { platform: string; spend_mad: number }[]) {
    bump(r.platform, "unmatched", r.spend_mad ?? 0);
  }
  for (const r of (manualRows ?? []) as { platform: string; amount_mad: number }[]) {
    bump(r.platform, "matched", r.amount_mad ?? 0); // saisie manuelle = pas de notion de produit, comptée comme "attribuée" au global plateforme
  }

  const rows: AdSpendPlatformRow[] = [...byPlatform.entries()]
    .map(([platform, v]) => ({
      platform,
      label: PLATFORM_LABELS[platform] ?? platform,
      matched_mad:   Math.round(v.matched * 100) / 100,
      unmatched_mad: Math.round(v.unmatched * 100) / 100,
      total_mad:     Math.round((v.matched + v.unmatched) * 100) / 100,
    }))
    .sort((a, b) => b.total_mad - a.total_mad);

  const grand_total = Math.round(rows.reduce((s, r) => s + r.total_mad, 0) * 100) / 100;

  return { rows, grand_total };
}


export async function getDashboardSummary(filter?: DateFilter): Promise<DashboardSummary> {
  const supabase = await createClient();
  // ⚡ Appel Meta (prélèvements) lancé tout de suite, en parallèle des requêtes base
  const chargedP = import("@/lib/ads/meta-charges")
    .then(({ getMetaChargedMad }) => getMetaChargedMad(filter?.from, filter?.to))
    .catch((e) => ({ mad: 0, usd: 0, count: 0, byAccount: [], error: e instanceof Error ? e.message : String(e) }));

  let q = supabase
    .from("orders")
    .select([
      "id","status","is_paid","total_amount_mad","estimated_profit",
      "real_profit_mad","cogs_total","delivery_cost_real_mad","return_cost_mad",
      "customer_city","expected_delivery_cost","delivery_margin","actual_delivery_cost",
      "assigned_to","actual_cod_collected_mad","fulfillment_type","editor_earning_mad","metadata",
      "creative_id","delivery_company_id",
    ].join(","));
  // Note: on n'exclut PLUS "cancelled" ici — on en a besoin pour calculer le
  // taux d'annulation après confirmation. Elles sont juste exclues du profit/CA.

  if (filter) {
    q = q.gte("created_at", filter.from).lte("created_at", filter.to + "T23:59:59");
  }
  if (filter?.storeId) {
    q = q.eq("delivery_store_id", filter.storeId);
  } else {
    // Hajtek Zone ne compte pas les autres marques (ex. MONTRELIYA / magana.ma) même si le compte Digylog est le même
    q = q.is("metadata->>store", null);
  }

  // 18/12 : Supabase plafonne chaque requête à 1000 lignes → on pagine (sinon les commandes au-delà de 1000 disparaissaient du dashboard)
  q = q.order("id", { ascending: true });
  const pageRows: unknown[] = [];
  let qError: { message: string; details?: string; hint?: string } | null = null;
  for (let from = 0; from < 50000; from += 1000) {
    const { data: part, error: pe } = await q.range(from, from + 999);
    if (pe) { qError = pe; break; }
    pageRows.push(...((part ?? []) as unknown[]));
    if (!part || part.length < 1000) break;
  }
  const data = pageRows;
  if (qError) console.error("[getDashboardSummary] query error:", qError.message, qError.details, qError.hint);
  const rows = (data ?? []) as {
    id: string; status: string; is_paid: boolean;
    total_amount_mad: number; estimated_profit: number;
    real_profit_mad: number | null; cogs_total: number;
    delivery_cost_real_mad: number; return_cost_mad: number;
    customer_city: string | null;
    expected_delivery_cost: number | null;
    delivery_margin: number | null;
    actual_delivery_cost: number | null;
    actual_cod_collected_mad: number | null;
    fulfillment_type: string | null;
    metadata?: Record<string, unknown> | null;
    assigned_to: string | null;
    editor_earning_mad: number | null;
    creative_id: string | null;
    delivery_company_id: string | null;
  }[];

  // ── "Confirmés" = commandes qui SONT PASSÉES par une confirmation, même si
  // annulées/refusées/retournées ensuite — basé sur l'historique réel, pas
  // le statut actuel seul (sinon une commande confirmée puis annulée disparaît
  // à tort du taux de confirmation).
  const orderIds = rows.map((r) => r.id);
  const everConfirmedIds = new Set<string>();
  const everShippedIds   = new Set<string>();
  if (orderIds.length > 0) {
    // ⚡ par lots de 150 en parallèle : avec des centaines d'IDs l'adresse devient trop longue
    // → la requête échouait après ~8 s (dashboard lent + « confirmés » faux sur les longues périodes)
    const histChunks: string[][] = [];
    for (let i = 0; i < orderIds.length; i += 150) histChunks.push(orderIds.slice(i, i + 150));
    const histRes = await Promise.all(histChunks.map((c) => supabaseAdmin
      .from("order_status_history")
      .select("order_id, to_status")
      .in("to_status", ["confirmed", "sent_to_delivery"])
      .in("order_id", c)));
    const histRows = histRes.flatMap((r) => r.data ?? []);
    for (const h of histRows as { order_id: string; to_status: string }[]) {
      if (h.to_status === "confirmed") everConfirmedIds.add(h.order_id);
      if (h.to_status === "sent_to_delivery") everShippedIds.add(h.order_id);
    }
  }

  const SHIPPED_STATUSES  = new Set(["sent_to_delivery","in_transit","delivered","paid","exchanged","returned","refused_delivery"]);
  const DELIVERED_STATUSES = new Set(["delivered","paid","exchanged"]);
  const RETURNED_STATUSES  = new Set(["returned","refused_delivery"]);

  const activeRows = rows.filter((r) => r.status !== "cancelled"); // pour CA/profit uniquement

  const total_leads              = rows.length;
  const confirmed_count          = rows.filter((r) => everConfirmedIds.has(r.id) || r.status === "confirmed").length;
  const cancelled_after_confirm  = rows.filter((r) => r.status === "cancelled" && everConfirmedIds.has(r.id)).length;
  // "Expédiés" = a été envoyé à la livraison un jour (historique), même si
  // annulé/perdu depuis — sinon un colis perdu par Digylog disparaît à tort
  // du compte, alors qu'il a bien été réellement expédié (même bug que confirmé→annulé).
  const shipped_count            = rows.filter((r) => everShippedIds.has(r.id) || SHIPPED_STATUSES.has(r.status)).length;
  const sent_to_delivery_count   = rows.filter((r) => r.status === "sent_to_delivery").length;
  const in_transit_count         = rows.filter((r) => r.status === "in_transit").length;
  const delivered_count          = rows.filter((r) => DELIVERED_STATUSES.has(r.status)).length;
  const paid_count               = rows.filter((r) => r.status === "paid" && r.is_paid).length;
  const returned_count           = rows.filter((r) => RETURNED_STATUSES.has(r.status)).length;
  const refused_count            = rows.filter((r) => r.status === "refused_delivery").length;
  const no_answer_count          = rows.filter((r) => r.status === "no_answer").length;
  const cancelled_count          = rows.filter((r) => r.status === "cancelled").length;

  // ✅ 04/12 audit : CA/profit potentiels = commandes encore vivantes (hors annulées,
  // refusées au téléphone, retournées/refusées à la livraison)
  const DEAD_STATUSES = new Set(["refused", "returned", "refused_delivery"]);
  const potentialRows = activeRows.filter((r) => !DEAD_STATUSES.has(r.status));
  const estimated_revenue   = potentialRows.reduce((s, r) => s + (r.total_amount_mad ?? 0), 0);
  const real_revenue        = activeRows.filter((r) => r.is_paid).reduce((s, r) => s + (r.total_amount_mad ?? 0), 0);
  const estimated_profit    = potentialRows.reduce((s, r) => s + (r.estimated_profit ?? 0), 0);
  const real_profit         = activeRows.filter((r) => r.is_paid).reduce((s, r) => s + (r.real_profit_mad ?? 0), 0);
  const total_cogs          = activeRows.reduce((s, r) => s + (r.cogs_total ?? 0), 0);
  const total_delivery_cost = activeRows.reduce((s, r) => s + (r.delivery_cost_real_mad ?? 0), 0);
  const total_return_losses = activeRows.reduce((s, r) => s + (r.return_cost_mad ?? 0), 0);
  const pending_collection  = activeRows
    .filter((r) => DELIVERED_STATUSES.has(r.status) && !r.is_paid)
    .reduce((s, r) => s + (r.total_amount_mad ?? 0), 0);

  // Frais par transporteur (Digylog / Speedaf) — réglables dans Livraison → Comparatif transporteurs
  const { readCarrierFees, getCarrierResolver, deliveryFee } = await import("@/lib/delivery/carrier-fees");
  const [carrierFees, carrierOf] = await Promise.all([readCarrierFees(), getCarrierResolver()]);

  // Net à recevoir = montant collecté - frais livraison du transporteur (Digylog : 20 Casa / 35 autres par défaut)
  const net_a_recevoir = activeRows
    .filter((r) => DELIVERED_STATUSES.has(r.status) && !r.is_paid)
    .reduce((s, r) => s + (r.total_amount_mad ?? 0) - deliveryFee(carrierFees, carrierOf(r), r.customer_city, null), 0);
  // … détail par société de livraison
  const { CARRIER_LABEL } = await import("@/lib/delivery/carrier-fees-shared");
  const netByCarrier = new Map<"digylog" | "speedaf" | "self", { amount: number; count: number }>();
  for (const r of activeRows.filter((r) => DELIVERED_STATUSES.has(r.status) && !r.is_paid)) {
    const c = carrierOf(r);
    const cur = netByCarrier.get(c) ?? { amount: 0, count: 0 };
    cur.amount += (r.total_amount_mad ?? 0) - deliveryFee(carrierFees, c, r.customer_city, null);
    cur.count += 1;
    netByCarrier.set(c, cur);
  }
  const net_a_recevoir_by_carrier = (["digylog", "speedaf", "self"] as const).map((c) => ({
    carrier: c, label: CARRIER_LABEL[c],
    amount: Math.round((netByCarrier.get(c)?.amount ?? 0) * 100) / 100, count: netByCarrier.get(c)?.count ?? 0,
  }));

  // Net déjà collecté = commandes payées, montant collecté - frais de livraison réel.
  // NOTE: actual_delivery_cost (default 35) et delivery_cost_real_mad (default 0) ne
  // sont JAMAIS mis à jour par l'app avec le vrai frais par commande — on ne peut pas
  // s'y fier (ex: Casa reste à 35 au lieu de 20). On utilise donc le calcul par ville,
  // qui matche exactement les factures Digylog réelles (vérifié: 34/34 sans écart).
  // Livreur propre : part du livreur tapée sur le ticket (vide = 0 → il rend tout)
  const selfFee = (r: { metadata?: Record<string, unknown> | null }) =>
    Math.max(0, Number((r.metadata as { self_delivery_fee?: unknown } | null | undefined)?.self_delivery_fee ?? 0) || 0);
  const net_collected = activeRows
    .filter((r) => r.is_paid)
    .reduce((s, r) => {
      // Aucun frais à déduire pour les commandes livrées par un livreur propre
      // (pas de transporteur tiers, livraison gratuite annoncée au client) —
      // seules les commandes Digylog ont un vrai frais de 20/35 MAD à soustraire.
      const isSelfDelivery = r.fulfillment_type === "self_delivery";
      const city   = (r.customer_city ?? "").toLowerCase();
      // Vrai frais Digylog de la commande (synchronisé depuis Digylog : 20 / 30 / 35),
      // sinon estimation par ville. Avant : toujours l'estimation → Rabat à 30 MAD
      // comptée 35 → Net Collecté un peu plus bas que les virements Digylog.
      const carrier = carrierOf(r);
      const livFee = isSelfDelivery ? selfFee(r)
        : carrier === "speedaf" ? deliveryFee(carrierFees, "speedaf", city, null)
        : r.actual_delivery_cost != null ? Number(r.actual_delivery_cost)
        : deliveryFee(carrierFees, "digylog", city, null);
      // Priorité au vrai montant collecté par Digylog (réconciliation) — sinon
      // le prix système par défaut. Sans ça, un surplus collecté (ex: 600 MAD
      // au lieu de 599 prévus) n'apparaissait jamais dans Net Collecté.
      const realAmount = r.actual_cod_collected_mad ?? r.total_amount_mad ?? 0;
      return s + realAmount - livFee;
    }, 0);

  // Répartition Digylog vs livreur propre — pour ne jamais mélanger les deux
  // dans les rapports (frais/logique de calcul différents entre les deux).
  const isSelfDone = (r: (typeof activeRows)[number]) =>
    r.fulfillment_type === "self_delivery" && (r.status === "paid" || r.status === "delivered");
  const self_delivery_count = activeRows.filter(isSelfDone).length;
  const self_delivery_revenue = activeRows
    .filter((r) => isSelfDone(r) && r.is_paid)
    .reduce((s, r) => s + (r.actual_cod_collected_mad ?? r.total_amount_mad ?? 0), 0);
  const speedaf_count = activeRows.filter((r) => !isSelfDone(r) && carrierOf(r) === "speedaf").length;
  const digylog_count = activeRows.length - self_delivery_count - speedaf_count;

  // Delivery margin: +10 MAD for each Casa order
  let total_delivery_margin = 0;
  let total_delivery_overcharge = 0;
  let casa_orders_count = 0;

  for (const r of activeRows) {
    const city = r.customer_city ?? "";
    const norm = normalizeCity(city);
    const expectedCost = getExpectedDeliveryCost(city);
    const actualCost   = r.actual_delivery_cost ?? r.delivery_cost_real_mad ?? expectedCost;
    const margin       = r.delivery_margin ?? (35 - expectedCost);

    if (norm === "Casablanca") casa_orders_count++;
    total_delivery_margin += margin;

    // Overcharge = Digylog charged more than expected
    const overcharge = actualCost - expectedCost;
    if (overcharge > 0.5) total_delivery_overcharge += overcharge;
  }

  // ── Les 5 KPI, formules exactes ──────────────────────────────────────────────
  const confirmation_rate = total_leads > 0
    ? Math.round(confirmed_count / total_leads * 1000) / 10 : 0;
  const cancellation_rate = confirmed_count > 0        // Annulation avant expédition
    ? Math.round(cancelled_after_confirm / confirmed_count * 1000) / 10 : 0;
  const shipping_rate = confirmed_count > 0            // Taux d'expédition
    ? Math.round(shipped_count / confirmed_count * 1000) / 10 : 0;
  // Taux de livraison = livrées ÷ colis TERMINÉS (livrés + retours/refus + perdus
  // annulés après expédition). Les colis encore en route ne comptent pas (sinon
  // le taux baisse à tort tant qu'ils ne sont pas arrivés).
  const lost_after_ship = rows.filter((r) => r.status === "cancelled" && everShippedIds.has(r.id)).length;
  const finished_count  = delivered_count + returned_count + lost_after_ship;
  const delivery_rate = finished_count > 0
    ? Math.round(delivered_count / finished_count * 1000) / 10 : 0;
  const return_rate = shipped_count > 0                // Taux de retour
    ? Math.round(returned_count / shipped_count * 1000) / 10 : 0;
  const net_margin_pct = real_revenue > 0
    ? Math.round(real_profit / real_revenue * 1000) / 10 : 0;
  const roi = total_cogs > 0
    ? Math.round(real_profit / total_cogs * 1000) / 10 : 0;

  // ── Total dépensé en pub (Meta réel via sync + non-matché + TikTok/Google manuel) ──
  let metaQ      = supabaseAdmin.from("product_ad_spend").select("spend_mad");
  let unmatchedQ = supabaseAdmin.from("unmatched_ad_spend").select("spend_mad");
  let manualQ    = supabaseAdmin.from("manual_ad_spend").select("amount_mad");
  if (filter) {
    metaQ      = metaQ.gte("period_start", filter.from).lte("period_end", filter.to);
    unmatchedQ = unmatchedQ.gte("period_start", filter.from).lte("period_end", filter.to);
    manualQ    = manualQ.gte("spend_date", filter.from).lte("spend_date", filter.to);
  }
  const [{ data: metaSpendRows }, { data: unmatchedSpendRows }, { data: manualSpendRows }] =
    await Promise.all([metaQ, unmatchedQ, manualQ]);
  const metaSpendTotal      = ((metaSpendRows ?? []) as { spend_mad: number }[]).reduce((s, r) => s + (r.spend_mad ?? 0), 0);
  const unmatchedSpendTotal = ((unmatchedSpendRows ?? []) as { spend_mad: number }[]).reduce((s, r) => s + (r.spend_mad ?? 0), 0);
  const manualSpendTotal    = ((manualSpendRows ?? []) as { amount_mad: number }[]).reduce((s, r) => s + (r.amount_mad ?? 0), 0);
  // ✅ Pub = ce que Meta a RÉELLEMENT PRÉLEVÉ sur la carte (facturation), pas la
  // dépense affichée. + TikTok/Google (pas de facturation API → dépense saisie/synchro).
  const ads_spent_info = Math.round((metaSpendTotal + unmatchedSpendTotal + manualSpendTotal) * 100) / 100;
  let ads_charged_meta = 0;
  let ads_charged_error: string | null = null;
  let nonMetaSpend = manualSpendTotal;
  try {
    let tq = supabaseAdmin.from("product_ad_spend").select("spend_mad").neq("platform", "meta");
    let tu = supabaseAdmin.from("unmatched_ad_spend").select("spend_mad").neq("platform", "meta");
    if (filter) {
      tq = tq.gte("period_start", filter.from).lte("period_end", filter.to);
      tu = tu.gte("period_start", filter.from).lte("period_end", filter.to);
    }
    const [{ data: tr }, { data: tur }] = await Promise.all([tq, tu]);
    nonMetaSpend += [...((tr ?? []) as { spend_mad: number }[]), ...((tur ?? []) as { spend_mad: number }[])]
      .reduce((s2, r) => s2 + Number(r.spend_mad ?? 0), 0);
    const ch = await chargedP;
    ads_charged_meta = ch.mad;
    ads_charged_error = ch.error ?? null;
  } catch (e) {
    ads_charged_error = e instanceof Error ? e.message : String(e);
  }
  // 18/12 (demandé par Zack) : par défaut la pub = DÉPENSE Meta synchronisée (comme Ads Manager, même base
  // que les calculs ChatGPT/export). Réglage app_settings « dashboard_ads_basis » = "charged" pour revenir
  // aux prélèvements carte (taux marché + frais banque).
  const { data: basisRow } = await supabaseAdmin.from("app_settings").select("value").eq("key", "dashboard_ads_basis").maybeSingle();
  let adsBasis = (basisRow as { value?: unknown } | null)?.value;
  while (typeof adsBasis === "string" && adsBasis.startsWith('"')) { try { adsBasis = JSON.parse(adsBasis); } catch { break; } }
  const useCharged = adsBasis === "charged";
  const total_ads_spend     = !useCharged || (ads_charged_error && ads_charged_meta === 0)
    ? ads_spent_info // dépense synchronisée (ou Meta illisible → on garde la dépense pour ne pas afficher 0)
    : Math.round((ads_charged_meta + nonMetaSpend) * 100) / 100;
  const real_profit_net_ads = Math.round((real_profit - total_ads_spend) * 100) / 100;

  // ── Commissions call center: réglage GLOBAL (app_settings.cc_commission_per_order),
  // même valeur que celle configurée dans Réglages — PAS le champ per-agent cc_agents.commission
  // qui n'est jamais rempli et retombe sur un défaut trompeur.
  // Commission seulement si la commande a été traitée par un AGENT call center
  // (avant : toutes les commandes payées × commission, même sans agent).
  // ⚡ 3 lectures indépendantes en parallèle (avant : l'une après l'autre)
  let expensesQ = supabaseAdmin.from("expenses").select("amount_mad");
  if (filter) expensesQ = expensesQ.gte("expense_date", filter.from).lte("expense_date", filter.to);
  const [{ data: ccAgents }, { data: commissionSetting }, { data: expenseRows }] = await Promise.all([
    supabaseAdmin.from("call_center_agents").select("user_id"),
    supabaseAdmin.from("app_settings").select("value").eq("key", "cc_commission_per_order").maybeSingle(),
    expensesQ,
  ]);
  const agentIds = new Set(((ccAgents ?? []) as { user_id: string }[]).map((a) => a.user_id));
  const paidOrdersCount = rows.filter((r) =>
    r.status === "paid" && r.is_paid && r.assigned_to && agentIds.has(r.assigned_to)).length;
  const commissionPerOrder = Number((commissionSetting as { value?: string } | null)?.value ?? 3);
  // Confirmation : désormais le coût EXACT de la fiche produit, déduit dans la
  // marge de chaque commande (voir orderMargin). Commission agents conservée
  // seulement si aucun coût de confirmation n'est saisi sur le produit.
  void paidOrdersCount; void commissionPerOrder;
  let total_call_center_cost = 0;

  // Autres charges (domaine, abonnements... table expenses) — affichées à part,
  // frais généraux business, PAS déduites du profit par commande (pas liées à une vente précise).
  const total_other_expenses = Math.round(
    ((expenseRows ?? []) as { amount_mad: number }[]).reduce((s, e) => s + (e.amount_mad ?? 0), 0) * 100
  ) / 100;

  // ── Correction double comptage ─────────────────────────────────────────────
  // real_profit_mad de chaque commande déduit DÉJÀ une pub ESTIMÉE et un coût
  // de confirmation (inclus dans le coût produit total_cost_mad → cogs_total).
  // On soustrait ensuite la VRAIE pub Meta + les commissions call center →
  // avant, la pub et la confirmation étaient comptées DEUX fois.
  // On rajoute donc la part estimée avant de soustraire le réel.
  const paidIds    = activeRows.filter((r) => r.is_paid).map((r) => r.id);
  // Profit en attente = UNIQUEMENT les commandes LIVRÉES pas encore payées
  // (argent réellement gagné, en attente de virement Digylog).
  // Les commandes en transit ne sont PAS comptées : on ne sait pas si elles seront livrées.
  const pendingRows = activeRows.filter((r) => !r.is_paid && r.status === "delivered");
  const transitRows = activeRows.filter((r) =>
    !r.is_paid && (r.status === "in_transit" || r.status === "sent_to_delivery"));
  const pendingIds = pendingRows.map((r) => r.id);
  // Marge RÉELLE de chaque commande, recalculée depuis le coût d'ACHAT :
  //   vente − (achat + emballage) × quantité − vrai frais de livraison Digylog
  // On n'utilise PAS cogs_total : selon la date de la commande il contient
  // (ou pas) une pub estimée, une confirmation et une livraison forfaitaire →
  // rajouter/retirer ces parts donnait un résultat faux sur les anciennes commandes.
  const idsForItems = [...paidIds, ...pendingIds, ...transitRows.map((r) => r.id)];
  const goodsCost = new Map<string, number>(); // order_id → (achat + emballage) × qté
  const confCost  = new Map<string, number>(); // order_id → coût de confirmation (1 fois par commande)
  if (idsForItems.length) {
    // ✅ Valeurs EXACTES de la fiche produit uniquement : prix d'achat + emballage
    // (par pièce) et confirmation (par commande). Les estimations saisies à la
    // création (pub estimée, livraison estimée, "total") ne sont PAS utilisées :
    // la pub et la livraison sont les vraies dépenses (Meta / Digylog).
    const { data: prodCosts } = await supabaseAdmin
      .from("products").select("id, purchase_price_mad, packaging_cost_mad, confirmation_cost_mad, total_cost_mad, ads_cost_mad, shipping_cost_mad");
    type PC = { id: string; purchase_price_mad: number | null; packaging_cost_mad: number | null; confirmation_cost_mad: number | null;
      total_cost_mad: number | null; ads_cost_mad: number | null; shipping_cost_mad: number | null };
    const unitGoods = new Map(((prodCosts ?? []) as PC[]).map((p) => [p.id,
      p.purchase_price_mad != null
        ? Number(p.purchase_price_mad) + Number(p.packaging_cost_mad ?? 0)
        : (p.total_cost_mad ?? 0) - (p.ads_cost_mad ?? 0) - (p.confirmation_cost_mad ?? 0) - (p.shipping_cost_mad ?? 0)]));
    const unitConf = new Map(((prodCosts ?? []) as PC[]).map((p) => [p.id, Number(p.confirmation_cost_mad ?? 0)]));
    // ⚡ tous les lots en parallèle (avant : l'un après l'autre)
    const chunks: string[][] = [];
    for (let i = 0; i < idsForItems.length; i += 150) chunks.push(idsForItems.slice(i, i + 150));
    const [itemRes, exRes] = await Promise.all([
      Promise.all(chunks.map((c) => supabaseAdmin.from("order_items").select("order_id, product_id, quantity").in("order_id", c))),
      Promise.all(chunks.map((c) => supabaseAdmin.from("orders").select("id").eq("is_exchange", true).in("id", c))),
    ]);
    for (const { data: its } of itemRes) {
      for (const it of (its ?? []) as { order_id: string; product_id: string | null; quantity: number }[]) {
        const u = it.product_id ? unitGoods.get(it.product_id) : undefined;
        if (u === undefined) continue;
        goodsCost.set(it.order_id, (goodsCost.get(it.order_id) ?? 0) + u * (it.quantity ?? 1));
        confCost.set(it.order_id, Math.max(confCost.get(it.order_id) ?? 0, unitConf.get(it.product_id!) ?? 0));
      }
    }
    // Échange = simple remplacement : l'ancien produit revient en stock, donc
    // l'échange ne coûte PAS un produit de plus (seulement la livraison).
    for (const { data: exs } of exRes) {
      for (const e of (exs ?? []) as { id: string }[]) { goodsCost.set(e.id, 0); confCost.set(e.id, 0); }
    }
  }
  const realDelivery = (r: (typeof activeRows)[number]) =>
    r.fulfillment_type === "self_delivery" ? selfFee(r)
    : carrierOf(r) === "speedaf" ? deliveryFee(carrierFees, "speedaf", r.customer_city, null)
      : r.actual_delivery_cost ?? r.expected_delivery_cost ?? 35;
  const orderMargin = (r: (typeof activeRows)[number]) =>
    (r.total_amount_mad ?? 0) - (goodsCost.get(r.id) ?? (r.cogs_total ?? 0)) - realDelivery(r);

  // Confirmation (coût exact de la fiche produit, 1 fois par commande payée) → carte "Confirmation"
  // … seulement si la commande a été traitée par un AGENT (sinon personne n'est payé pour la confirmer)
  const hasAgent = (r: (typeof activeRows)[number]) => !!r.assigned_to && agentIds.has(r.assigned_to);
  // Rémunération call center réglée PAR AGENT (fiche agent → Rémunération) :
  // coût confirmation fiche produit (défaut) / commission par commande / salaire fixe / salaire + commission.
  const { readAgentPays, callCenterCost } = await import("@/lib/call-center/pay");
  const agentPays = await readAgentPays();
  const ccRes = callCenterCost(
    rows.filter(hasAgent).map((r) => ({ id: r.id, status: r.status, is_paid: r.is_paid, assigned_to: r.assigned_to,
      everConfirmed: everConfirmedIds.has(r.id), everShipped: everShippedIds.has(r.id) })),
    agentPays, confCost,
    filter ? new Date(filter.from + "T00:00:00Z") : null,
    filter ? new Date(new Date(filter.to + "T00:00:00Z").getTime() + 86_400_000) : null,
  );
  total_call_center_cost = ccRes.total;

  const real_profit_before_ads = Math.round(
    activeRows.filter((r) => r.is_paid).reduce((s, r) => s + orderMargin(r), 0) * 100) / 100;

  // Gains éditeurs vidéo (figés à la livraison) des commandes payées de la période
  // … selon le mode de paiement de chaque éditeur (commission / salaire / par produit)
  let total_editor_cost = 0;
  try {
    const { editorCostForPeriod } = await import("@/lib/creatives/portal-cost");
    total_editor_cost = await editorCostForPeriod(
      activeRows.filter((r) => r.is_paid),
      filter ? new Date(filter.from + "T00:00:00Z") : null,
      filter ? new Date(new Date(filter.to + "T00:00:00Z").getTime() + 86_400_000) : null,
    );
  } catch {
    total_editor_cost = Math.round(activeRows.filter((r) => r.is_paid)
      .reduce((s, r) => s + Number(r.editor_earning_mad ?? 0), 0) * 100) / 100;
  }

  const true_final_profit = Math.round(
    (real_profit_before_ads - total_ads_spend - total_call_center_cost - total_editor_cost) * 100
  ) / 100;

  // Marge pas encore encaissée (la pub de ces commandes est déjà dépensée)
  const pending_profit = Math.round(pendingRows.reduce((s, r) => s + orderMargin(r) - (ccRes.perOrder.get(r.id) ?? 0), 0) * 100) / 100;
  // Info seulement (pas compté) : marge possible des commandes encore en route
  const transit_margin = Math.round(transitRows.reduce((s, r) => s + orderMargin(r), 0) * 100) / 100;
  const transit_count = transitRows.length;
  const pending_orders_count = pendingRows.length;

  // ── Calcul e-commerce COD : break-even et 50/50 ─────────────────────────────
  // Profit total = TOUTES les livrées (payées + en attente de virement) − pub −
  // confirmation − éditeurs. (« Profit Net Final » = seulement l'argent déjà versé.)
  // 08/12 : true_final_profit retranche DÉJÀ tout le call center de la période ; pending_profit le retranche encore commande par commande
  // → on rajoute le call center des commandes en attente pour ne pas le compter deux fois.
  const pendingCc = pendingRows.reduce((s, r) => s + (ccRes.perOrder.get(r.id) ?? 0), 0);
  const profit_total_livre = Math.round((true_final_profit + pending_profit + pendingCc) * 100) / 100;
  const deliveredAll = activeRows.filter((r) => DELIVERED_STATUSES.has(r.status));
  const margeLivrees = deliveredAll.reduce((s, r) => s + orderMargin(r), 0) - total_call_center_cost - total_editor_cost;
  const EN_COURS = new Set(["new", "pending", "confirmed", "no_answer", "sent_to_delivery", "in_transit"]);
  const terminees = rows.filter((r) => !EN_COURS.has(r.status)).length;
  const nbLivrees = deliveredAll.length;
  const marge_par_livree = nbLivrees ? Math.round(margeLivrees / nbLivrees) : 0;
  const livrees_par_commande = terminees ? Math.round(nbLivrees / terminees * 1000) / 1000 : 0;
  const cpa_breakeven = Math.round(marge_par_livree * livrees_par_commande);
  const cpa_cible_5050 = Math.round(cpa_breakeven / 2);
  const cpa_actuel = total_leads ? Math.round(total_ads_spend / total_leads) : 0;
  const pub_par_livree = nbLivrees ? Math.round(total_ads_spend / nbLivrees) : 0;
  const caLivre = deliveredAll.reduce((s, r) => s + (r.total_amount_mad ?? 0), 0);
  const roas = total_ads_spend > 0 ? Math.round(caLivre / total_ads_spend * 100) / 100 : 0;
  const roas_breakeven = margeLivrees > 0 ? Math.round(caLivre / margeLivrees * 100) / 100 : 0;

  return {
    total_leads, confirmed_count, sent_to_delivery_count, in_transit_count,
    delivered_count, paid_count, returned_count, refused_count,
    no_answer_count, cancelled_count, cancelled_after_confirm, shipped_count,
    estimated_revenue, real_revenue, estimated_profit, real_profit,
    total_cogs, total_delivery_cost, total_return_losses, pending_collection, net_a_recevoir, net_a_recevoir_by_carrier,
    net_collected, total_ads_spend, real_profit_net_ads, ads_spent_info, ads_charged_meta, ads_charged_error,
    self_delivery_count, self_delivery_revenue, digylog_count, speedaf_count,
    total_call_center_cost, total_other_expenses,
    // 10/12 (Zack) : le profit final compte TOUTES les livrées directement (sans attendre le virement Digylog).
    true_final_profit: profit_total_livre,
    profit_encaisse: true_final_profit, // ancien calcul : seulement les commandes déjà payées
    real_profit_before_ads, pending_profit, pending_orders_count, total_editor_cost,
    transit_margin, transit_count,
    confirmation_rate, cancellation_rate, shipping_rate, delivery_rate, return_rate,
    total_delivery_margin, total_delivery_overcharge, casa_orders_count,
    net_margin_pct, roi,
    profit_total_livre, marge_par_livree, livrees_par_commande, cpa_breakeven, cpa_cible_5050,
    cpa_actuel, pub_par_livree, roas, roas_breakeven,
    finished_ship_count: finished_count,
    open_ship_count: Math.max(0, shipped_count - finished_count),
    delivered_over_shipped: shipped_count ? Math.round(delivered_count / shipped_count * 1000) / 10 : null,
    delivered_over_leads: total_leads ? Math.round(delivered_count / total_leads * 1000) / 10 : null,
    maturation_rate: shipped_count ? Math.round(finished_count / shipped_count * 1000) / 10 : null,
  };
}

// ── Finance anomalies ──────────────────────────────────────────────────────────
export async function getFinanceAnomalies(limit = 50): Promise<FinanceAnomaly[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("finance_anomalies")
    .select("*")
    .eq("resolved", false)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as FinanceAnomaly[];
}

// ── Detect and save anomalies from current orders ─────────────────────────────
export async function detectFinanceAnomalies(filter?: DateFilter): Promise<number> {
  const supabase = await createClient();

  let q = supabase
    .from("orders")
    .select("id,order_number,delivery_tracking_number,customer_city,total_amount_mad,delivery_cost_real_mad,actual_delivery_cost,is_paid,status,real_profit_mad")
    .is("metadata->>store", null)
    .neq("status", "cancelled");

  if (filter) {
    q = q.gte("created_at", filter.from).lte("created_at", filter.to + "T23:59:59");
  }

  const { data } = await q;
  type ORow = {
    id: string; order_number: string; delivery_tracking_number: string | null;
    customer_city: string | null; total_amount_mad: number;
    delivery_cost_real_mad: number; actual_delivery_cost: number | null;
    is_paid: boolean; status: string; real_profit_mad: number | null;
  };

  const orders = (data ?? []) as ORow[];
  const anomalies: Record<string, unknown>[] = [];

  for (const o of orders) {
    const city = o.customer_city ?? "";
    const expectedCost = getExpectedDeliveryCost(city);
    const actualCost   = o.actual_delivery_cost ?? o.delivery_cost_real_mad ?? expectedCost;
    const feeDiff      = actualCost - expectedCost;

    // Delivery overcharge
    if (feeDiff > 0.5) {
      anomalies.push({
        order_id:        o.id,
        tracking_number: o.delivery_tracking_number,
        anomaly_type:    "delivery_overcharge",
        expected_value:  expectedCost,
        actual_value:    actualCost,
        difference:      feeDiff,
        description:     `${normalizeCity(city)}: attendu ${expectedCost} MAD, facturé ${actualCost} MAD`,
      });
    }

    // Delivered but unpaid for too long
    if (["delivered","paid"].includes(o.status) && !o.is_paid) {
      anomalies.push({
        order_id:        o.id,
        tracking_number: o.delivery_tracking_number,
        anomaly_type:    "unpaid_delivered",
        expected_value:  o.total_amount_mad,
        actual_value:    0,
        difference:      o.total_amount_mad,
        description:     `Commande livrée non payée: ${o.total_amount_mad} MAD`,
      });
    }

    // Negative profit
    if (o.is_paid && o.real_profit_mad !== null && o.real_profit_mad < -10) {
      anomalies.push({
        order_id:        o.id,
        tracking_number: o.delivery_tracking_number,
        anomaly_type:    "negative_profit",
        expected_value:  0,
        actual_value:    o.real_profit_mad,
        difference:      o.real_profit_mad,
        description:     `Profit négatif: ${o.real_profit_mad.toFixed(2)} MAD`,
      });
    }
  }

  if (anomalies.length > 0) {
    // Upsert anomalies (skip if already exists for same order + type)
    for (const a of anomalies) {
      await supabase.from("finance_anomalies").upsert(
        a as never,
        { onConflict: "order_id,anomaly_type", ignoreDuplicates: true }
      );
    }
  }

  return anomalies.length;
}

// ── Product performance ────────────────────────────────────────────────────────
export async function getProductPerformance(filter?: DateFilter): Promise<ProductPerformance[]> {
  const supabase = await createClient();

  const { data: products } = await supabase
    .from("products")
    .select("id,name,sku,sale_price_mad,total_cost_mad,estimated_profit_mad,ads_cost_mad,packaging_cost_mad,confirmation_cost_mad,shipping_cost_mad,purchase_price_mad")
    .order("name");

  if (!products?.length) return [];

  const ps = products as {
    id: string; name: string; sku: string; sale_price_mad: number;
    total_cost_mad: number; estimated_profit_mad: number;
    ads_cost_mad: number; packaging_cost_mad: number;
    confirmation_cost_mad: number; shipping_cost_mad: number;
    purchase_price_mad: number | null;
  }[];

  // Fetch primary image per product in one batched query
  const { data: imgRows } = await supabase
    .from("product_images")
    .select("product_id, public_url, is_primary, display_order")
    .in("product_id", ps.map((p) => p.id))
    .order("display_order");
  const imageByProduct = new Map<string, string>();
  for (const img of (imgRows ?? []) as { product_id: string; public_url: string; is_primary: boolean }[]) {
    const existing = imageByProduct.get(img.product_id);
    if (!existing || img.is_primary) imageByProduct.set(img.product_id, img.public_url);
  }
  // Produits sans photo dans product_images : photo de leur landing page / boutique montres
  for (const [k, v] of await fallbackImages(ps.map((p) => p.id), imageByProduct)) imageByProduct.set(k, v);

  // Real synced ad spend (Meta/Google/TikTok) overlapping the selected
  // period, summed across platforms. Falls back to the manual ads_cost_mad
  // field on the product when no sync has happened yet for this period.
  const realAdSpendByProduct = new Map<string, number>();
  try {
    let adSpendQ = supabase
      .from("product_ad_spend")
      .select("product_id, spend_mad, period_start, period_end")
      .in("product_id", ps.map((p) => p.id));
    if (filter) {
      adSpendQ = adSpendQ.lte("period_start", filter.to).gte("period_end", filter.from);
    }
    const { data: adSpendRows } = await adSpendQ;
    for (const row of (adSpendRows ?? []) as { product_id: string; spend_mad: number }[]) {
      realAdSpendByProduct.set(row.product_id, (realAdSpendByProduct.get(row.product_id) ?? 0) + row.spend_mad);
    }
  } catch { /* table may not exist yet — fall back silently */ }

  // Live spend from Meta API — spend for today, fetched in real time.
  // This is what powers the ADS/O (en cours) column.
  // Only fetches when Meta credentials are configured; null otherwise.
  const liveSpendByProduct = new Map<string, number>();
  try {
    const { data: metaSettings } = await supabaseAdmin
      .from("ad_platform_settings")
      .select("access_token, account_id, is_active")
      .eq("platform", "meta")
      .maybeSingle();

    if (metaSettings && (metaSettings as { is_active: boolean }).is_active) {
      const { MetaAdsClient } = await import("@/lib/ads/meta/client");
      const { matchCampaignsToProducts } = await import("@/lib/ads/matcher");
      const today = new Date().toISOString().slice(0, 10);
      const client = new MetaAdsClient(
        (metaSettings as { access_token: string }).access_token,
        (metaSettings as { account_id: string }).account_id
      );
      // ⚡ Dépense du jour gardée 5 min (avant : appel Meta à chaque filtre)
      const { unstable_cache } = await import("next/cache");
      const liveResult = await unstable_cache(
        () => client.getCampaignSpend(today, today),
        ["dash-meta-live-spend", (metaSettings as { account_id: string }).account_id, today],
        { revalidate: 300 },
      )();
      if (liveResult.ok && liveResult.campaigns.length > 0) {
        const productList = ps.map((p) => ({ id: p.id, sku: p.sku, name: p.name }));
        const { loadCampaignKeywordMap, productByCampaignKeyword } = await import("@/lib/ads/matcher");
        const kwMap = await loadCampaignKeywordMap();
        const rest: typeof liveResult.campaigns = [];
        for (const c of liveResult.campaigns) {
          const pid = productByCampaignKeyword(c.campaign_name, kwMap);
          if (pid) liveSpendByProduct.set(pid, (liveSpendByProduct.get(pid) ?? 0) + Number(c.spend));
          else rest.push(c);
        }
        const { matches } = matchCampaignsToProducts(productList, rest);
        for (const m of matches) {
          if (m.total_spend > 0) liveSpendByProduct.set(m.product_id, (liveSpendByProduct.get(m.product_id) ?? 0) + m.total_spend);
        }
      }
    }
  } catch { /* live fetch failed — ads_live stays null */ }

  // Fix: filter orders by period FIRST, then get items for those orders only
  // This prevents counting all-time orders when a date filter is active
  let ordPeriodQ = supabase
    .from("orders")
    .select("id,status,is_paid,total_amount_mad,estimated_profit,real_profit_mad,cogs_total,delivery_cost_real_mad,return_cost_mad");
  ordPeriodQ = ordPeriodQ.is("metadata->>store", null);
  if (filter) {
    ordPeriodQ = ordPeriodQ.gte("created_at", filter.from).lte("created_at", filter.to + "T23:59:59");
  }
  // pagination (Supabase = 1000 lignes max par requête)
  const periodOrders: unknown[] = [];
  ordPeriodQ = ordPeriodQ.order("id", { ascending: true });
  for (let from = 0; from < 50000; from += 1000) {
    const { data: part } = await ordPeriodQ.range(from, from + 999);
    periodOrders.push(...((part ?? []) as unknown[]));
    if (!part || part.length < 1000) break;
  }
  const periodOrderIds = ((periodOrders ?? []) as { id: string }[]).map((o) => o.id);
  if (!periodOrderIds.length) return ps.map((p) => makeEmptyPerf(p, imageByProduct.get(p.id) ?? null, realAdSpendByProduct.get(p.id)));

  const productIds = ps.map((p) => p.id);
  const items = await inChunks<{ product_id: string; order_id: string; quantity: number | null }>(periodOrderIds, (c) => supabase
    .from("order_items").select("product_id,order_id,quantity").in("product_id", productIds).in("order_id", c));
  if (!items?.length) return ps.map((p) => makeEmptyPerf(p, imageByProduct.get(p.id) ?? null, realAdSpendByProduct.get(p.id)));

  const orderIds = [...new Set((items as { order_id: string }[]).map((i) => i.order_id))];

  const orders = await inChunks<unknown>(orderIds, (c) => supabase
    .from("orders")
    .select("id,status,is_paid,total_amount_mad,estimated_profit,real_profit_mad,cogs_total,delivery_cost_real_mad,return_cost_mad,actual_delivery_cost,expected_delivery_cost,is_exchange")
    .in("id", c));
  type OrderRow = {
    id: string; status: string; is_paid: boolean; total_amount_mad: number;
    estimated_profit: number; real_profit_mad: number | null;
    cogs_total: number; delivery_cost_real_mad: number; return_cost_mad: number;
    actual_delivery_cost: number | null; expected_delivery_cost: number | null; is_exchange: boolean | null;
  };
  const ordersMap = new Map<string, OrderRow>();
  for (const o of (orders ?? []) as unknown as OrderRow[]) {
    ordersMap.set(o.id, o);
  }

  // "Confirmés"/"Expédiés" = commandes qui SONT PASSÉES par cette étape
  // (historique réel), même si annulées/perdues ensuite — sinon une commande
  // confirmée puis annulée, ou expédiée puis perdue par Digylog, disparaît à
  // tort des compteurs par produit.
  const everConfirmedIds = new Set<string>();
  const everShippedIds   = new Set<string>();
  if (orderIds.length > 0) {
    const histRows = await inChunks<{ order_id: string; to_status: string }>(orderIds, (c) => supabaseAdmin
      .from("order_status_history")
      .select("order_id, to_status")
      .in("to_status", ["confirmed", "sent_to_delivery"])
      .in("order_id", c));
    for (const h of histRows) {
      if (h.to_status === "confirmed") everConfirmedIds.add(h.order_id);
      if (h.to_status === "sent_to_delivery") everShippedIds.add(h.order_id);
    }
  }

  const qtyByProdOrder = new Map<string, number>();
  for (const it of items as { product_id: string; order_id: string; quantity: number | null }[]) {
    const k = it.product_id + ":" + it.order_id;
    qtyByProdOrder.set(k, (qtyByProdOrder.get(k) ?? 0) + (it.quantity ?? 1));
  }
  const productOrders = new Map<string, string[]>();
  for (const item of (items as { product_id: string; order_id: string }[])) {
    if (!productOrders.has(item.product_id)) productOrders.set(item.product_id, []);
    productOrders.get(item.product_id)!.push(item.order_id);
  }

  return ps.map((p) => {
    const oIds = productOrders.get(p.id) ?? [];
    const rows = [...new Set(oIds)].map((id) => ordersMap.get(id)).filter(Boolean) as OrderRow[];

    const SHIPPED  = new Set(["sent_to_delivery","in_transit","delivered","paid","exchanged","returned","refused_delivery"]);
    const DELV     = new Set(["delivered","paid","exchanged"]);
    const RETOURS  = new Set(["returned","refused_delivery"]);
    const activeRows = rows.filter((r) => r.status !== "cancelled"); // CA/profit: hors annulées

    const lead_count             = rows.length;
    const confirmed_count        = rows.filter((r) => everConfirmedIds.has(r.id) || r.status === "confirmed").length;
    const cancelled_after_confirm = rows.filter((r) => r.status === "cancelled" && everConfirmedIds.has(r.id)).length;
    const shipped_count          = rows.filter((r) => everShippedIds.has(r.id) || SHIPPED.has(r.status)).length;
    const delivered_count        = rows.filter((r) => DELV.has(r.status)).length;
    const returned_count         = rows.filter((r) => RETOURS.has(r.status)).length;
    const refused_count          = rows.filter((r) => r.status === "refused_delivery").length;

    // Les 5 KPI, formules exactes
    const confirmation_rate = lead_count > 0
      ? Math.round(confirmed_count / lead_count * 1000) / 10 : 0;
    const cancellation_rate = confirmed_count > 0        // Annulation avant expédition
      ? Math.round(cancelled_after_confirm / confirmed_count * 1000) / 10 : 0;
    const shipping_rate = confirmed_count > 0            // Taux d'expédition
      ? Math.round(shipped_count / confirmed_count * 1000) / 10 : 0;
    // Taux de livraison = livrées ÷ colis terminés (hors colis encore en route)
    const finished_count = delivered_count + returned_count
      + rows.filter((r) => r.status === "cancelled" && everShippedIds.has(r.id)).length;
    const delivery_rate = finished_count > 0
      ? Math.round(delivered_count / finished_count * 1000) / 10 : 0;
    const refusal_rate = shipped_count > 0               // Taux de retour
      ? Math.round(returned_count / shipped_count * 1000) / 10 : 0;

    // ✅ 04/12 audit : CA potentiel / profit estimé = commandes encore vivantes seulement
    // (avant : les refus au téléphone et les retours étaient comptés dans le CA Total)
    const DEAD = new Set(["refused", "returned", "refused_delivery"]);
    const potentialRows = activeRows.filter((r) => !DEAD.has(r.status));
    const total_revenue    = potentialRows.reduce((s, r) => s + (r.total_amount_mad ?? 0), 0);
    const real_revenue     = activeRows.filter((r) => r.is_paid).reduce((s, r) => s + (r.total_amount_mad ?? 0), 0);
    const estimated_profit = potentialRows.reduce((s, r) => s + (r.estimated_profit ?? 0), 0);
    const total_cogs       = activeRows.reduce((s, r) => s + (r.cogs_total ?? 0), 0);
    const total_delivery_cost = activeRows.reduce((s, r) => s + (r.delivery_cost_real_mad ?? 0), 0);
    const return_losses    = activeRows.reduce((s, r) => s + (r.return_cost_mad ?? 0), 0);

    // Real ad spend from a connected platform (Meta/Google/TikTok) takes
    // priority over the manual ads_cost_mad field on the product. The manual
    // field was a one-time estimate; the synced value reflects what was
    // actually spent during the selected period.
    const realAdSpend   = realAdSpendByProduct.get(p.id);
    const adsCostToUse  = realAdSpend ?? 0; // jamais d estimation
    const is_real_ad_spend = realAdSpend !== undefined;

    // real_profit_mad stored on each order already nets out the product's
    // manual ads_cost_mad at order time. When a real synced spend exists for
    // the period, replace that estimate with the real total instead.

    // « Profit Réel » affiché (demande de Zack 22/11) = profit de CHAQUE commande
    // LIVRÉE (payée ou pas encore versée), SANS la pub : prix − (achat + emballage
    // de la fiche × qté) − livraison. Échange = 0 produit. Même calcul que
    // « Profit en attente » du dashboard. Le statut Perte/Rentable garde la pub.
    const unitGoods = p.purchase_price_mad != null
      ? Number(p.purchase_price_mad) + Number(p.packaging_cost_mad ?? 0)
      : null;
    const deliveredRows = rows.filter((r) => DELV.has(r.status));
    const delivered_profit = Math.round(deliveredRows.reduce((s, r) => {
      const qty = qtyByProdOrder.get(p.id + ":" + r.id) ?? 1;
      const goods = r.is_exchange ? 0 : unitGoods != null ? unitGoods * qty : (r.cogs_total ?? 0);
      const delivery = r.actual_delivery_cost ?? r.expected_delivery_cost ?? 35;
      return s + (r.total_amount_mad ?? 0) - goods - delivery;
    }, 0) * 100) / 100;
    const delivered_revenue = deliveredRows.reduce((s, r) => s + (r.total_amount_mad ?? 0), 0);

    const real_margin_pct  = delivered_revenue > 0
      ? Math.round(delivered_profit / delivered_revenue * 1000) / 10 : 0;

    // Statut = profit des livrées MOINS la pub de la période
    // ✅ 04/12 audit : plus jamais de pub inventée (ads_cost_mad × leads) — sans synchro = 0 réel
    const net_after_ads = delivered_profit - (is_real_ad_spend ? adsCostToUse : 0);
    const performance_status =
      lead_count === 0 ? "no_data" :
      net_after_ads < 0 ? "losing" :
      delivered_revenue > 0 && net_after_ads / delivered_revenue >= 0.15 ? "profitable" : "needs_review";

    // ── Ads budget analysis ─────────────────────────────────────────────────
    // Number of days in the selected period (default 30 if no filter)
    const nbDays = filter
      ? Math.max(1, Math.round((new Date(filter.to).getTime() - new Date(filter.from).getTime()) / 86400_000) + 1)
      : 30;

    // Total ads spend for this product (real from platform API or manual estimate × leads)
    const ads_total = is_real_ad_spend ? adsCostToUse : 0;

    // Profit sans ads = what's left after ALL costs except ads
    // = sale_price - (total_cost - ads_cost) = pure margin before ad spend
    // ADS MAX ESTIMÉ = (prix_vente - prix_achat - charges) ÷ 4
    // Marge sans ads = sale_price - total_cost (sans la part ads déjà dans total_cost)
    // ✅ 04/12 : marge par livrée RÉELLE (livrées de la période), sinon fiche
    // (vente − achat − emballage − livraison − confirmation, SANS pub estimée).
    const marge_fiche = p.sale_price_mad - Number(p.purchase_price_mad ?? 0) - Number(p.packaging_cost_mad ?? 0)
      - Number(p.shipping_cost_mad ?? 35) - Number(p.confirmation_cost_mad ?? 0);
    const marge_sans_ads = delivered_count > 0
      ? delivered_profit / delivered_count - Number(p.confirmation_cost_mad ?? 0)
      : marge_fiche;
    // Livrées ÷ commandes terminées (les commandes encore en cours ne comptent pas)
    const EN_COURS = new Set(["new", "pending", "confirmed", "no_answer", "sent_to_delivery", "in_transit"]);
    const terminees = rows.filter((r) => !EN_COURS.has(r.status)).length;
    const livrees_par_commande = terminees > 0 ? delivered_count / terminees : 0;
    // Break-even : pub max par commande = marge/livrée × livrées par commande
    const cpa_breakeven = Math.max(0, Math.round(marge_sans_ads * livrees_par_commande));
    const cpa_cible_5050 = Math.round(cpa_breakeven / 2);
    // Pub max par LIVRÉE pour 0 profit = la marge par livrée
    const ads_max_estimation = marge_sans_ads > 0 ? Math.round(marge_sans_ads) : 0;

    // ADS MAX RÉEL = total ads Meta dépensés ÷ nombre livré
    // = coût réel en ads pour chaque commande livrée
    // Basé sur ads_total (dépense réelle Meta OU estimation × leads). Avant:
    // adsCostToUse = coût estimé PAR LEAD quand pas de synchro → résultat faux.
    const ads_max_real = delivered_count > 0 && ads_total > 0
      ? Math.round(ads_total / delivered_count)
      : 0;

    // COÛT PAR LIVRÉ = total pub ÷ commandes livrées
    const cost_per_delivered = ads_max_real;
    // COÛT PAR LEAD = total pub ÷ leads
    const cost_per_lead = lead_count > 0 && ads_total > 0
      ? Math.round(ads_total / lead_count)
      : 0;

    // Suppress nbDays unused warning — kept for future daily budget feature
    void nbDays;

    return {
      product_id: p.id, product_name: p.name, sku: p.sku,
      image_url: imageByProduct.get(p.id) ?? null,
      sale_price_mad: p.sale_price_mad, total_cost_mad: p.total_cost_mad,
      unit_profit: p.estimated_profit_mad, ads_cost_mad: adsCostToUse, is_real_ad_spend,
      lead_count, confirmed_count, delivered_count, returned_count, refused_count,
      cancelled_after_confirm, shipped_count,
      confirmation_rate, cancellation_rate, shipping_rate, delivery_rate, refusal_rate,
      total_revenue, real_revenue, estimated_profit, real_profit: delivered_profit,
      total_cogs, total_delivery_cost, return_losses, real_margin_pct,
      performance_status: performance_status as ProductPerformance["performance_status"],
      ads_total, ads_max_estimation, ads_max_real, cost_per_delivered, cost_per_lead,
      ads_live: liveSpendByProduct.get(p.id) ?? null,
      marge_par_livree: Math.round(marge_sans_ads),
      livrees_par_commande: Math.round(livrees_par_commande * 1000) / 1000,
      cpa_breakeven, cpa_cible_5050,
      en_cours_count: rows.length - terminees, finished_count,
    };
  });
}

function makeEmptyPerf(
  p: { id: string; name: string; sku: string; sale_price_mad: number; total_cost_mad: number; estimated_profit_mad: number; ads_cost_mad: number },
  imageUrl: string | null = null,
  realAdSpend?: number
): ProductPerformance {
  return {
    product_id: p.id, product_name: p.name, sku: p.sku,
    image_url: imageUrl,
    sale_price_mad: p.sale_price_mad, total_cost_mad: p.total_cost_mad,
    unit_profit: p.estimated_profit_mad,
    ads_cost_mad: realAdSpend ?? 0,
    is_real_ad_spend: realAdSpend !== undefined,
    lead_count: 0, confirmed_count: 0, cancelled_after_confirm: 0, shipped_count: 0,
    delivered_count: 0, returned_count: 0, refused_count: 0,
    confirmation_rate: 0, cancellation_rate: 0, shipping_rate: 0, delivery_rate: 0, refusal_rate: 0,
    total_revenue: 0, real_revenue: 0, estimated_profit: 0, real_profit: 0,
    total_cogs: 0, total_delivery_cost: 0, return_losses: 0, real_margin_pct: 0,
    performance_status: "no_data",
    ads_total: 0, ads_max_estimation: 0, ads_max_real: 0, cost_per_delivered: 0, cost_per_lead: 0, ads_live: null,
    marge_par_livree: 0, livrees_par_commande: 0, cpa_breakeven: 0, cpa_cible_5050: 0,
    en_cours_count: 0, finished_count: 0,
  };
}

// ── Daily finance ──────────────────────────────────────────────────────────────
export async function getDailyFinance(days = 30, storeId?: string): Promise<DailyFinance[]> {
  const supabase = await createClient();
  const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);

  const { data } = await supabase
    .from("orders")
    .select("created_at,status,is_paid,total_amount_mad,estimated_profit,real_profit_mad")
    .is("metadata->>store", null)
    .gte("created_at", since)
    .neq("status", "cancelled");

  const map = new Map<string, DailyFinance>();
  const CONF = new Set(["confirmed","sent_to_delivery","in_transit","delivered","paid","exchanged","returned","refused_delivery"]);
  const DELV = new Set(["delivered","paid","exchanged"]);

  for (const o of (data ?? []) as {
    created_at: string; status: string; is_paid: boolean;
    total_amount_mad: number; estimated_profit: number; real_profit_mad: number | null;
  }[]) {
    const day = o.created_at.slice(0, 10);
    if (!map.has(day)) map.set(day, {
      day, leads:0, confirmed:0, delivered:0, returned:0,
      estimated_revenue:0, real_revenue:0, estimated_profit:0, real_profit:0,
    });
    const d = map.get(day)!;
    d.leads++;
    if (CONF.has(o.status)) d.confirmed++;
    if (DELV.has(o.status)) d.delivered++;
    if (o.status === "returned") d.returned++;
    d.estimated_revenue += o.total_amount_mad ?? 0;
    if (o.is_paid) d.real_revenue += o.total_amount_mad ?? 0;
    d.estimated_profit += o.estimated_profit ?? 0;
    if (o.is_paid) d.real_profit += o.real_profit_mad ?? 0;
  }

  return [...map.values()].sort((a, b) => b.day.localeCompare(a.day));
}

// ── Delivery claims ────────────────────────────────────────────────────────────
export async function getDeliveryClaims(): Promise<{ claims: DeliveryClaim[]; total: number }> {
  const supabase = await createClient();

  const { data } = await supabase
    .from("orders")
    .select("id,order_number,customer_name,customer_phone,delivery_tracking_number,total_amount_mad,status,is_paid,return_cost_mad,delivery_cost_real_mad,updated_at")
    .is("metadata->>store", null)
    .in("status", ["delivered","paid","returned"])
    .order("updated_at", { ascending: false })
    .limit(200);

  const claims = ((data ?? []) as {
    id: string; order_number: string; customer_name: string; customer_phone: string;
    delivery_tracking_number: string | null; total_amount_mad: number;
    status: string; is_paid: boolean; return_cost_mad: number;
    delivery_cost_real_mad: number; updated_at: string;
  }[])
    .filter((o) =>
      (["delivered","paid"].includes(o.status) && !o.is_paid) ||
      o.status === "returned"
    )
    .map((o) => ({
      ...o,
      claim_amount: ["delivered","paid"].includes(o.status) && !o.is_paid
        ? o.total_amount_mad : o.return_cost_mad,
      claim_type: (["delivered","paid"].includes(o.status) && !o.is_paid
        ? "pending_collection"
        : o.status === "returned" ? "return_claim" : "other") as DeliveryClaim["claim_type"],
    }));

  const total = claims.reduce((s, c) => s + c.claim_amount, 0);
  return { claims, total };
}
