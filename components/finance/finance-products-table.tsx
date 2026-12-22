"use client";
import { Fragment, useState } from "react";
import { scenario, type ProductFinance } from "@/lib/finance/engine";
import { saveProductFinance } from "@/lib/finance/actions";
import { cn } from "@/lib/utils";

type Row = {
  product_id: string; name: string; sku: string | null; ads: number; status: string; statusLabel: string; missingCosts: boolean;
  funnel: { leads: number; confirmed: number; shipped: number; delivered: number; paid: number; failed: number; inTransit: number; toShip: number; pendingLeads: number };
  rates: Record<string, number | null> & { closed: number };
  histRates: { c: number | null; s: number | null; d: number | null; closedCount: number };
  observed: Record<string, number | null>;
  forecast: { delivered: number; result: number; resultPerDelivered: number | null };
  breakEven: { q: number; cplBreakEven: number; cpaConfirmedBreakEven: number | null; cpaDeliveredBreakEven: number | null; profitableEvenWithFreeAds: boolean };
  targets: { cplTarget: number; cpaConfirmedTarget: number | null; cpaDeliveredTarget: number | null } | null;
  budgetBreakEven: { budget: number; expectedRevenue: number; roasBreakEven: number | null };
  minDeliveryRate: number | null; receivable: number; potentialRevenue: number;
  pf: ProductFinance;
  pfFwd: ProductFinance;
};

const m = (n: number | null | undefined) => (n == null ? "N/A" : Math.round(n).toLocaleString("fr-MA"));
const pc = (n: number | null | undefined) => (n == null ? "N/A" : `${Math.round(n * 1000) / 10} %`);
const STATUS_CLS: Record<string, string> = {
  deficitaire: "bg-red-100 text-red-800", break_even: "bg-amber-100 text-amber-800", rentable_sous_objectif: "bg-lime-100 text-lime-800",
  objectif_atteint: "bg-green-100 text-green-800", candidat_scaling: "bg-emerald-600 text-white",
};

function Line({ k, v, f }: { k: string; v: string; f?: string }) {
  return <div className="flex justify-between gap-3 border-b py-1 text-xs"><span title={f} className={f ? "cursor-help underline decoration-dotted" : ""}>{k}</span><b className="font-mono">{v}</b></div>;
}

function Simulator({ r }: { r: Row }) {
  const [custom, setCustom] = useState(50);
  const leads = r.funnel.leads || 100;
  const c = r.histRates.c ?? 0.6, s = r.histRates.s ?? 0.9;
  const rates = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, custom / 100, ...(r.histRates.d != null ? [r.histRates.d] : [])];
  return (
    <div className="overflow-x-auto">
      <div className="mb-2 flex items-center gap-2 text-xs">
        Simulateur sur {leads} leads, confirmation {pc(c)}, expédition {pc(s)}, pub {m(r.ads)} DH · taux perso
        <input type="number" value={custom} onChange={(e) => setCustom(Number(e.target.value) || 0)} className="w-16 rounded border px-1" /> %
      </div>
      <table className="w-full text-xs">
        <thead><tr className="text-left text-muted-foreground">
          {["Livraison", "Livrées", "CA", "Fournisseur", "Logistique+conf", "Retours", "Pub", "Résultat", "/ livrée", "CPL max", "CPA conf. max", "CPA livré max", "CPA livré cible", "ROAS BE", "Taux livr. min"].map((h) => <th key={h} className="px-2 py-1">{h}</th>)}
        </tr></thead>
        <tbody>{rates.map((d, i) => {
          const sc = scenario(r.pfFwd, leads, c, s, d, r.ads);
          return (
            <tr key={i} className={cn("border-t", i === rates.length - 1 && r.histRates.d != null && "bg-blue-50")}>
              <td className="px-2 py-1 font-semibold">{Math.round(d * 100)} %{i === 6 ? " (perso)" : i === 7 ? " (réel)" : ""}</td>
              <td className="px-2 py-1">{m(sc.delivered)}</td><td className="px-2 py-1">{m(sc.revenue)}</td><td className="px-2 py-1">{m(sc.supplier)}</td>
              <td className="px-2 py-1">{m(sc.logistics)}</td><td className="px-2 py-1">{m(sc.returns)}</td><td className="px-2 py-1">{m(sc.adSpend)}</td>
              <td className={cn("px-2 py-1 font-bold", sc.result >= 0 ? "text-green-700" : "text-red-600")}>{m(sc.result)}</td>
              <td className="px-2 py-1">{m(sc.resultPerDelivered)}</td><td className="px-2 py-1">{m(sc.cplBreakEven)}</td>
              <td className="px-2 py-1">{m(sc.cpaConfirmedBreakEven)}</td><td className="px-2 py-1">{m(sc.cpaDeliveredBreakEven)}</td>
              <td className="px-2 py-1">{m(sc.targets?.cpaDeliveredTarget)}</td><td className="px-2 py-1">{sc.roasBreakEven ?? "N/A"}</td>
              <td className="px-2 py-1">{pc(sc.minDeliveryRate)}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

export function FinanceProductsTable({ rows, mode }: { rows: Row[]; mode: string }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) return <p className="text-sm text-muted-foreground">Aucune donnée sur la période.</p>;
  const H = ["Produit", "Statut", "Pub", "Leads", "Conf.", "Exp.", "En route", "Livrés", "Échecs", "Tx conf", "Tx livr. clôturés", "CPL", "CPA conf.", "CPA livré", "CPL max (0 profit)", "CPL cible", "Résultat à date", mode === "acquisition" ? "Résultat prévu" : "—", "/ livrée prévu"];
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-xs">
        <thead><tr className="border-b bg-secondary/30">{H.map((h) => <th key={h} className="whitespace-nowrap px-2 py-2 text-left text-[10px] font-semibold uppercase text-muted-foreground">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => {
            const o = r.observed; const prov = r.funnel.inTransit + r.funnel.toShip + r.funnel.pendingLeads > 0;
            return (
              <Fragment key={r.product_id}>
                <tr className="cursor-pointer border-b hover:bg-secondary/30" onClick={() => setOpen(open === r.product_id ? null : r.product_id)}>
                  <td className="px-2 py-2 font-semibold">{open === r.product_id ? "▾" : "▸"} {r.name}</td>
                  <td className="px-2 py-2"><span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", STATUS_CLS[r.status] ?? "bg-gray-100 text-gray-600")}>{r.statusLabel}</span></td>
                  <td className="px-2 py-2 font-mono">{m(r.ads)}</td>
                  <td className="px-2 py-2 font-mono">{r.funnel.leads}</td><td className="px-2 py-2 font-mono">{r.funnel.confirmed}</td>
                  <td className="px-2 py-2 font-mono">{r.funnel.shipped}</td><td className="px-2 py-2 font-mono">{r.funnel.inTransit}</td>
                  <td className="px-2 py-2 font-mono">{r.funnel.delivered}</td><td className="px-2 py-2 font-mono">{r.funnel.failed}</td>
                  <td className="px-2 py-2 font-mono">{pc(r.rates.confirmation)}</td>
                  <td className="px-2 py-2 font-mono">{pc(r.rates.deliveryClosed)} <span className="text-muted-foreground">({r.rates.closed}){r.rates.closed < 10 ? " ⚠" : ""}</span></td>
                  <td className="px-2 py-2 font-mono">{m(o.cpl)}</td><td className="px-2 py-2 font-mono">{m(o.cpaConfirmed)}</td>
                  <td className="px-2 py-2 font-mono">{m(o.cpaDelivered)}{prov && o.cpaDelivered != null ? <span className="text-amber-600"> provisoire</span> : ""}</td>
                  <td className={cn("px-2 py-2 font-mono font-semibold", o.cpl != null && o.cpl <= r.breakEven.cplBreakEven ? "text-green-700" : "text-red-600")}>{m(r.breakEven.cplBreakEven)}</td>
                  <td className="px-2 py-2 font-mono">{r.targets ? m(r.targets.cplTarget) : "—"}</td>
                  <td className={cn("px-2 py-2 font-mono font-bold", (o.result ?? 0) >= 0 ? "text-green-700" : "text-red-600")}>{m(o.result)}</td>
                  <td className={cn("px-2 py-2 font-mono font-bold", r.forecast.result >= 0 ? "text-green-700" : "text-red-600")}>{mode === "acquisition" ? m(r.forecast.result) : "—"}</td>
                  <td className="px-2 py-2 font-mono">{m(r.forecast.resultPerDelivered)}</td>
                </tr>
                {open === r.product_id && (
                  <tr className="bg-secondary/10"><td colSpan={H.length} className="space-y-4 p-4">
                    <div className="grid gap-6 md:grid-cols-3">
                      <div>
                        <p className="mb-1 text-xs font-semibold">Funnel et taux</p>
                        <Line k="Leads / confirmés / expédiés" v={`${r.funnel.leads} / ${r.funnel.confirmed} / ${r.funnel.shipped}`} />
                        <Line k="Livrés / payés / échecs" v={`${r.funnel.delivered} / ${r.funnel.paid} / ${r.funnel.failed}`} />
                        <Line k="À expédier / en route / en attente d'appel" v={`${r.funnel.toShip} / ${r.funnel.inTransit} / ${r.funnel.pendingLeads}`} />
                        <Line k="Taux expédition" v={pc(r.rates.shipping)} f="Expédiés ÷ Confirmés" />
                        <Line k="Livrés ÷ expédiés à date" v={pc(r.rates.deliveredOverShipped)} f="Livrés ÷ Expédiés" />
                        <Line k="Lead → livré" v={pc(r.rates.leadToDelivered)} f="Livrés ÷ Leads" />
                        <Line k="Maturation logistique" v={pc(r.rates.maturation)} f="Colis clôturés ÷ expédiés" />
                        <Line k="Paiement transporteur" v={pc(r.rates.carrierPayment)} f="Payés ÷ Livrés" />
                        <Line k="Historique (cohortes clôturées)" v={`conf ${pc(r.histRates.c)} · exp ${pc(r.histRates.s)} · livr ${pc(r.histRates.d)} (${r.histRates.closedCount} colis)`} />
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-semibold">Argent (DH)</p>
                        <Line k="CA potentiel (commandes vivantes)" v={m(r.potentialRevenue)} />
                        <Line k="CA réalisé (livrées)" v={m(o.revenue)} f="Somme des montants des commandes livrées (payées ou non)" />
                        <Line k="Créances transporteur" v={m(r.receivable)} f="Livrées pas encore payées − frais de livraison" />
                        <Line k="Fournisseur" v={m(o.supplier)} f="Prix d'achat figé × pièces des livrées (fournisseur payé à la livraison)" />
                        <Line k="Confirmation" v={m(o.confirmation)} f="Confirmées × coût de l'agent ; 0 DH si confirmée par WhatsApp auto (1 seul coût par commande)" />
                        <Line k="Frais WhatsApp" v={m(o.waFees)} f="ESTIMATION : messages Utility envoyés × 0,23 DH, même sans confirmation — à rapprocher de la facture Meta" />
                        <Line k="Emballage (expédiés)" v={m(o.shipping)} />
                        <Line k="Livraison (livrées)" v={m(o.delivery)} />
                        <Line k="Retours / échecs" v={m(o.returns)} />
                        <Line k="Marge avant pub" v={m(o.marginBeforeAds)} />
                        <Line k="Pub réelle" v={m(o.adSpend)} />
                        <Line k="Résultat contributif à date" v={m(o.result)} f="CA réalisé − coûts variables − pub" />
                        <Line k="Résultat prévisionnel" v={m(r.forecast.result)} f="Livrées acquises + commandes ouvertes × taux historiques" />
                        <Line k="ROAS livré / break-even" v={`${o.roasDelivered ?? "N/A"} / ${r.budgetBreakEven.roasBreakEven ?? "N/A"}`} />
                        <Line k="ROI pub" v={o.roiAds == null ? "N/A" : `${o.roiAds} %`} />
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-semibold">Seuils (taux historiques)</p>
                        <Line k="CPL / CPA conf. / CPA livré actuels" v={`${m(o.cpl)} / ${m(o.cpaConfirmed)} / ${m(o.cpaDelivered)}`} />
                        <Line k="CPL max (0 profit)" v={m(r.breakEven.cplBreakEven)} f="M = q(P − C − CL − ED − CC − CE) − c·s·(1−d)·CR − CF (confirmation + emballage à la livraison)" />
                        <Line k="CPA confirmé max" v={m(r.breakEven.cpaConfirmedBreakEven)} f="M ÷ c" />
                        <Line k="CPA livré max" v={m(r.breakEven.cpaDeliveredBreakEven)} f="M ÷ q" />
                        <Line k="CPL / CPA conf. / CPA livré cibles" v={r.targets ? `${m(r.targets.cplTarget)} / ${m(r.targets.cpaConfirmedTarget)} / ${m(r.targets.cpaDeliveredTarget)}` : "objectif non défini"} />
                        <Line k="Budget pub max (0 profit)" v={m(r.budgetBreakEven.budget)} f="CPL max × leads" />
                        <Line k="Taux de livraison minimum" v={pc(r.minDeliveryRate)} f="Taux pour que le CPL actuel = CPL max" />
                        {!r.breakEven.profitableEvenWithFreeAds && <p className="text-xs font-semibold text-red-600">⚠ Pas rentable même avec une pub gratuite.</p>}
                        <form action={saveProductFinance} className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <input type="hidden" name="product_id" value={r.product_id} />
                          <label>Fournisseur payé
                            <select name="supplier_terms" defaultValue={r.pf.supplierTerms} className="w-full rounded border px-1 py-1">
                              <option value="delivered">à la livraison</option><option value="shipped">à l&apos;expédition</option>
                            </select></label>
                          <label>Objectif / livrée (DH)<input name="target_profit_per_delivered_mad" defaultValue={r.pf.targetProfitPerDelivered ?? ""} className="w-full rounded border px-1 py-1" /></label>
                          <label>Coût échec livraison<input name="fail_cost_mad" defaultValue={r.pf.failCost} className="w-full rounded border px-1 py-1" /></label>
                          <label>Coût par lead<input name="lead_cost_mad" defaultValue={r.pf.leadCost} className="w-full rounded border px-1 py-1" /></label>
                          <button className="col-span-2 rounded bg-primary py-1 text-primary-foreground">Enregistrer la fiche (historisée)</button>
                        </form>
                      </div>
                    </div>
                    <Simulator r={r} />
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
