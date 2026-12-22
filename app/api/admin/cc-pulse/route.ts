import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizeCallbackRules } from "@/lib/call-center/callback-rules";

export const dynamic = "force-dynamic";

/** Pouls call center (léger) : ids des commandes « Nouvelle » + rappels arrivés à l'heure, pour l'alerte sonore. */
export async function GET() {
  const session = await getSession().catch(() => null);
  if (!session || !["call_center_agent", "super_admin", "admin", "manager"].includes(String(session.role))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  const agent = session.role === "call_center_agent";
  const now = new Date().toISOString();
  const cols = "id, order_number, customer_name, customer_phone, customer_city, total_amount, call_attempts, order_items(product_name, quantity)";
  let qNew = db.from("orders").select(cols).eq("status", "new").order("created_at", { ascending: false }).limit(200);
  let qDue = db.from("orders").select(cols).eq("status", "no_answer").not("callback_scheduled_at", "is", null).lte("callback_scheduled_at", now).limit(200);
  // Demandes de modification envoyées par le client via le bouton WhatsApp « تعديل الطلب » (ouvertes tant que non traitées)
  let qEdit = db.from("orders").select(cols).filter("metadata->wa_edit_request->>status", "eq", "open")
    .in("status", ["new", "no_answer", "confirmed"]).limit(100);
  // Colis bloqués (Injoignable / Reportée / Rappel en cours…) détectés par le cron livraison, ouverts tant que non traités
  let qIssue = db.from("orders").select(cols + ", metadata").filter("metadata->delivery_issue->>open", "eq", "true")
    .in("status", ["sent_to_delivery", "in_transit"]).limit(100);
  if (agent) {
    qIssue = qIssue.or(`assigned_to.eq.${session.authId},assigned_to.is.null`);
    qNew = qNew.eq("assigned_to", session.authId); qDue = qDue.eq("assigned_to", session.authId);
    qEdit = qEdit.or(`assigned_to.eq.${session.authId},assigned_to.is.null`);
  }
  const [{ data: n }, { data: d0 }, { data: r }, { data: ed }, { data: is0 }] = await Promise.all([
    qNew, qDue, db.from("app_settings").select("value").eq("key", "cc_callback_rules").maybeSingle(), qEdit, qIssue,
  ]);
  const issueMap = new Map<string, string>(((is0 ?? []) as { id: string; metadata: { delivery_issue?: { status?: string } } | null }[]).map((x) => [x.id, String(x.metadata?.delivery_issue?.status ?? "")]));
  const editIds = new Set(((ed ?? []) as { id: string }[]).map((x) => x.id));
  const d = [...((d0 ?? []) as { id: string }[]).filter((x) => !editIds.has(x.id)), ...((ed ?? []) as { id: string }[]), ...((is0 ?? []) as { id: string }[])];
  const rules = normalizeCallbackRules(r?.value);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const item = (x: any) => ({
    id: x.id, n: x.order_number, name: x.customer_name ?? "", phone: x.customer_phone ?? "", city: x.customer_city ?? "",
    total: Number(x.total_amount ?? 0), tries: Number(x.call_attempts ?? 0),
    edit: editIds.has(x.id),
    issue: issueMap.get(x.id) || undefined,
    product: ((x.order_items ?? []) as { product_name: string; quantity: number }[]).map((i) => (i.quantity > 1 ? `${i.quantity}× ` : "") + i.product_name).join(", "),
  });
  return NextResponse.json({
    ok: true,
    newIds: ((n ?? []) as { id: string }[]).map((x) => x.id),
    dueIds: d.map((x) => x.id),
    newItems: (n ?? []).slice(0, 20).map(item),
    dueItems: d.slice(0, 20).map(item),
    alerts: { enabled: rules.alertsEnabled, interval: rules.alertIntervalSec, beeps: rules.alertBeeps },
  }, { headers: { "Cache-Control": "no-store" } });
}
