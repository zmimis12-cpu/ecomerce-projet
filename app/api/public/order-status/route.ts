/**
 * Page de la LP quand le client revient (même téléphone, même app) après avoir commandé :
 * GET  ?id=<uuid> → état de SA commande (aucune donnée perso renvoyée)
 * POST {id, action: "change" | "addqty", phone?, address?} → note pour la confirmatrice (rien n'est modifié tout seul)
 */
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { loadDupRules } from "@/lib/orders/dup-rules";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALIVE = ["new", "pending", "no_answer", "confirmed", "sent_to_delivery", "shipped", "in_transit", "picked_up", "out_for_delivery"];
const EARLY = ["new", "pending", "no_answer", "confirmed"];
const LABEL: Record<string, string> = {
  new: "كنتسناو نعيطو ليك للتأكيد", pending: "كنتسناو نعيطو ليك للتأكيد",
  no_answer: "عيطنا ليك وما جاوبتيش، غادي نعاودو نعيطو",
  confirmed: "الطلب مأكد، كيتوجد للإرسال",
};

type O = { id: string; order_number: string; status: string; created_at: string; total_amount_mad: number; notes: string | null;
  metadata: Record<string, unknown> | null; order_items: { product_id: string | null; product_name: string; quantity: number }[] };

async function load(id: string) {
  if (!UUID.test(id)) return null;
  const rules = await loadDupRules();
  if (!rules.enabled || !rules.pageCheck) return null;
  const { data } = await supabaseAdmin.from("orders")
    .select("id, order_number, status, created_at, total_amount_mad, notes, metadata, order_items(product_id, product_name, quantity)")
    .eq("id", id).maybeSingle();
  const o = data as unknown as O | null;
  if (!o || !ALIVE.includes(o.status)) return null;
  if (Date.now() - new Date(o.created_at).getTime() > rules.days * 86400_000) return null;
  return o;
}

export async function GET(req: NextRequest) {
  const o = await load(req.nextUrl.searchParams.get("id") ?? "");
  if (!o) return NextResponse.json({ active: false });
  const it = o.order_items?.[0];
  return NextResponse.json({
    active: true, n: o.order_number, productId: it?.product_id ?? null, product: it?.product_name ?? "",
    qty: it?.quantity ?? 1, total: Number(o.total_amount_mad), label: LABEL[o.status] ?? "الكولي فالطريق ليك 🚚",
    early: EARLY.includes(o.status),
  });
}

export async function POST(req: NextRequest) {
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const o = await load(String(b.id ?? ""));
  if (!o || !EARLY.includes(o.status)) return NextResponse.json({ ok: false });
  const meta = o.metadata ?? {};
  const count = Number(meta.client_requests ?? 0);
  if (count >= 5) return NextResponse.json({ ok: true }); // anti-abus : on n'empile pas les notes
  const clean = (v: unknown, n: number) => String(v ?? "").replace(/[<>]/g, "").trim().slice(0, n);
  let note = "";
  if (b.action === "addqty") note = "➕ Client (page) veut 1 pièce de plus — appliquer le prix de l'offre";
  else if (b.action === "change") {
    const ph = clean(b.phone, 20).replace(/[^\d+]/g, ""), ad = clean(b.address, 200);
    if (!ph && !ad) return NextResponse.json({ ok: false });
    note = `📝 Client (page) : ${ph ? `nouveau tél ${ph}` : ""}${ph && ad ? " · " : ""}${ad ? `adresse « ${ad} »` : ""}`;
  } else return NextResponse.json({ ok: false });
  await supabaseAdmin.from("orders").update({
    notes: [o.notes, note].filter(Boolean).join(" — "),
    metadata: { ...meta, client_requests: count + 1 },
    ...(o.status === "no_answer" ? { callback_scheduled_at: new Date().toISOString() } : {}),
  } as never).eq("id", o.id);
  return NextResponse.json({ ok: true });
}
