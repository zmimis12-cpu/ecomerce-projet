import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { getProfitController, type CtrlLine } from "@/lib/finance/controller";
import { saveControllerConfig } from "@/lib/finance/actions";

export const metadata: Metadata = { title: "Profit Controller" };
export const dynamic = "force-dynamic";

const m = (n: number | null | undefined) => (n == null ? "N/A" : Math.round(n).toLocaleString("fr-MA"));
const LIGHT: Record<string, { dot: string; label: string; cls: string }> = {
  vert: { dot: "🟢", label: "VERT", cls: "bg-green-100 text-green-800" },
  orange: { dot: "🟠", label: "ORANGE", cls: "bg-amber-100 text-amber-800" },
  rouge: { dot: "🔴", label: "ROUGE", cls: "bg-red-100 text-red-800" },
  insuffisant: { dot: "⚪", label: "Données insuffisantes", cls: "bg-slate-100 text-slate-700" },
};
const Badge = ({ l }: { l: string }) => <span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold ${LIGHT[l].cls}`}>{LIGHT[l].dot} {LIGHT[l].label}</span>;
const cls = (n: number) => (n >= 0 ? "text-green-700" : "text-red-600");

function Lines({ rows, title }: { rows: CtrlLine[]; title: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <p className="border-b px-3 py-2 text-sm font-semibold">{title}</p>
      <table className="w-full text-xs">
        <thead className="bg-muted/40 text-left"><tr>
          <th className="p-2">Statut</th><th className="p-2">Nom</th><th className="p-2">Produit</th><th className="p-2 text-right">Pub DH</th>
          <th className="p-2 text-right">Cmd</th><th className="p-2 text-right">Conf.</th><th className="p-2 text-right">CPL</th>
          <th className="p-2 text-right">Cible</th><th className="p-2 text-right">Break-even</th><th className="p-2 text-right">Résultat prév.</th>
        </tr></thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id} className="border-t">
              <td className="p-2"><Badge l={l.light} /></td>
              <td className="max-w-[260px] truncate p-2" title={l.name}>{l.name}</td>
              <td className="p-2">{l.productName}</td>
              <td className="p-2 text-right font-mono">{m(l.spend)}</td>
              <td className="p-2 text-right font-mono">{l.leads}</td>
              <td className="p-2 text-right font-mono">{l.confirmed}</td>
              <td className="p-2 text-right font-mono">{m(l.cpl)}</td>
              <td className="p-2 text-right font-mono">{m(l.cplTarget)}</td>
              <td className="p-2 text-right font-mono">{m(l.cplBreakEven)}</td>
              <td className={`p-2 text-right font-mono ${l.projected == null ? "" : cls(l.projected)}`}>{m(l.projected)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={10} className="p-3 text-muted-foreground">Aucune dépense sur la période.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default async function ProfitControllerPage() {
  await requireRole(["super_admin", "admin", "manager", "finance"]);
  const d = await getProfitController();
  const c = d.cfg;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Profit Controller</h1>
        <p className="text-sm text-muted-foreground">
          {d.from} → {d.to} ({c.controllerDays} j, heure du Maroc, cohortes mûres = plus de {c.maturityDays} j) · objectif : bénéfice net = {c.adProfitTargetPct} % de la pub · taux historiques de chaque produit ·
          lecture seule : aucune campagne n&apos;est modifiée sans ta validation. Estimations prévisionnelles, jamais un bénéfice garanti.{" "}
          <Link href="/admin/finance/produits" className="underline">Finance produits</Link>
        </p>
      </div>

      {(() => {
        const g = d.global; const pct = (n: number) => `${Math.round(n)} DH`;
        const unm = g.metaTotal - g.metaAttributed;
        return (<>
          <div className={`rounded-xl border p-4 ${g.forecast < 0 ? "bg-red-50" : g.forecast < g.goalProfit ? "bg-amber-50" : "bg-green-50"}`}>
            <p className="text-sm font-semibold">Contrôle financier GLOBAL — tous les comptes Meta + autres plateformes, tous les produits ({d.from} → {d.to})</p>
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
              <div><p className="text-xs text-muted-foreground">Ads consommées</p><b>{pct(g.adsTotal)}</b></div>
              <div><p className="text-xs text-muted-foreground">Marge prévisionnelle avant Ads</p><b>{pct(g.marginBefore)}</b></div>
              <div><p className="text-xs text-muted-foreground">Objectif de bénéfice ({c.adProfitTargetPct} %)</p><b>{pct(g.goalProfit)}</b></div>
              <div><p className="text-xs text-muted-foreground">Résultat prévisionnel</p><b className={cls(g.forecast)}>{pct(g.forecast)}</b></div>
              <div><p className="text-xs text-muted-foreground">Marge supplémentaire nécessaire</p><b>{pct(g.missing)}</b></div>
            </div>
            <p className="mt-2 text-sm"><b>Décision proposée :</b> {g.decision}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Marge = commandes rattachées aux campagnes × break-even CPL des cohortes mûres. Prévisionnel ≠ bénéfice garanti. Aucune action automatique.</p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Dépense déjà engagée aujourd&apos;hui</p><p className="text-xl font-bold">{pct(g.spendToday)}</p>
              <p className="text-[11px] text-muted-foreground">dont campagnes 🟢/🟠 : {pct(g.greenSpendToday)}</p></div>
            <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Encore autorisé : campagnes rentables (🟢/🟠)</p><p className="text-xl font-bold">{pct(g.profitableRoom)}</p>
              <p className="text-[11px] text-muted-foreground">plafond budget global {pct(c.dailyBudgetCap)}/j − déjà dépensé</p></div>
            <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Encore autorisé : NOUVEAUX TESTS</p><p className="text-xl font-bold">{pct(g.testsRoom)}</p>
              <p className="text-[11px] text-muted-foreground">marge de risque du jour {pct(g.riskRoom)} (plafond perte {pct(c.maxLossPerDay)}) ∩ budgets de test restants</p></div>
          </div>

          <div className="rounded-xl border bg-card p-4 text-sm">
            <p className="font-semibold">Réalisé · Prévisionnel · Encaissé (séparés)</p>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div><p className="text-xs text-muted-foreground">Résultat RÉALISÉ — cohortes mûres ({d.matureFrom} → {d.matureTo}, pub de ces jours)</p><b className={cls(d.pnl.realisedMature)}>{pct(d.pnl.realisedMature)}</b></div>
              <div><p className="text-xs text-muted-foreground">PRÉVISIONNEL — cohortes récentes non mûres ({d.recentFrom} → {d.to})</p><b className={cls(d.pnl.forecastRecent)}>{pct(d.pnl.forecastRecent)}</b></div>
              <div><p className="text-xs text-muted-foreground">ENCAISSÉ — virements transporteur, 30 j</p><b>{pct(d.pnl.cashIn)}</b></div>
              <div><p className="text-xs text-muted-foreground">Livré, pas encore versé (à encaisser)</p><b>{pct(d.pnl.receivable)}</b></div>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">Délai de livraison COD : une commande n&apos;est jugée qu&apos;après {c.maturityDays} jours. Les commandes plus récentes restent « prévisionnel » : leur perte n&apos;est pas réalisée tant que les colis ne sont pas clôturés.
              {!d.pnl.matureReconciled && " ⚠ plus de 5 % de la pub des cohortes mûres n'est pas attribuée à un produit."}</p>
          </div>

          <div className={`rounded-xl border p-4 text-sm ${unm / Math.max(1, g.metaTotal) > 0.02 || g.ordersUnmatched > 0 ? "bg-amber-50" : "bg-card"}`}>
            <p className="font-semibold">Réconciliation de la pub (aucune dépense oubliée)</p>
            <p className="mt-1">Meta, tous comptes, {c.controllerDays} j : <b>{pct(g.metaTotal)}</b> = rattachée à un produit {pct(g.metaAttributed)} + sans produit {pct(unm)}. Autres plateformes (TikTok/Google) : {pct(g.other)}.</p>
            <p>Contrôle croisé avec la synchro du dashboard (product_ad_spend Meta) : {pct(g.dashMeta)} · écart {pct(g.metaTotal - g.dashMeta)}.</p>
            <p>La dépense est comptée même sans commande ni UTM. {g.ordersUnmatched} commande(s) sur {g.ordersWindow} n&apos;ont pas pu être rattachées à une campagne (UTM manquante / autre canal) : elles ne baissent aucune pub.</p>
            {g.unmapped.length > 0 && <p className="mt-1 text-amber-800">Campagnes sans produit : {g.unmapped.map((u) => `${u.name} (${Math.round(u.spend)} DH)`).join(" · ")} — <Link href="/admin/finance/pub" className="underline">assigner</Link></p>}
          </div>

          {d.accounts.length > 0 && (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <p className="border-b px-3 py-2 text-sm font-semibold">Par compte publicitaire (consolidé)</p>
              <table className="w-full text-xs"><thead className="bg-muted/40 text-left"><tr><th className="p-2">Compte</th><th className="p-2 text-right">Pub</th><th className="p-2 text-right">Aujourd&apos;hui</th><th className="p-2 text-right">Cmd</th><th className="p-2 text-right">Marge avant pub</th><th className="p-2 text-right">Résultat prév.</th></tr></thead>
                <tbody>{d.accounts.map((a) => (<tr key={a.account} className="border-t"><td className="p-2 font-mono">{a.account}</td><td className="p-2 text-right font-mono">{m(a.spend)}</td><td className="p-2 text-right font-mono">{m(a.spendToday)}</td><td className="p-2 text-right font-mono">{a.leads}</td><td className="p-2 text-right font-mono">{m(a.margin)}</td><td className={`p-2 text-right font-mono ${cls(a.result)}`}>{m(a.result)}</td></tr>))}</tbody></table>
            </div>
          )}
        </>);
      })()}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Pub attribuée ({c.controllerDays} j)</p><p className="text-xl font-bold">{m(d.spendTotal)} DH</p></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Résultat prévisionnel</p>
          <p className={`text-xl font-bold ${cls(d.products.reduce((t, p) => t + p.projected, 0))}`}>{m(d.products.reduce((t, p) => t + p.projected, 0))} DH</p></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Perte prévisionnelle aujourd&apos;hui</p>
          <p className={`text-xl font-bold ${d.lossToday < 0 ? "text-red-600" : "text-green-700"}`}>{m(d.lossToday)} DH</p><p className="text-[11px] text-muted-foreground">plafond {m(c.maxLossPerDay)} DH</p></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Alertes</p><p className="text-xl font-bold">{d.alerts.length}</p></div>
      </div>

      {d.alerts.length > 0 && (
        <div className="space-y-1 rounded-xl border bg-card p-3 text-sm">
          <p className="font-semibold">Alertes</p>
          {d.alerts.map((a, i) => <p key={i}>{a.level === "rouge" ? "🔴" : "🟠"} {a.text}</p>)}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border bg-card">
        <p className="border-b px-3 py-2 text-sm font-semibold">Par produit — cibles, budget autorisé et recommandation</p>
        <table className="w-full text-xs">
          <thead className="bg-muted/40 text-left"><tr>
            <th className="p-2">Statut</th><th className="p-2">Produit</th><th className="p-2 text-right">Pub</th><th className="p-2 text-right">Cmd</th>
            <th className="p-2 text-right">CPL réel</th><th className="p-2 text-right">CPL cible</th><th className="p-2 text-right">CPL break-even</th>
            <th className="p-2 text-right">CPA conf. cible</th><th className="p-2 text-right">CPA livré cible / BE</th>
            <th className="p-2 text-right">Résultat prév.</th><th className="p-2 text-right">Test restant</th><th className="p-2 text-right">Marge de perte</th>
          </tr></thead>
          <tbody>
            {d.products.map((p) => (
              <tr key={p.productId} className="border-t align-top">
                <td className="p-2"><Badge l={p.light} /></td>
                <td className="p-2 font-medium">{p.name}<p className="max-w-[320px] whitespace-normal text-[11px] font-normal text-muted-foreground">{p.advice}</p>
                  {p.leadsNeeded != null && <p className="max-w-[320px] whitespace-normal text-[11px] font-normal text-muted-foreground">
                    Pour {m(p.dailyAvgSpend)} DH/j à la cible : ≈ {p.leadsNeeded} cmd, ≈ {p.deliveriesNeeded} livrées, net prévu ≈ {m(p.expectedNet)} DH/j</p>}
                </td>
                <td className="p-2 text-right font-mono">{m(p.spend)}</td><td className="p-2 text-right font-mono">{p.leads}</td>
                <td className="p-2 text-right font-mono">{m(p.cpl)}</td><td className="p-2 text-right font-mono">{m(p.cplTarget)}</td><td className="p-2 text-right font-mono">{m(p.cplBreakEven)}</td>
                <td className="p-2 text-right font-mono">{m(p.cpaConfirmedTarget)}</td>
                <td className="p-2 text-right font-mono">{m(p.cpaDeliveredTarget)} / {m(p.cpaDeliveredBreakEven)}</td>
                <td className={`p-2 text-right font-mono ${cls(p.projected)}`}>{m(p.projected)}</td>
                <td className={`p-2 text-right font-mono ${p.testRemaining < 0 ? "text-red-600" : ""}`}>{m(p.testRemaining)}</td>
                <td className={`p-2 text-right font-mono ${p.lossRoom <= 0 ? "text-red-600" : ""}`}>{m(p.lossRoom)}</td>
              </tr>
            ))}
            {!d.products.length && <tr><td colSpan={12} className="p-3 text-muted-foreground">Aucune dépense attribuée à un produit sur la période.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 rounded-xl border bg-card p-4 text-xs">
        <p className="text-sm font-semibold">Justification des break-even (cohortes mûres, toutes les commandes reçues au dénominateur)</p>
        {d.products.map((p) => { const b = p.basis; const r = (x: number | null) => (x == null ? "N/A" : `${Math.round(x * 1000) / 10} %`); return (
          <div key={p.productId} className="rounded border p-2">
            <p className="font-semibold">{p.name} — break-even CPL {m(p.cplBreakEven)} DH · cible {m(p.cplTarget)} DH</p>
            <p>Cohorte mûre {b.period} : <b>{b.leads}</b> reçues → <b>{b.confirmed}</b> confirmées ({r(b.c)}) → <b>{b.shipped}</b> expédiées ({r(b.s)}) → <b>{b.delivered}</b> livrées ({r(b.d)} des expédiées) · {b.failed} retours/refus · {b.stuck} encore sans issue (comptées NON livrées). Taux de livraison global utilisé = <b>{b.qPct == null ? "N/A" : `${b.qPct} %`}</b> (livrées ÷ reçues).</p>
            <p>Cohorte récente non mûre {b.recent.period} : {b.recent.leads} reçues, {b.recent.delivered} livrées ({b.recent.qPct == null ? "N/A" : `${b.recent.qPct} %`}), {b.recent.inTransit} en route, {b.recent.pending} à traiter — à titre indicatif, remonte avec le temps.</p>
            <p>Charges prises en compte (par unité) : prix {m(b.charges.price)} · achat {m(b.charges.supplier)} (payé à la livraison) · livraison {m(b.charges.delivery)} (livrées) · emballage {m(b.charges.ship)} (expédiées) · confirmation {m(b.charges.confirm)} (confirmées) · échec livraison {m(b.charges.fail)} · coût/lead {m(b.charges.lead)}.</p>
            <p>Réalisé (cohortes mûres) {p.realised == null ? "N/A" : `${m(p.realised)} DH`} · prévisionnel récent {p.forecastRecent == null ? "N/A" : `${m(p.forecastRecent)} DH`} · encaissé 30 j {m(p.cashIn)} DH · à encaisser {m(p.receivable)} DH.</p>
          </div>); })}
      </div>

      <Lines rows={d.campaigns} title="Par campagne (attribution : utm_campaign)" />
      <Lines rows={d.creatives} title="Par créatif (attribution : code vidéo ↔ pubs)" />

      <details className="rounded-xl border bg-card p-4" open>
        <summary className="cursor-pointer text-sm font-semibold">Réglages de protection du capital</summary>
        <form action={saveControllerConfig} className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {([
            ["adProfitTargetPct", "Objectif bénéfice net ÷ pub (%)", c.adProfitTargetPct],
            ["testBudgetPerProduct", "Budget de test max par produit (DH)", c.testBudgetPerProduct],
            ["testBudgetPerCreative", "Budget de test max par créatif (DH)", c.testBudgetPerCreative],
            ["maxLossPerDay", "Perte max / jour (DH)", c.maxLossPerDay],
            ["maxLossPerProduct", "Perte max / produit sur la période (DH)", c.maxLossPerProduct],
            ["controllerDays", "Période d'analyse (jours, 1–30)", c.controllerDays],
            ["maturityDays", "Maturité d'une cohorte (jours, 7–45)", c.maturityDays],
            ["dailyBudgetCap", "Budget pub global max / jour (DH)", c.dailyBudgetCap],
          ] as const).map(([k, label, v]) => (
            <label key={k} className="space-y-1"><span className="block text-xs text-muted-foreground">{label}</span>
              <input name={k} defaultValue={v} className="w-full rounded border px-2 py-1" /></label>
          ))}
          <div className="col-span-full"><button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">Enregistrer</button></div>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">CPL cible = break-even ÷ (1 + objectif %). VERT ≤ cible · ORANGE ≤ break-even · ROUGE &gt; break-even. « Données insuffisantes » tant que l&apos;échantillon est trop petit.</p>
      </details>
    </div>
  );
}
