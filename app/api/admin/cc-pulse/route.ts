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
  let qNew = db.from("orders").select("id").eq("status", "new").order("created_at", { ascending: false }).limit(200);
  let qDue = db.from("orders").select("id").eq("status", "no_answer").not("callback_scheduled_at", "is", null).lte("callback_scheduled_at", now).limit(200);
  if (agent) { qNew = qNew.eq("assigned_to", session.authId); qDue = qDue.eq("assigned_to", session.authId); }
  const [{ data: n }, { data: d }, { data: r }] = await Promise.all([
    qNew, qDue, db.from("app_settings").select("value").eq("key", "cc_callback_rules").maybeSingle(),
  ]);
  const rules = normalizeCallbackRules(r?.value);
  return NextResponse.json({
    ok: true,
    newIds: ((n ?? []) as { id: string }[]).map((x) => x.id),
    dueIds: ((d ?? []) as { id: string }[]).map((x) => x.id),
    alerts: { enabled: rules.alertsEnabled, interval: rules.alertIntervalSec, beeps: rules.alertBeeps },
  }, { headers: { "Cache-Control": "no-store" } });
}
