/**
 * Statistiques des confirmations WhatsApp automatiques (dashboard) :
 * commandes confirmées par le bouton « تأكيد الطلب » (metadata.wa_confirmation) vs confirmées par appel,
 * + entonnoir des messages (envoyés → confirmés / modifications demandées).
 * Lecture seule. Taux = N/A si la base est 0 ; la base est toujours affichée.
 */
import { supabaseAdmin } from "@/lib/supabase/admin";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;
const DELIVERED = new Set(["delivered", "paid", "exchanged"]);
const TERMINAL = new Set([...DELIVERED, "returned", "refused_delivery"]);
const CONF_COST = 10; // confirmation facturée à la livraison (réglage actuel), 0 pour la confirmation WhatsApp automatique

export interface WaGroup {
  confirmed: number;      // commandes confirmées dans le groupe
  terminated: number;     // colis terminés (livrés + retours/refus)
  delivered: number;
  deliveryRate: number | null;   // livrées ÷ colis terminés
  deliveredPerConfirmed: number | null;
  medianDelayMin: number | null; // création → confirmation
  marginPerConfirmed: number | null; // marge avant pub / commande confirmée (livrée ou pas), confirmation incluse
}
export interface WaStats {
  from: string; to: string;
  sent: number;          // messages modèle envoyés (confirmation_template, status sent)
  failed: number;
  waConfirmed: number;
  editRequests: number;
  responseRate: number | null; // (confirmés WA + demandes de modification) ÷ envoyés
  wa: WaGroup; agent: WaGroup;
  provisional: boolean;  // < 30 commandes dans un groupe
}

async function all<T>(build: (a: number, b: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let o = 0; ; o += 1000) { const { data } = await build(o, o + 999); const b = data ?? []; out.push(...b); if (b.length < 1000) return out; }
}
const pct = (a: number, b: number) => (b > 0 ? (100 * a) / b : null);
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export async function getWhatsAppStats(from: string, to: string): Promise<WaStats> {
  const f = `${from}T00:00:00+01:00`, t = `${to}T23:59:59+01:00`;
  type O = { id: string; created_at: string; confirmed_at: string | null; status: string; total_amount_mad: number | null; actual_delivery_cost: number | null; expected_delivery_cost: number | null; editor_earning_mad: number | null; metadata: { wa_confirmation?: unknown; wa_edit_request?: unknown } | null };
  const [orders, logs] = await Promise.all([
    all<O>((a, b) => db.from("orders").select("id, created_at, confirmed_at, status, total_amount_mad, actual_delivery_cost, expected_delivery_cost, editor_earning_mad, metadata")
      .eq("is_duplicate", false).gte("created_at", f).lte("created_at", t).not("confirmed_at", "is", null).order("created_at").range(a, b)),
    all<{ status: string }>((a, b) => db.from("whatsapp_message_log").select("status").eq("message_type", "confirmation_template").gte("created_at", f).lte("created_at", t).range(a, b)),
  ]);
  const editRows = await all<{ id: string }>((a, b) => db.from("orders").select("id").filter("metadata->wa_edit_request->>reason", "eq", "customer_edit").gte("created_at", f).lte("created_at", t).range(a, b));
  const ids = orders.map((o) => o.id);
  const items: { order_id: string; product_id: string; quantity: number }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("order_items").select("order_id, product_id, quantity").in("order_id", ids.slice(i, i + 200));
    items.push(...(data ?? []));
  }
  const { data: prods } = await db.from("products").select("id, purchase_price_mad, packaging_cost_mad");
  const P = new Map<string, { purchase_price_mad: number | null; packaging_cost_mad: number | null }>((prods ?? []).map((p: { id: string }) => [p.id, p as never]));
  const byOrder = new Map<string, typeof items>();
  for (const it of items) (byOrder.get(it.order_id) ?? byOrder.set(it.order_id, []).get(it.order_id)!).push(it);

  const grp = (list: O[], waGroup: boolean): WaGroup => {
    let terminated = 0, delivered = 0, margin = 0; const delays: number[] = [];
    for (const o of list) {
      const del = DELIVERED.has(o.status);
      if (TERMINAL.has(o.status)) terminated++;
      if (del) delivered++;
      if (o.confirmed_at) delays.push((new Date(o.confirmed_at).getTime() - new Date(o.created_at).getTime()) / 60000);
      // marge avant pub : seulement si livrée (sinon 0 produit/0 recette) ; la confirmation (10 DH) n'est facturée qu'à la livraison, 0 pour WhatsApp auto
      if (del) {
        const goods = (byOrder.get(o.id) ?? []).reduce((s, i) => s + ((P.get(i.product_id)?.purchase_price_mad ?? 0) + (P.get(i.product_id)?.packaging_cost_mad ?? 0)) * (i.quantity ?? 1), 0);
        margin += Number(o.total_amount_mad ?? 0) - goods - Number(o.actual_delivery_cost ?? o.expected_delivery_cost ?? 35) - (waGroup ? 0 : CONF_COST) - Number(o.editor_earning_mad ?? 0);
      }
    }
    return {
      confirmed: list.length, terminated, delivered,
      deliveryRate: pct(delivered, terminated), deliveredPerConfirmed: pct(delivered, list.length),
      medianDelayMin: median(delays), marginPerConfirmed: list.length ? margin / list.length : null,
    };
  };
  const waList = orders.filter((o) => o.metadata?.wa_confirmation);
  const agentList = orders.filter((o) => !o.metadata?.wa_confirmation);
  const sent = logs.filter((l) => l.status === "sent").length;
  const waConfirmed = waList.length, editRequests = editRows.length;
  return {
    from, to, sent, failed: logs.length - sent, waConfirmed, editRequests,
    responseRate: pct(waConfirmed + editRequests, sent),
    wa: grp(waList, true), agent: grp(agentList, false),
    provisional: waList.length < 30 || agentList.length < 30,
  };
}
