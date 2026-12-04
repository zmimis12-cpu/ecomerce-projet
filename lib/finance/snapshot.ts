/**
 * lib/finance/snapshot.ts — fige les coûts de chaque commande (orders.cost_snapshot).
 *
 * Lancé par le cron (toutes les 15 min) : chaque nouvelle commande reçoit la fiche
 * financière en vigueur au moment de sa création. Une modification ultérieure du prix
 * fournisseur ne réécrit donc plus les bénéfices passés. Les commandes anciennes ont
 * reçu la fiche du 04/12 (seule donnée disponible — marqué `source: "backfill"`).
 */
import { supabaseAdmin } from "@/lib/supabase/admin";

export interface CostSnapshot {
  at: string;
  source: "auto" | "backfill";
  supplier_terms: "delivered" | "shipped";
  items: { product_id: string; qty: number; unit_purchase: number | null; unit_packaging: number }[];
  fail_cost: number;
  lead_cost: number;
}

type Prod = { id: string; purchase_price_mad: number | null; packaging_cost_mad: number | null; supplier_terms: string | null; fail_cost_mad: number | null; lead_cost_mad: number | null };

export async function snapshotMissingCosts(limit = 400, source: CostSnapshot["source"] = "auto") {
  const { data: orders } = await supabaseAdmin.from("orders").select("id").is("cost_snapshot" as never, null).limit(limit);
  const ids = ((orders ?? []) as { id: string }[]).map((o) => o.id);
  if (!ids.length) return { done: 0 };
  const [{ data: items }, { data: prods }] = await Promise.all([
    supabaseAdmin.from("order_items").select("order_id, product_id, quantity").in("order_id", ids),
    supabaseAdmin.from("products").select("id, purchase_price_mad, packaging_cost_mad, supplier_terms, fail_cost_mad, lead_cost_mad"),
  ]);
  const P = new Map(((prods ?? []) as unknown as Prod[]).map((p) => [p.id, p]));
  const byOrder = new Map<string, { product_id: string; quantity: number }[]>();
  for (const it of (items ?? []) as { order_id: string; product_id: string | null; quantity: number | null }[]) {
    if (!it.product_id) continue;
    const l = byOrder.get(it.order_id) ?? [];
    l.push({ product_id: it.product_id, quantity: it.quantity ?? 1 });
    byOrder.set(it.order_id, l);
  }
  const at = new Date().toISOString();
  let done = 0;
  await Promise.all(ids.map(async (id) => {
    const its = byOrder.get(id) ?? [];
    const first = its[0] ? P.get(its[0].product_id) : undefined;
    const snap: CostSnapshot = {
      at, source,
      supplier_terms: first?.supplier_terms === "shipped" ? "shipped" : "delivered",
      items: its.map((i) => {
        const p = P.get(i.product_id);
        return { product_id: i.product_id, qty: i.quantity, unit_purchase: p?.purchase_price_mad ?? null, unit_packaging: Number(p?.packaging_cost_mad ?? 0) };
      }),
      fail_cost: Number(first?.fail_cost_mad ?? 0),
      lead_cost: Number(first?.lead_cost_mad ?? 0),
    };
    const { error } = await supabaseAdmin.from("orders").update({ cost_snapshot: snap } as never).eq("id", id);
    if (!error) done++;
  }));
  return { done };
}
