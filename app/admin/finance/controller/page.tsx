import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { getProfitController, type CtrlLine } from "@/lib/finance/controller";
import { saveControllerConfig } from "@/lib/finance/actions";
import { getGuardState, getGuardLog } from "@/lib/finance/guard";
import { getPixelHealth } from "@/lib/meta/pixel-health";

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
const WIN: Record<string, { label: string; cls: string }> = {
  aucun: { label: "—", cls: "text-muted-foreground" },
  potentiel: { label: "🟡 Winner potentiel", cls: "bg-yellow-100 text-yellow-800" },
  financier: { label: "🟢 Winner financier", cls: "bg-green-100 text-green-800" },
  scalable: { label: "🏆 Winner scalable", cls: "bg-emerald-200 text-emerald-900" },
};
const WinBadge = ({ w }: { w: string }) => <span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold ${WIN[w].cls}`}>{WIN[w].label}</span>;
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
          <th className="p-2">Winner (cohortes mûres)</th><th className="p-2 text-right">Colis clôturés / résultat réel</th>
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
              <td className="p-2"><WinBadge w={l.winner} /></td>
              <td className="p-2 text-right font-mono">{l.matureClosed} / {l.realResult == null ? "N/A" : m(l.realResult)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={12} className="p-3 text-muted-foreground">Aucune dépense sur la période.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default async function ProfitControllerPage() {
  await requireRole(["super_admin", "admin", "manager", "finance"]);
  const [d, gs, glog, ph] = await Promise.all([getProfitController(), getGuardState(), getGuardLog(), getPixelHealth().catch(() => null)]);
  const incomplete = !gs || gs.incomplete || (Date.now() - new Date(gs.at).getTime() > 40 * 60_000); // pas de lecture récente = incomplet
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


      {ph && (
        <div className={`rounded-xl border p-4 ${ph.warnings.length ? "bg-amber-50" : "bg-green-50"}`}>
          <p className="text-sm font-semibold">{ph.warnings.length ? "⚠️" : "✅"} Santé pixel Meta (24 h) — {ph.orders24h} commandes réelles</p>
          <div className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            {ph.pixels.map((p) => (
              <div key={p.pixelId} className="rounded border bg-white/60 p-2">
                <p className="font-semibold">{p.name ?? "Pixel"} <span className="font-mono text-muted-foreground">{p.pixelId}</span></p>
                {p.error ? <p className="text-red-600">{p.error}</p> : (
                  <p>Lead {p.perEvent["Lead"] ?? 0} · Purchase {p.perEvent["Purchase"] ?? 0} · PageView {p.perEvent["PageView"] ?? 0} · OrderConfirmed {p.perEvent["OrderConfirmed"] ?? 0}
                    <br />Navigateur {p.browser} · Serveur (Conversions API) {p.server}</p>
                )}
              </div>
            ))}
          </div>
          {ph.warnings.map((w) => <p key={w} className="mt-1 text-xs text-amber-900">• {w}</p>)}
          {ph.capiErrors.slice(0, 5).map((e) => (
            <p key={e.at + e.eventId} className="mt-1 text-[11px] text-red-700">{e.at.slice(5, 16).replace("T", " ")} · {e.event} · {e.eventId} · {e.error}</p>
          ))}
          <p className="mt-2 text-[11px] text-muted-foreground">Lead/Purchase attendus ≈ 2 × commandes (navigateur + serveur, dédupliqués par event_id). Les erreurs d&apos;envoi serveur sont gardées dans app_settings <code>capi_errors</code>.</p>
        </div>
      )}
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
            <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Plafond de dépense restant (≠ budget rentable)</p><p className="text-xl font-bold">{pct(g.profitableRoom)}</p>
              <p className="text-[11px] text-muted-foreground">plafond global {pct(c.dailyBudgetCap)}/j − déjà dépensé. Ce n&apos;est PAS un budget rentable : le budget rentable = commandes × CPL cible (ci-dessous).</p></div>
            <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Encore autorisé : NOUVEAUX TESTS</p><p className="text-xl font-bold">{incomplete ? "Contrôle incomplet" : pct(g.testsRoom)}</p>
              <p className="text-[11px] text-muted-foreground">marge de risque du jour {pct(g.riskRoom)} (plafond perte {pct(c.maxLossPerDay)}) ∩ budgets de test restants</p></div>
          </div>

          <div className="rounded-xl border bg-card p-4 text-sm">
            <p className="font-semibold">Garde globale — consolidation de {gs?.accountsTotal ?? 9} sources (comptes Meta + TikTok + Google, dépenses non attribuées) {gs && <span className="ml-2 text-xs font-normal text-muted-foreground">mise à jour {new Date(gs.at).toLocaleString("fr-MA", { timeZone: "Africa/Casablanca" })} · {gs.accountsRead}/{gs.accountsTotal} comptes lus · alertes seulement, aucune pause automatique</span>}</p>
            {incomplete && <p className="mt-2 rounded-lg border border-red-300 bg-red-50 p-2 text-sm font-semibold text-red-700">⚠ Contrôle incomplet — aucun nouveau budget recommandé.{gs?.incompleteReasons?.length ? ` (${gs.incompleteReasons.join(" · ")})` : " (lecture trop ancienne ou absente)"}</p>}
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div><p className="text-xs text-muted-foreground">Dépenses cumulées ({c.controllerDays} j)</p><b>{pct(g.adsTotal)}</b><p className="text-[11px] text-muted-foreground">aujourd&apos;hui {pct(g.spendToday)}</p></div>
              <div><p className="text-xs text-muted-foreground">Budget CIBLE des commandes obtenues</p><b>{pct(g.targetBudgetTotal)}</b><p className="text-[11px] text-muted-foreground">Σ commandes × CPL cible (produit sans cohorte mûre = 0)</p></div>
              <div><p className="text-xs text-muted-foreground">Budget BREAK-EVEN</p><b>{pct(g.breakEvenBudgetTotal)}</b><p className="text-[11px] text-muted-foreground">Σ commandes × CPL break-even</p></div>
              <div><p className="text-xs text-muted-foreground">Dépassement du budget cible</p><b className={g.overTarget > 0 ? "text-red-600" : "text-green-700"}>{pct(g.overTarget)}</b></div>
              <div><p className="text-xs text-muted-foreground">Perte maximale potentielle</p><b className="text-red-600">{gs ? pct(gs.maxPotentialLoss) : pct(g.potentialLossNow)}</b><p className="text-[11px] text-muted-foreground">perte déjà au-delà du break-even {pct(g.potentialLossNow)} + budgets actifs restants du jour sans aucune commande</p></div>
              <div><p className="text-xs text-muted-foreground">Risque supplémentaire autorisé</p><b>{incomplete ? "Contrôle incomplet" : pct(g.riskRoom)}</b><p className="text-[11px] text-muted-foreground">plafond {pct(c.maxLossPerDay)} − perte déjà prévue aujourd&apos;hui ({pct(Math.max(0, -g.netToday))})</p></div>
              <div><p className="text-xs text-muted-foreground">Budget de testing restant (vague {pct(c.testWaveBudget)})</p><b>{incomplete ? "Contrôle incomplet" : pct(g.testsRoom)}</b><p className="text-[11px] text-muted-foreground">vague dépensée {pct(g.testWaveSpent)} · produits en test {g.testingProducts}/{c.maxTestProducts} · comptes {g.testingAccounts}/{c.maxTestAccounts}</p></div>
              <div><p className="text-xs text-muted-foreground">Dépenses ENGAGÉES (campagnes actives)</p><b>{gs ? pct(gs.engagedDaily) : "—"}</b><p className="text-[11px] text-muted-foreground">budgets journaliers actifs{gs ? ` · restant aujourd'hui ${pct(gs.engagedRemainingToday)}` : ""}</p></div>
            </div>
            {glog.length > 0 && <p className="mt-2 text-[11px] text-muted-foreground">Exécutions (24 h) : {glog.length} · dernière {new Date(glog[0].at).toLocaleTimeString("fr-MA", { timeZone: "Africa/Casablanca" })} ({glog[0].read} sources) · alertes envoyées au total : {glog.reduce((t, x) => t + x.sent, 0)} {glog.reduce((t, x) => t + x.sent, 0) === 0 && "(aucun canal d'envoi configuré : alertes visibles ici seulement)"}</p>}
            {gs && gs.alerts.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">{gs.alerts.map((a, i) => <li key={i} className={a.level === "rouge" ? "text-red-700" : "text-amber-700"}>{a.text}</li>)}</ul>}
            {gs && <details className="mt-2 text-xs"><summary className="cursor-pointer">Détail par compte ({gs.accounts.length}) et campagnes actives ({gs.activeCampaigns.length})</summary>
              <table className="mt-1 w-full"><thead><tr className="text-left"><th>Compte</th><th className="text-right">Dépensé auj.</th><th className="text-right">Campagnes actives</th><th className="text-right">Budget engagé /j</th><th>Lecture</th></tr></thead>
                <tbody>{gs.accounts.map((a) => <tr key={a.account} className="border-t"><td>{a.label}</td><td className="text-right">{m(a.spendToday)}</td><td className="text-right">{a.activeCampaigns}</td><td className="text-right">{m(a.engaged)}</td><td>{a.ok ? "OK" : `⚠ ${a.error ?? "non lisible"}`}</td></tr>)}</tbody></table>
              <ul className="mt-1 list-disc pl-5">{gs.activeCampaigns.map((a) => <li key={a.id}>{a.account} · {a.name} · {m(a.budgetMad)} DH/j ({a.kind})</li>)}</ul></details>}
            <p className="mt-2 text-[11px] text-muted-foreground">Charges fixes mensuelles : {pct(g.fixedMonthly)} DH → {pct(g.fixedWindow)} DH sur {c.controllerDays} j · résultat prévisionnel après charges fixes : <b className={cls(g.netAfterFixed)}>{pct(g.netAfterFixed)}</b>. Les charges fixes se règlent plus bas.</p>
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
                <td className="p-2 font-medium">{p.name} <WinBadge w={p.winner} /><p className="max-w-[320px] whitespace-normal text-[11px] font-normal text-muted-foreground">{incomplete ? "Contrôle incomplet — aucun nouveau budget recommandé." : p.advice}</p>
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
            <p>Charges prises en compte (par unité) : prix {m(b.charges.price)} · achat {m(b.charges.supplier)} (payé à la livraison) · livraison {m(b.charges.delivery)} (livrées) · emballage {m(b.charges.ship)} (expédiées) · confirmation {m(b.charges.confirm)} (confirmées) · échec livraison {m(b.charges.fail)} · coût/lead {m(b.charges.lead)} · montage vidéo {m(b.charges.editor)} (par livrée). Charges ACTUELLES de référence : les résultats observés gardent les charges réelles historiques.</p>
            {p.editor && <p>Montage vidéo de la cohorte mûre : <b>{m(p.editor.known)} DH réels</b> ({p.editor.knownCount} commandes avec montant enregistré) + <b>{m(p.editor.estimated)} DH estimés</b> ({p.editor.estimatedCount} commandes sans montant, tarif de référence) — l&apos;estimation n&apos;est pas une charge comptable vérifiée.</p>}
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
            ["dailyBudgetCap", "Plafond de dépense global / jour (DH) — ≠ budget rentable", c.dailyBudgetCap],
            ["testWaveBudget", "Testing : budget initial max par vague (DH)", c.testWaveBudget],
            ["maxTestProducts", "Testing : produits testés en même temps", c.maxTestProducts],
            ["maxTestAccounts", "Testing : comptes de test", c.maxTestAccounts],
            ["testCreativesPerWave", "Testing : créatifs par vague", c.testCreativesPerWave],
            ["editorCostPerDelivered", "Montage vidéo par livrée — tarif actuel (DH)", c.editorCostPerDelivered],
            ["simConfirmCost", "Référence : confirmation par confirmée (DH)", c.simConfirmCost],
            ["simPackagingCost", "Référence : emballage par expédiée (DH)", c.simPackagingCost],
            ["simDeliveryCost", "Référence : livraison par livrée (DH)", c.simDeliveryCost],
            ["winnerMinClosed", "Winner financier : colis clôturés mini (cohortes mûres)", c.winnerMinClosed],
            ["winnerScalableMinClosed", "Winner scalable : colis clôturés mini", c.winnerScalableMinClosed],
            ["winnerScalableMinCohorts", "Winner scalable : cohortes hebdo mini (≥ 5 clôturés)", c.winnerScalableMinCohorts],
          ] as const).map(([k, label, v]) => (
            <label key={k} className="space-y-1"><span className="block text-xs text-muted-foreground">{label}</span>
              <input name={k} defaultValue={v} className="w-full rounded border px-2 py-1" /></label>
          ))}
          <label className="col-span-full space-y-1"><span className="block text-xs text-muted-foreground">Charges fixes mensuelles (DH) — une ligne par charge : « libellé ; montant » (ex. Abonnement outils ; 1200)</span>
            <textarea name="fixedCharges" rows={5} defaultValue={(c.fixedCharges ?? []).map((x) => `${x.label} ; ${x.monthly}`).join("\n")} className="w-full rounded border px-2 py-1 font-mono text-xs" /></label>
          <div className="col-span-full"><button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">Enregistrer</button></div>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">CPL cible = break-even ÷ (1 + objectif %). VERT ≤ cible · ORANGE ≤ break-even · ROUGE &gt; break-even. Winner potentiel = CPL ≤ cible mais livraisons insuffisantes · financier = rentabilité réelle sur cohortes mûres · scalable = ROI réel ≥ objectif sur plusieurs cohortes et volume suffisant. « Données insuffisantes » tant que l&apos;échantillon est trop petit.</p>
      </details>
    </div>
  );
}
