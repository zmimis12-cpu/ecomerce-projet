import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getDashboardSummary } from "@/lib/dashboard/queries";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Objectif récupération" };
export const dynamic = "force-dynamic";

const m = (n: number) => Math.round(n).toLocaleString("fr-MA");
const day = (d: Date) => d.toISOString().slice(0, 10);

async function setting(key: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", key).maybeSingle();
  const v = (data as { value?: unknown } | null)?.value;
  return v == null ? null : String(typeof v === "string" ? v : JSON.stringify(v)).replace(/^"|"$/g, "");
}

export default async function RecuperationPage() {
  await requireRole(["super_admin", "admin", "manager", "finance"]);
  const today = new Date();
  const from7 = new Date(today.getTime() - 6 * 86_400_000);
  const [all, w7, fxRaw, tgtRaw] = await Promise.all([
    getDashboardSummary(),
    getDashboardSummary({ from: day(from7), to: day(today) }),
    setting("fx_usdt_mad"),
    setting("recovery_target_usd_per_day"),
  ]);
  const fx = Number(fxRaw) > 0 ? Number(fxRaw) : 9.82;
  const targetUsd = Number(tgtRaw) > 0 ? Number(tgtRaw) : 150;
  const targetDh = targetUsd * fx;

  const cum = all.true_final_profit;                 // toutes livrées − pub réelle − confirmation − éditeurs
  const loss = Math.max(0, -cum);
  const net7 = w7.true_final_profit;                 // provisoire : colis en route pas encore comptés
  const net7PerDay = net7 / 7;
  const pub7PerDay = w7.total_ads_spend / 7;
  const transit7 = w7.transit_margin;
  const daysTarget = loss > 0 ? Math.ceil(loss / targetDh) : 0;
  const daysReal = loss > 0 && net7PerDay > 0 ? Math.ceil(loss / net7PerDay) : null;
  const pct = Math.max(0, Math.min(100, (net7PerDay / targetDh) * 100));
  const card = "rounded-xl border bg-card p-4";

  return (
    <div className="space-y-5 p-4">
      <div>
        <h1 className="text-xl font-bold">Objectif récupération</h1>
        <p className="text-sm text-muted-foreground">
          Combien il reste à récupérer, et à quel rythme. Objectif net = {targetUsd} $/j ≈ {m(targetDh)} DH/j
          (modifiable : app_settings <code>recovery_target_usd_per_day</code>). Le résultat compte TOUTES les livrées, payées ou non.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className={card}><p className="text-xs text-muted-foreground">Résultat cumulé (depuis le début)</p>
          <p className={`text-2xl font-bold ${cum >= 0 ? "text-green-700" : "text-red-600"}`}>{m(cum)} DH</p></div>
        <div className={card}><p className="text-xs text-muted-foreground">Reste à récupérer</p>
          <p className="text-2xl font-bold">{m(loss)} DH</p><p className="text-xs text-muted-foreground">≈ {m(loss / fx)} $</p></div>
        <div className={card}><p className="text-xs text-muted-foreground">Net moyen / jour (7 derniers jours, provisoire)</p>
          <p className={`text-2xl font-bold ${net7PerDay >= 0 ? "text-green-700" : "text-red-600"}`}>{m(net7PerDay)} DH</p>
          <p className="text-xs text-muted-foreground">Pub moyenne : {m(pub7PerDay)} DH/j ({(pub7PerDay / fx).toFixed(0)} $)</p></div>
        <div className={card}><p className="text-xs text-muted-foreground">Objectif net / jour</p>
          <p className="text-2xl font-bold">{m(targetDh)} DH</p><p className="text-xs text-muted-foreground">{targetUsd} $/j</p></div>
      </div>
      <div className={card}>
        <p className="mb-2 text-sm font-semibold">Rythme réel vs objectif</p>
        <div className="h-3 w-full overflow-hidden rounded bg-muted"><div className="h-3 bg-green-600" style={{ width: `${pct}%` }} /></div>
        <p className="mt-2 text-sm">{pct.toFixed(0)} % de l&apos;objectif journalier.</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {loss === 0 && <li>Plus rien à récupérer : résultat cumulé positif.</li>}
          {loss > 0 && <li>Au rythme de l&apos;objectif ({targetUsd} $/j net) : <b>≈ {daysTarget} jours</b> pour tout récupérer.</li>}
          {loss > 0 && (daysReal != null
            ? <li>Au rythme réel des 7 derniers jours : <b>≈ {daysReal} jours</b>.</li>
            : <li>Au rythme réel des 7 derniers jours (net ≤ 0) : <b>pas de récupération pour l&apos;instant</b>.</li>)}
          <li>Colis encore en route (non comptés, marge possible) : {m(transit7)} DH sur les 7 derniers jours.</li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          Le net des 7 derniers jours est provisoire : la pub de ces jours est déjà comptée, mais une partie des colis n&apos;est pas encore livrée.
          Jugement fiable = cohortes mûres (Profit Controller).
        </p>
      </div>
    </div>
  );
}
