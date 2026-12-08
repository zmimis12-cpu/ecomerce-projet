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
          {d.from} → {d.to} ({c.controllerDays} j, heure du Maroc) · objectif : bénéfice net = {c.adProfitTargetPct} % de la pub · taux historiques de chaque produit ·
          lecture seule : aucune campagne n&apos;est modifiée sans ta validation. Estimations prévisionnelles, jamais un bénéfice garanti.{" "}
          <Link href="/admin/finance/produits" className="underline">Finance produits</Link>
        </p>
      </div>

      {!d.reconciled && <div className="rounded-xl border bg-amber-50 p-3 text-sm">⚠ Plus de 5 % de la pub n&apos;est pas attribuée à un produit : les statuts peuvent être incomplets (<Link href="/admin/finance/pub" className="underline">réconciliation</Link>).</div>}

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
