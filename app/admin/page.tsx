import type { Metadata } from "next";
import {
  ShoppingCart, CheckCircle, Truck, RotateCcw,
  DollarSign, TrendingUp, AlertTriangle, Send, Package,
  PhoneCall, CreditCard,
} from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { hasRole } from "@/lib/auth/roles";
import {
  getDashboardSummary, getProductPerformance, getDailyFinance, getAdSpendByPlatform,
} from "@/lib/dashboard/queries";
import { KpiCard, RateBadge } from "@/components/dashboard/kpi-card";
import { StoreFilter } from "@/components/shared/store-filter";
import { DateRangeFilter } from "@/components/dashboard/date-range-filter";
import { getStoreOptions } from "@/lib/delivery/store-filter-helper";
import { ProductPerformanceTable } from "@/components/dashboard/product-performance-table";
import { FinanceChart } from "@/components/dashboard/finance-chart";
import { AdSpendByPlatform } from "@/components/dashboard/ad-spend-by-platform";
import { WhatsAppConfirmStats } from "@/components/dashboard/whatsapp-confirm-stats";
import { getWhatsAppStats } from "@/lib/whatsapp/stats";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

function mad(n: number) {
  return n.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " MAD";
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const session        = await requireRole([
    "super_admin","admin","manager","finance","call_center_agent","scanner_agent"
  ]);
  const canSeeFinance  = hasRole(session.role, ["super_admin","admin","manager","finance"]);
  const sp             = await searchParams;
  const storeId        = sp.store || undefined;
  // Période : par défaut le MOIS EN COURS · ?period=all = tout · ?from=&to= = période choisie
  const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const todayMa = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Casablanca" });
  const showAll = sp.period === "all";
  const from = showAll ? undefined : isDate(sp.from) ? sp.from : todayMa.slice(0, 8) + "01";
  const to   = showAll ? undefined : isDate(sp.to) ? sp.to : todayMa;
  const filter = from && to
    ? { from, to, storeId }
    : storeId ? { from: "2020-01-01", to: "2099-12-31", storeId } : undefined;
  const periodLabel = from && to
    ? (from === to ? new Date(from).toLocaleDateString("fr-FR") : `du ${new Date(from).toLocaleDateString("fr-FR")} au ${new Date(to).toLocaleDateString("fr-FR")}`)
    : "depuis le début";

  const [summary, products, daily, storeOptions, adSpendByPlatform, waStats] = await Promise.all([
    canSeeFinance ? getDashboardSummary(filter) : null,
    canSeeFinance ? getProductPerformance(filter) : null,
    canSeeFinance ? getDailyFinance(14, storeId) : null,
    getStoreOptions(),
    canSeeFinance ? getAdSpendByPlatform(filter) : null,
    canSeeFinance ? getWhatsAppStats(from ?? "2020-01-01", to ?? todayMa).catch(() => null) : null,
  ]);

  // ── Store filter indicator for title
  const selectedStore = storeOptions.find(s => s.id === storeId);

  // ── Alerts ────────────────────────────────────────────────────────────────────
  const alerts: { type: "warn"|"danger"; text: string }[] = [];
  if (summary) {
    if (summary.delivery_rate < 30)
      alerts.push({ type:"danger", text:`Taux de livraison critique: ${summary.delivery_rate.toFixed(1)}%` });
    else if (summary.delivery_rate < 50)
      alerts.push({ type:"warn",   text:`Taux de livraison bas: ${summary.delivery_rate.toFixed(1)}%` });
    if (summary.real_profit < 0)
      alerts.push({ type:"danger", text:`Profit réel négatif: ${mad(summary.real_profit)}` });
    if (summary.returned_count > 0 && summary.delivered_count > 0) {
      const returnRate = summary.returned_count / summary.delivered_count * 100;
      if (returnRate > 20)
        alerts.push({ type:"warn", text:`Taux de retour élevé: ${returnRate.toFixed(1)}%` });
    }
    if (summary.pending_collection > 0)
      alerts.push({ type:"warn",  text:`${mad(summary.pending_collection)} à collecter auprès du transporteur` });
  }

  // ── Extra KPIs from DB — sent_to_delivery count ───────────────────────────────
  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Bonjour <span className="font-medium">{session.displayName}</span> —{" "}
          {new Date().toLocaleDateString("fr-MA", { weekday:"long", day:"numeric", month:"long" })}
        </p>
      </div>

      {canSeeFinance && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
          <DateRangeFilter from={from ?? ""} to={to ?? ""} all={showAll} />
          <StoreFilter stores={storeOptions} />
          <span className="text-xs text-muted-foreground">
            Période : <b>{periodLabel}</b>{selectedStore ? ` · ${selectedStore.name}` : ""}
          </span>
        </div>
      )}

      {/* Restricted view */}
      {!canSeeFinance && (
        <div className="rounded-xl border bg-card p-6 text-center space-y-2">
          <CheckCircle className="h-10 w-10 text-green-500 mx-auto" />
          <p className="font-semibold">Accès limité</p>
          <p className="text-sm text-muted-foreground">
            Accédez à votre file d&apos;attente via le menu Call Center.
          </p>
        </div>
      )}

      {canSeeFinance && summary && (
        <>
          {/* ── ALERTS ── */}
          {alerts.length > 0 && (
            <div className="space-y-2">
              {alerts.map((a, i) => (
                <div key={i} className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
                  a.type === "danger"
                    ? "border-red-200 bg-red-50 text-red-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}>
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  {a.text}
                </div>
              ))}
            </div>
          )}

          {/* ── FUNNEL ── */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Funnel commandes
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              <KpiCard label="Leads"          value={summary.total_leads.toLocaleString()}
                icon={ShoppingCart} />
              <KpiCard label="Confirmés"       value={summary.confirmed_count.toLocaleString()}
                icon={CheckCircle} variant="blue"
                sub={`${summary.confirmation_rate.toFixed(1)}% taux conf.`} />
              <KpiCard label="Expédiés"        value={summary.shipped_count.toLocaleString()}
                icon={Send} variant="blue"
                sub={`${summary.shipping_rate.toFixed(1)}% taux exp.`} />
              <KpiCard label="En transit"      value={summary.in_transit_count.toLocaleString()}
                icon={Truck} variant="blue" />
              <KpiCard label="Livrés"          value={summary.delivered_count.toLocaleString()}
                icon={Package} variant="green"
                sub={`${summary.delivery_rate.toFixed(1)}% taux livr.`} />
              <KpiCard label="Payés"           value={summary.paid_count.toLocaleString()}
                icon={DollarSign} variant="green" />
              <KpiCard label="Retours"         value={summary.returned_count.toLocaleString()}
                icon={RotateCcw} variant={summary.returned_count > 0 ? "red" : "default"} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <RateBadge rate={summary.confirmation_rate} label="Taux de Confirmation" threshold={50}
                na={summary.total_leads === 0}
                note={`${summary.confirmed_count} confirmés / ${summary.total_leads} leads`} />
              <RateBadge rate={summary.delivery_rate}     label="Taux de Livraison (colis clôturés)" threshold={70}
                na={(summary.finished_ship_count ?? 0) === 0}
                note={`${summary.delivered_count}/${summary.finished_ship_count ?? 0} clôturés · ${summary.open_ship_count ?? 0} encore en route${(summary.finished_ship_count ?? 0) < 10 ? " · ⚠ pas encore fiable" : ""} — livrés/expédiés à date ${summary.delivered_over_shipped ?? "N/A"}% · livrés/leads ${summary.delivered_over_leads ?? "N/A"}% · maturation ${summary.maturation_rate ?? "N/A"}%`} />
            </div>
          </section>

          {/* ── FINANCE ── */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Finance réelle
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <KpiCard label="CA Estimé"       value={mad(summary.estimated_revenue)}
                icon={DollarSign} />
              <KpiCard label="CA Réel Collecté" value={mad(summary.real_revenue)}
                icon={TrendingUp} variant="green" highlight
                sub="Commandes marquées payées" />
              <KpiCard label="À Collecter"     value={mad(summary.pending_collection)}
                icon={AlertTriangle} variant="amber"
                sub="Livrées non payées" />
              {(summary.net_a_recevoir_by_carrier ?? []).map((c) => (
                <KpiCard key={c.carrier} label={`Net à Recevoir — ${c.label}`} value={mad(c.amount)}
                  icon={AlertTriangle} variant="default"
                  sub={`${c.count} livrée${c.count > 1 ? "s" : ""} non payée${c.count > 1 ? "s" : ""}, après frais`} />
              ))}
              <KpiCard label="Net à Recevoir — Total" value={mad((summary as {net_a_recevoir?:number}).net_a_recevoir ?? 0)}
                icon={AlertTriangle} variant="green" highlight
                sub="Toutes sociétés de livraison, après frais" />
              <KpiCard label="Net Collecté"     value={mad((summary as {net_collected?:number}).net_collected ?? 0)}
                icon={TrendingUp} variant="green" highlight
                sub="Digylog / Speedaf (net des frais) + livreur propre (montant intégral)" />
              <KpiCard label="Livré par Digylog" value={(summary.digylog_count ?? 0).toLocaleString()}
                icon={Package} variant="default"
                sub="Commandes via Digylog" />
              <KpiCard label="Livré par Speedaf" value={((summary as {speedaf_count?:number}).speedaf_count ?? 0).toLocaleString()}
                icon={Package} variant="default"
                sub="Comparatif complet : Livraison → Comparatif transporteurs" />
              <KpiCard label="Livré par nous"    value={(summary.self_delivery_count ?? 0).toLocaleString()}
                icon={Truck} variant="default"
                sub={`${mad(summary.self_delivery_revenue ?? 0)} collecté (livreur propre)`} />
              <KpiCard label="Profit Estimé"   value={mad(summary.estimated_profit)}
                icon={TrendingUp} />
              <KpiCard label="Profit Réel (avant pub)" value={mad((summary as {real_profit_before_ads?:number}).real_profit_before_ads ?? 0)}
                variant={((summary as {real_profit_before_ads?:number}).real_profit_before_ads ?? 0) >= 0 ? "green" : "red"}
                icon={TrendingUp} highlight
                sub="Commandes payées : vente − produit − livraison − emballage" />
              <KpiCard label="Total Pub (Meta + TikTok + Google)"       value={mad((summary as {total_ads_spend?:number}).total_ads_spend ?? 0)}
                icon={AlertTriangle} variant="red"
                sub={`Dépense Meta de tous les comptes (TVA incluse) + TikTok + Google Ads · Ads Manager hors TVA : ${mad((summary as {ads_spent_info?:number}).ads_spent_info ?? 0)}${(summary as {ads_charged_error?:string|null}).ads_charged_error ? " · ⚠️ lecture Meta incomplète" : ""}`} />
              <KpiCard label="Confirmation"     value={mad((summary as {total_call_center_cost?:number}).total_call_center_cost ?? 0)}
                icon={PhoneCall} variant="red"
                sub="Confirmation (fiche produit) × commandes payées traitées par un agent" />
              <KpiCard label="Éditeurs vidéo"  value={mad((summary as {total_editor_cost?:number}).total_editor_cost ?? 0)}
                icon={PhoneCall} variant="red"
                sub="Selon le mode de chaque éditeur : commission (commandes payées), salaire ou par produit" />
              <KpiCard label="Autres Charges"  value={mad((summary as {total_other_expenses?:number}).total_other_expenses ?? 0)}
                icon={CreditCard} variant="red"
                sub="Frais généraux (Dépenses & Cartes) — informatif, pas déduit ci-dessus" />
              <KpiCard label="Profit Net Final" value={mad((summary as {true_final_profit?:number}).true_final_profit ?? 0)}
                variant={((summary as {true_final_profit?:number}).true_final_profit ?? 0) >= 0 ? "green" : "red"}
                icon={TrendingUp} highlight
                sub="Toutes les commandes LIVRÉES (payées ou en attente de virement) − Pub réelle − Confirmation − Éditeurs" />
              <KpiCard label="Dont en attente de virement (déjà inclus)" value={mad((summary as {pending_profit?:number}).pending_profit ?? 0)}
                icon={Truck} variant="amber"
                sub={`${(summary as {pending_orders_count?:number}).pending_orders_count ?? 0} commandes LIVRÉES pas encore payées par Digylog — déjà comptées dans le Profit Net Final`} />
              <KpiCard label="En transit (non compté)" value={mad((summary as {transit_margin?:number}).transit_margin ?? 0)}
                icon={Truck} variant="default"
                sub={`${(summary as {transit_count?:number}).transit_count ?? 0} commandes encore en route — pas comptées tant qu'elles ne sont pas livrées`} />
              <KpiCard label="Pertes Retours"  value={mad(summary.total_return_losses)}
                icon={RotateCcw} variant="red" />
            </div>
            <div className="rounded-xl border bg-card p-4">
              <p className="mb-3 text-sm font-semibold">Calcul e-commerce COD — break-even et 50/50</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <KpiCard label="Marge / livrée (avant pub)" value={mad(summary.marge_par_livree ?? 0)}
                  sub="Vente − produit − emballage − livraison − confirmation − éditeurs" />
                <KpiCard label="Livrées / commande" value={`${Math.round((summary.livrees_par_commande ?? 0) * 100)} %`}
                  sub="Livrées ÷ commandes terminées (hors commandes encore en cours)" />
                <KpiCard label="CPA max (0 profit)" value={mad(summary.cpa_breakeven ?? 0)} variant="amber"
                  sub={`Pub max par commande reçue = marge × livrées/cmd (≈ ${((summary.cpa_breakeven ?? 0) / 9.82).toFixed(1)} $)`} />
                <KpiCard label="CPA cible 50/50" value={mad(summary.cpa_cible_5050 ?? 0)} variant="green"
                  sub={`Moitié de la marge pour la pub, moitié profit (≈ ${((summary.cpa_cible_5050 ?? 0) / 9.82).toFixed(1)} $)`} />
                <KpiCard label="CPA actuel" value={mad(summary.cpa_actuel ?? 0)}
                  variant={(summary.cpa_actuel ?? 0) <= (summary.cpa_breakeven ?? 0) ? "green" : "red"}
                  sub={`Pub ÷ commandes reçues (≈ ${((summary.cpa_actuel ?? 0) / 9.82).toFixed(1)} $)`} />
                <KpiCard label="Pub / livrée" value={mad(summary.pub_par_livree ?? 0)}
                  variant={(summary.pub_par_livree ?? 0) <= (summary.marge_par_livree ?? 0) ? "green" : "red"}
                  sub="Pub ÷ livrées — doit rester sous la marge / livrée" />
                <KpiCard label="ROAS (CA livré ÷ pub)" value={String(summary.roas ?? 0)}
                  variant={(summary.roas ?? 0) >= (summary.roas_breakeven ?? 0) ? "green" : "red"}
                  sub={`Break-even : ${summary.roas_breakeven ?? 0} · cible 50/50 : ${((summary.roas_breakeven ?? 0) * 2).toFixed(2)}`} />
              </div>
            </div>
            {adSpendByPlatform && adSpendByPlatform.rows.length > 0 && (
              <AdSpendByPlatform rows={adSpendByPlatform.rows} grandTotal={adSpendByPlatform.grand_total} />
            )}
            {waStats && <WhatsAppConfirmStats s={waStats} />}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <KpiCard label="COGS"            value={mad(summary.total_cogs)}   />
              <KpiCard label="Coût Livraison"  value={mad(summary.total_delivery_cost)} icon={Truck} />
            </div>
          </section>

          {/* ── CHARTS ── */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border bg-card p-5">
              <FinanceChart data={daily ?? []} metric="real_revenue" />
            </div>
            <div className="rounded-xl border bg-card p-5">
              <FinanceChart data={daily ?? []} metric="real_profit" />
            </div>
          </section>

          {/* ── PRODUCT TABLE ── */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Performance par produit
              </h2>
              <a href="/admin/finance" className="text-xs text-primary hover:underline">
                Vue complète →
              </a>
            </div>
            <div className="rounded-xl border bg-card overflow-hidden">
              <ProductPerformanceTable data={products ?? []} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
