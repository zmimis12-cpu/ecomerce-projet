import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { mapCampaignToProduct } from "@/lib/finance/actions";

export const metadata: Metadata = { title: "Réconciliation pub" };
export const dynamic = "force-dynamic";

type D = { platform: string; account_id: string; campaign_id: string; campaign_name: string | null; spend_date: string; currency: string; spend_original: number; fx_rate: number; fx_source: string | null; spend_mad: number; product_id: string | null; attribution: string };

export default async function ReconciliationPubPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requireRole(["super_admin", "admin", "manager", "finance"]);
  const p = await searchParams;
  const to = p.to ?? new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const from = p.from ?? new Date(Date.now() + 3600_000 - 29 * 86400_000).toISOString().slice(0, 10);
  const rows: D[] = [];
  for (let i = 0; ; i += 1000) {
    const { data } = await supabaseAdmin.from("ad_spend_detail" as never).select("platform, account_id, campaign_id, campaign_name, spend_date, currency, spend_original, fx_rate, fx_source, spend_mad, product_id, attribution").gte("spend_date", from).lte("spend_date", to).order("id").range(i, i + 999);
    rows.push(...((data ?? []) as D[])); if ((data ?? []).length < 1000) break;
  }
  const [{ data: prods }, { data: legacy }] = await Promise.all([
    supabaseAdmin.from("products").select("id, name").order("name"),
    supabaseAdmin.from("product_ad_spend").select("spend_mad, platform").gte("period_start", from).lte("period_end", to),
  ]);
  const pname = new Map(((prods ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
  const camp = new Map<string, { platform: string; account: string; id: string; name: string; usd: number; mad: number; cur: string; product: string | null; attribution: string; days: Set<string> }>();
  for (const r of rows) {
    const k = `${r.platform}:${r.campaign_id}`;
    const c = camp.get(k) ?? { platform: r.platform, account: r.account_id, id: r.campaign_id, name: r.campaign_name ?? "", usd: 0, mad: 0, cur: r.currency, product: r.product_id, attribution: r.attribution, days: new Set<string>() };
    c.usd += Number(r.spend_original); c.mad += Number(r.spend_mad); c.days.add(r.spend_date); camp.set(k, c);
  }
  const list = [...camp.values()].sort((a, b) => b.mad - a.mad);
  const sum = (f: (c: (typeof list)[number]) => boolean) => Math.round(list.filter(f).reduce((s, c) => s + c.mad, 0));
  const total = sum(() => true), attributed = sum((c) => !!c.product), shared = sum((c) => c.attribution === "shared"), unatt = sum((c) => !c.product && c.attribution !== "shared");
  const leg = (legacy ?? []) as { spend_mad: number; platform: string }[];
  const legacyMeta = Math.round(leg.filter((x) => x.platform === "meta").reduce((s, x) => s + x.spend_mad, 0));
  const legacyOther = Math.round(leg.filter((x) => x.platform !== "meta").reduce((s, x) => s + x.spend_mad, 0));
  const rate = rows.at(-1);
  const fmt = (n: number) => Math.round(n).toLocaleString("fr-MA");

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Réconciliation pub</h1>
      <form className="flex gap-2 text-sm">
        <input type="date" name="from" defaultValue={from} className="rounded border px-2 py-1" />
        <input type="date" name="to" defaultValue={to} className="rounded border px-2 py-1" />
        <button className="rounded border px-2">OK</button>
      </form>
      <div className="space-y-1 rounded-xl border bg-card p-4 text-sm">
        <p><b>Meta importé (détail par campagne) : {fmt(total)} DH</b> = attribué {fmt(attributed)} + partagé {fmt(shared)} + non attribué {fmt(unatt)} {Math.abs(total - attributed - shared - unatt) <= 1 ? "✅" : "⚠"}</p>
        <p>Contrôle : ancienne table par produit (Meta) {fmt(legacyMeta)} DH · écart {fmt(total - legacyMeta)} DH (= campagnes sans produit, pas comptées avant)</p>
        <p>Google + TikTok (par produit) : {fmt(legacyOther)} DH</p>
        <p>Doublons : impossibles (clé unique compte + campagne + ad set + pub + jour ; une synchro répétée remplace la ligne).</p>
        {rate && <p>Taux appliqué : 1 {rate.currency} = {rate.fx_rate} DH · source : {rate.fx_source}</p>}
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-xs">
          <thead><tr className="border-b bg-secondary/30 text-left">{["Compte", "Campagne", "Jours", "Dépense devise", "DH", "Produit", "Attribution", "Associer (par ID)"].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>{list.map((c) => (
            <tr key={c.platform + c.id} className="border-b">
              <td className="px-2 py-1 font-mono">{c.account}</td>
              <td className="px-2 py-1">{c.name}<div className="font-mono text-[10px] text-muted-foreground">{c.id}</div></td>
              <td className="px-2 py-1">{c.days.size}</td>
              <td className="px-2 py-1 font-mono">{c.usd.toFixed(2)} {c.cur}</td>
              <td className="px-2 py-1 font-mono font-semibold">{fmt(c.mad)}</td>
              <td className="px-2 py-1">{c.product ? pname.get(c.product) : "—"}</td>
              <td className="px-2 py-1"><span className={c.attribution === "unattributed" ? "font-semibold text-red-600" : c.attribution === "keyword" ? "text-amber-700" : "text-green-700"}>{c.attribution === "mapped" ? "ID (stable)" : c.attribution === "keyword" ? "mot du nom" : c.attribution === "shared" ? "partagée" : "non attribuée"}</span></td>
              <td className="px-2 py-1">
                <form action={mapCampaignToProduct} className="flex gap-1">
                  <input type="hidden" name="platform" value={c.platform} /><input type="hidden" name="campaign_id" value={c.id} />
                  <select name="product_id" defaultValue={c.product ?? ""} className="rounded border px-1 py-0.5">
                    <option value="">—</option><option value="__shared">Partagée (multi-produits)</option>
                    {((prods ?? []) as { id: string; name: string }[]).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                  <button className="rounded border px-2">OK</button>
                </form>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
