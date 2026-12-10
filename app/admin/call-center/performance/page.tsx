import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Performance confirmation" };
export const dynamic = "force-dynamic";

type O = { id: string; assigned_to: string | null; created_at: string; status: string; confirmed_at: string | null; is_duplicate: boolean | null };
type L = { order_id: string; agent_id: string; created_at: string };
const DELIVERED = new Set(["delivered", "paid", "exchanged"]);
const FAILED = new Set(["returned", "refused_delivery"]);
const med = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)} %` : "N/A");

export default async function PerformancePage() {
  await requireRole(["super_admin", "admin", "manager"]);
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [{ data: agents }, { data: ords }] = await Promise.all([
    supabaseAdmin.from("users").select("id, full_name").eq("role", "call_center_agent"),
    supabaseAdmin.from("orders").select("id, assigned_to, created_at, status, confirmed_at, is_duplicate").gte("created_at", since).limit(5000),
  ]);
  const orders = ((ords ?? []) as unknown as O[]).filter((o) => !o.is_duplicate);
  const ids = orders.map((o) => o.id);
  const logs: L[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabaseAdmin.from("call_logs").select("order_id, agent_id, created_at").in("order_id", ids.slice(i, i + 200));
    logs.push(...((data ?? []) as unknown as L[]));
  }
  const firstCall = new Map<string, number>();
  for (const l of logs) { const t = Date.parse(l.created_at); const c = firstCall.get(l.order_id); if (c == null || t < c) firstCall.set(l.order_id, t); }

  const name = new Map(((agents ?? []) as { id: string; full_name: string }[]).map((a) => [a.id, a.full_name]));
  const groups = new Map<string, O[]>();
  for (const o of orders) { const k = o.assigned_to ?? "—"; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(o); }

  const rows = [...groups.entries()].map(([id, os]) => {
    const delays = os.map((o) => { const t = firstCall.get(o.id); return t == null ? null : (t - Date.parse(o.created_at)) / 60000; })
      .filter((x): x is number => x != null && x >= 0);
    const confirmed = os.filter((o) => o.confirmed_at).length;
    const delivered = os.filter((o) => DELIVERED.has(o.status)).length;
    const failed = os.filter((o) => FAILED.has(o.status)).length;
    const noCall = os.filter((o) => !firstCall.has(o.id)).length;
    const fast = delays.filter((d) => d <= 15).length;
    return { id, label: id === "—" ? "Non assignées" : (name.get(id) ?? id.slice(0, 6)), n: os.length, confirmed, delivered, failed, noCall,
      med: med(delays), fast, called: delays.length };
  }).sort((a, b) => b.n - a.n);

  return (
    <div className="space-y-4 p-4">
      <div>
        <h1 className="text-xl font-bold">Performance confirmation (30 jours)</h1>
        <p className="text-sm text-muted-foreground">
          Par agent : délai du 1er appel, taux de confirmation, taux de livraison (livrées ÷ colis terminés). Doublons exclus.
          Repère interne : appel &lt; 15 min ≈ 68 % de confirmation, après 3 h ≈ 47 %.
        </p>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left"><tr>
            <th className="p-2">Agent</th><th className="p-2 text-right">Commandes</th><th className="p-2 text-right">Jamais appelées</th>
            <th className="p-2 text-right">Délai 1er appel (médiane)</th><th className="p-2 text-right">Appelées ≤ 15 min</th>
            <th className="p-2 text-right">Confirmation</th><th className="p-2 text-right">Livrées</th><th className="p-2 text-right">Taux de livraison</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="p-2 font-medium">{r.label}</td>
                <td className="p-2 text-right font-mono">{r.n}</td>
                <td className="p-2 text-right font-mono">{r.noCall}</td>
                <td className="p-2 text-right font-mono">{r.med == null ? "N/A" : r.med < 90 ? `${Math.round(r.med)} min` : `${(r.med / 60).toFixed(1)} h`}</td>
                <td className="p-2 text-right font-mono">{pct(r.fast, r.called)}</td>
                <td className="p-2 text-right font-mono">{pct(r.confirmed, r.n)}</td>
                <td className="p-2 text-right font-mono">{r.delivered}</td>
                <td className="p-2 text-right font-mono">{pct(r.delivered, r.delivered + r.failed)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="p-3 text-muted-foreground">Aucune commande sur 30 jours.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
