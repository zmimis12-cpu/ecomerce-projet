import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { getProductFinance, type FinanceMode } from "@/lib/finance/data";
import { saveFinanceConfig } from "@/lib/finance/actions";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { FinanceProductsTable } from "@/components/finance/finance-products-table";

export const metadata: Metadata = { title: "Finance produits" };
export const dynamic = "force-dynamic";

const MODES: { key: FinanceMode; label: string; help: string }[] = [
  { key: "acquisition", label: "Acquisition (cohortes)", help: "Commandes CRÉÉES sur la période, avec ce qu'elles sont devenues, face à la pub de la période." },
  { key: "operationnel", label: "Opérationnel", help: "Ce qui s'est passé sur la période : confirmations, expéditions, livraisons, retours à leur date." },
  { key: "tresorerie", label: "Trésorerie", help: "Argent réellement reçu (virements transporteur sur la période) face à la pub de la période." },
];

export default async function FinanceProduitsPage({ searchParams }: { searchParams: Promise<{ mode?: string; from?: string; to?: string; d?: string }> }) {
  await requireRole(["super_admin", "admin", "manager", "finance"]);
  const p = await searchParams;
  const mode = (MODES.find((m) => m.key === p.mode)?.key ?? "acquisition") as FinanceMode;
  const today = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const days = Number(p.d ?? 30) || 30;
  const from = p.from ?? new Date(Date.now() + 3600_000 - (days - 1) * 86400_000).toISOString().slice(0, 10);
  const to = p.to ?? today;
  const [data, { data: agents }, { data: usdt }] = await Promise.all([
    getProductFinance({ from, to, mode }),
    supabaseAdmin.from("call_center_agents").select("user_id, display_name, active"),
    supabaseAdmin.from("app_settings").select("value").eq("key", "fx_usdt_mad").maybeSingle(),
  ]);
  const q = (o: Record<string, string>) => "?" + new URLSearchParams({ mode, from, to, ...o }).toString();
  const s = data.spend;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Finance produits</h1>
        <p className="text-sm text-muted-foreground">Moteur de calcul unique (lib/finance/engine.ts) · heure du Maroc · {from} → {to}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {MODES.map((m) => (
          <Link key={m.key} href={"?" + new URLSearchParams({ mode: m.key, from, to }).toString()}
            className={`rounded-lg border px-3 py-1.5 text-sm ${m.key === mode ? "bg-primary text-primary-foreground" : "bg-card"}`}>{m.label}</Link>
        ))}
        <span className="mx-2 border-l" />
        {[7, 14, 30, 90, 180].map((d) => (
          <Link key={d} href={"?" + new URLSearchParams({ mode, d: String(d) }).toString()} className="rounded-lg border bg-card px-3 py-1.5 text-sm">{d} j</Link>
        ))}
        <form className="flex items-center gap-1 text-sm" action="">
          <input type="hidden" name="mode" value={mode} />
          <input type="date" name="from" defaultValue={from} className="rounded border px-2 py-1" />
          <input type="date" name="to" defaultValue={to} className="rounded border px-2 py-1" />
          <button className="rounded border bg-card px-2 py-1">OK</button>
        </form>
      </div>
      <p className="text-xs text-muted-foreground">{MODES.find((m) => m.key === mode)!.help}</p>

      <div className={`rounded-xl border p-3 text-sm ${s.reconciled ? "bg-green-50/50" : "bg-amber-50"}`}>
        <b>Pub de la période : {s.total.toLocaleString("fr-MA")} DH</b> = attribuée {s.attributed.toLocaleString("fr-MA")} + partagée {s.shared.toLocaleString("fr-MA")} + non attribuée {s.unattributed.toLocaleString("fr-MA")}
        {" · "}<Link href={`/admin/finance/pub${q({})}`} className="underline">réconciliation détaillée</Link>
        {!s.reconciled && <span className="ml-2 font-semibold text-amber-700">⚠ plus de 5 % non attribués → statuts « Dépenses non réconciliées »</span>}
      </div>

      {(() => {
        const obs = data.rows.reduce((t, r) => t + (r.observed.result ?? 0), 0) - s.unattributed - s.shared;
        const fc = data.rows.reduce((t, r) => t + r.forecast.result, 0) - s.unattributed - s.shared;
        const cls = (n: number) => (n >= 0 ? "text-green-700" : "text-red-600");
        return (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Résultat contributif à date (tous produits − pub non attribuée)</p>
              <p className={`text-2xl font-bold ${cls(obs)}`}>{Math.round(obs).toLocaleString("fr-MA")} DH</p></div>
            {mode === "acquisition" && <div className="rounded-xl border bg-card p-4"><p className="text-xs text-muted-foreground">Résultat final prévisionnel (commandes en cours × taux historiques)</p>
              <p className={`text-2xl font-bold ${cls(fc)}`}>{Math.round(fc).toLocaleString("fr-MA")} DH</p></div>}
          </div>
        );
      })()}
      <FinanceProductsTable rows={JSON.parse(JSON.stringify(data.rows))} mode={mode} />

      <details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer text-sm font-semibold">Réglages (confirmation par agent, objectif, taux USDT, seuils)</summary>
        <form action={saveFinanceConfig} className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Prix d&apos;1 USDT en DH (vide = taux du marché)</span>
            <input name="fx_usdt_mad" defaultValue={String((usdt as { value?: string } | null)?.value ?? "")} className="w-full rounded border px-2 py-1" /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Confirmation par défaut (DH / confirmée)</span>
            <input name="confirmCostDefault" defaultValue={data.config.confirmCostDefault} className="w-full rounded border px-2 py-1" /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Frais WhatsApp (DH / message Utility facturable)</span>
            <input name="waFeeMad" defaultValue={data.config.waFeeMad} className="w-full rounded border px-2 py-1" /></label>
          {((agents ?? []) as { user_id: string; display_name: string; active: boolean }[]).map((a) => (
            <label key={a.user_id} className="space-y-1"><span className="block text-xs text-muted-foreground">Confirmation {a.display_name}{a.active ? "" : " (inactive)"} (DH)</span>
              <input name={`agent_${a.user_id}`} defaultValue={data.config.confirmCostByAgent[a.user_id] ?? ""} placeholder={String(data.config.confirmCostDefault)} className="w-full rounded border px-2 py-1" /></label>
          ))}
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Objectif bénéfice / livrée par défaut (DH, vide = aucun)</span>
            <input name="targetProfitDefault" defaultValue={data.config.targetProfitDefault ?? ""} className="w-full rounded border px-2 py-1" /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Leads minimum pour juger</span>
            <input name="minLeads" defaultValue={data.config.minLeads} className="w-full rounded border px-2 py-1" /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Colis clôturés minimum</span>
            <input name="minClosed" defaultValue={data.config.minClosed} className="w-full rounded border px-2 py-1" /></label>
          <label className="space-y-1"><span className="block text-xs text-muted-foreground">Colis clôturés pour « scaling »</span>
            <input name="scaleMinClosed" defaultValue={data.config.scaleMinClosed} className="w-full rounded border px-2 py-1" /></label>
          <div className="col-span-full"><button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">Enregistrer</button></div>
        </form>
      </details>
    </div>
  );
}
