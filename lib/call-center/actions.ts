"use server";
/**
 * lib/call-center/actions.ts
 */
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { syncOrderToGoogleSheets } from "@/lib/automation/sync-engine";
import type { CallResult } from "@/types/call-center";
import type { OrderStatus } from "@/types/orders";

const MANAGER_ROLES  = ["super_admin", "admin", "manager"] as const;
const CC_ROLES       = ["super_admin", "admin", "manager", "call_center_agent"] as const;
// ✅ 05/12 (Zack) : une confirmatrice ne peut plus toucher une commande déjà
// expédiée / livrée / payée / retournée — seul un admin peut la modifier.
const AGENT_LOCKED_STATUSES = new Set(["sent_to_delivery", "in_transit", "delivered", "paid", "exchanged", "returned", "refused_delivery"]);

const RESULT_TO_STATUS: Record<CallResult, OrderStatus> = {
  confirmed:          "confirmed",
  refused:            "refused",
  no_answer:          "no_answer",
  unreachable:        "no_answer",
  wrong_number:       "no_answer",
  callback_requested: "no_answer",
  fake_order:         "cancelled",
  duplicate:          "cancelled",
};

export async function logCall(data: {
  orderId: string;
  phoneDialed: string;
  result: CallResult;
  durationSeconds: number;
  notes: string;
  startedAt: string;
  endedAt: string;
}) {
  const session = await requireRole([...CC_ROLES]);

  // Use supabaseAdmin for reliable reads/writes — bypass RLS
  const { data: currentOrder } = await supabaseAdmin
    .from("orders")
    .select("id, status, call_status, call_attempts, assigned_to")
    .eq("id", data.orderId)
    .single();

  const cur = currentOrder as {
    status: string; call_status: string | null;
    call_attempts: number; assigned_to: string | null;
  } | null;

  // Validate ownership for CC agents
  if (session.role === "call_center_agent") {
    if (!cur || cur.assigned_to !== session.authId) {
      return { success: false, error: "Commande non assignée à vous." };
    }
    if (AGENT_LOCKED_STATUSES.has(cur.status)) {
      return { success: false, error: "Commande déjà expédiée / livrée : seul un admin peut la modifier." };
    }
  }

  // ── IDEMPOTENCY: block duplicate confirmed ────────────────────────────────
  if (data.result === "confirmed" && cur?.status === "confirmed") {
    return { success: false, error: "Commande déjà confirmée." };
  }

  // ── Insert call log ───────────────────────────────────────────────────────
  const { error: logErr } = await supabaseAdmin.from("call_logs").insert({
    order_id:         data.orderId,
    agent_id:         session.authId,
    phone_dialed:     data.phoneDialed,
    call_direction:   "outbound",
    duration_seconds: data.durationSeconds,
    // l'enum call_disposition n'a pas "fake_order" → stocké comme "invalid" (le vrai résultat reste dans orders.call_status)
    disposition:      data.result === "fake_order" ? "invalid" : data.result,
    notes:            data.result === "fake_order" ? `[Fausse commande] ${data.notes || ""}`.trim() : (data.notes || null),
    call_started_at:  data.startedAt,
    call_ended_at:    data.endedAt,
  } as never);

  if (logErr) return { success: false, error: logErr.message };

  // ── Update order status ───────────────────────────────────────────────────
  const newStatus = RESULT_TO_STATUS[data.result];
  const updatePayload: Record<string, unknown> = {
    call_status:   data.result,
    last_call_at:  data.endedAt,
    call_attempts: (cur?.call_attempts ?? 0) + 1,
    status:        newStatus,
  };

  if (data.notes?.trim()) updatePayload.notes = data.notes.trim();

  // ── Rappel automatique des « pas de réponse » (règles réglables dans Agents) ──
  if (data.result === "no_answer" || data.result === "unreachable") {
    const { normalizeCallbackRules, nextCallbackAt } = await import("@/lib/call-center/callback-rules");
    const { data: rr } = await supabaseAdmin.from("app_settings").select("value").eq("key", "cc_callback_rules").maybeSingle();
    const rules = normalizeCallbackRules((rr as { value?: unknown } | null)?.value);
    const attempts = (cur?.call_attempts ?? 0) + 1;
    const next = nextCallbackAt(attempts, rules);
    updatePayload.callback_scheduled_at = next ? next.toISOString() : null;
    updatePayload.callback_reason = next ? `Auto · rappel ${attempts + 1}/${rules.maxAttempts}` : `${attempts} tentatives sans réponse`;
  } else if (data.result === "callback_requested") {
    // « Le client demande à être rappelé » sans heure choisie : sans rappel programmé la commande
    // restait « pas de réponse » pour toujours (jamais remise en Nouvelle). Rappel par défaut = 1er délai des règles.
    const { normalizeCallbackRules, nextCallbackAt } = await import("@/lib/call-center/callback-rules");
    const { data: rr } = await supabaseAdmin.from("app_settings").select("value").eq("key", "cc_callback_rules").maybeSingle();
    const rules = normalizeCallbackRules((rr as { value?: unknown } | null)?.value);
    const next = nextCallbackAt(1, { ...rules, maxAttempts: Math.max(rules.maxAttempts, 2) });
    updatePayload.callback_scheduled_at = next ? next.toISOString() : null;
    updatePayload.callback_reason = "Rappel demandé par le client";
  } else {
    updatePayload.callback_scheduled_at = null; // traitée : plus de rappel
  }

  if (data.result === "confirmed") {
    updatePayload.confirmed_by = session.authId;
    updatePayload.confirmed_at = data.endedAt;
  }

  await supabaseAdmin.from("orders").update(updatePayload as never).eq("id", data.orderId);
  // Une demande de modification WhatsApp est close dès que la confirmatrice a traité la commande (appel enregistré)
  import("@/lib/whatsapp/inbound").then((m) => m.closeEditRequest(data.orderId, session.authId)).catch(() => {});
  import("@/lib/whatsapp/delivery-notify").then((m) => m.closeDeliveryIssue(data.orderId, session.authId)).catch(() => {});

  // ── Status history ────────────────────────────────────────────────────────
  await supabaseAdmin.from("order_status_history").insert({
    order_id:    data.orderId,
    from_status: cur?.status ?? null,
    to_status:   newStatus,
    changed_by:  session.authId,
    notes:       `Appel: ${data.result} — durée: ${data.durationSeconds}s`,
  } as never);

  revalidatePath("/admin/call-center");
  revalidatePath("/admin/call-center/queue");
  revalidatePath("/admin/call-center/orders");
  revalidatePath(`/admin/orders/${data.orderId}`);

  if (data.result === "confirmed") {
    syncOrderToGoogleSheets(data.orderId, "confirmed").catch(console.error);
    // Meta apprend sur les commandes CONFIRMÉES (événement OrderConfirmed via Conversions API)
    import("@/lib/meta/confirmed-event").then((m) => m.sendMetaConfirmedIfNeeded(data.orderId)).catch(console.error);
  }

  return { success: true };
}

export async function assignOrderToAgent(orderId: string, agentId: string | null) {
  await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();

  if (agentId) {
    const { data: agent } = await supabase.from("users").select("role, is_active").eq("id", agentId).maybeSingle();
    const a = agent as { role: string; is_active: boolean } | null;
    if (!a || a.role !== "call_center_agent" || !a.is_active) {
      return { success: false, error: "Agent invalide ou inactif." };
    }
  }

  const { error } = await supabase.from("orders").update({ assigned_to: agentId, assigned_at: agentId ? new Date().toISOString() : null } as never).eq("id", orderId);
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/call-center/queue");
  revalidatePath("/admin/call-center/orders");
  revalidatePath("/admin/orders");
  return { success: true };
}

export async function bulkAssignOrders(orderIds: string[], agentId: string) {
  await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();
  const { error } = await supabase.from("orders").update({ assigned_to: agentId } as never).in("id", orderIds);
  if (error) return { success: false, error: error.message };
  revalidatePath("/admin/call-center/orders");
  return { success: true, count: orderIds.length };
}

export async function updateCallNotes(orderId: string, notes: string) {
  const session = await requireRole([...CC_ROLES]);
  const supabase = await createClient();

  if (session.role === "call_center_agent") {
    const { data: order } = await supabase.from("orders").select("assigned_to").eq("id", orderId).single();
    const o = order as { assigned_to: string | null } | null;
    if (!o || o.assigned_to !== session.authId) {
      return { success: false, error: "Non autorisé." };
    }
  }

  await supabase.from("orders").update({ notes: notes || null } as never).eq("id", orderId);
  revalidatePath(`/admin/call-center/orders/${orderId}`);
  return { success: true };
}

export async function scheduleCallback(data: { orderId: string; callbackAt: string; reason?: string }) {
  const session = await requireRole([...CC_ROLES]);
  const supabase = await createClient();
  if (session.role === "call_center_agent") {
    const { data: o } = await supabaseAdmin.from("orders").select("status").eq("id", data.orderId).single();
    if (AGENT_LOCKED_STATUSES.has((o as { status: string } | null)?.status ?? "")) {
      return { success: false, error: "Commande déjà expédiée / livrée : seul un admin peut la modifier." };
    }
  }
  await supabase.from("orders").update({ callback_scheduled_at: data.callbackAt, callback_reason: data.reason ?? null, status: "no_answer" } as never).eq("id", data.orderId);
  revalidatePath("/admin/call-center/orders");
  return { success: true };
}

export async function setAgentAvailability(status: "available" | "in_call" | "away" | "offline") {
  const session = await requireRole([...CC_ROLES]);
  const now = new Date().toISOString();
  await supabaseAdmin.from("users").update({
    availability_status: status,
    last_seen_at: now,
  } as never).eq("id", session.authId);

  console.log("AGENT PRESENCE UPDATE", { agentId: session.authId, status, lastSeenAt: now });

  revalidatePath("/admin/call-center");
  return { success: true };
}

// Heartbeat — called every 30s from client
export async function updateAgentHeartbeat() {
  const session = await requireRole([...CC_ROLES]);
  if (session.role !== "call_center_agent") return { success: true };

  const now = new Date().toISOString();
  await supabaseAdmin.from("users").update({
    availability_status: "available",
    last_seen_at: now,
  } as never)
    .eq("id", session.authId)
    .neq("availability_status", "in_call"); // don't override in_call

  console.log("AGENT PRESENCE UPDATE", { agentId: session.authId, status: "heartbeat", lastSeenAt: now });
  return { success: true };
}

export async function updateAgentPresence(status: "available" | "in_call" | "away" | "offline") {
  const session = await requireRole([...CC_ROLES]);

  await supabaseAdmin
    .from("users")
    .update({ availability_status: status } as never)
    .eq("id", session.authId);

  return { success: true };
}

export async function autoAssignOrders(): Promise<{ success: boolean; assigned: number; skipped: number }> {
  await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();

  const { data: agents } = await supabase.from("users").select("id").eq("role", "call_center_agent").eq("is_active", true);
  const agentList = (agents ?? []) as { id: string }[];
  if (!agentList.length) return { success: true, assigned: 0, skipped: 0 };

  const { readAgentProducts, agentAllows } = await import("@/lib/call-center/agent-products");
  const allowed = await readAgentProducts();
  const { data: unassigned } = await supabase.from("orders").select("id, order_items(product_id)").is("assigned_to", null).in("status", ["new", "confirmed", "no_answer"]).order("created_at", { ascending: true }).limit(100);
  const orders = (unassigned ?? []) as { id: string; order_items: { product_id: string | null }[] | null }[];
  if (!orders.length) return { success: true, assigned: 0, skipped: 0 };

  const { data: counts } = await supabase.from("orders").select("assigned_to").in("assigned_to", agentList.map((a) => a.id)).in("status", ["new", "confirmed", "no_answer"]);

  const countMap = new Map<string, number>();
  for (const a of agentList) countMap.set(a.id, 0);
  for (const row of (counts ?? []) as { assigned_to: string }[]) {
    countMap.set(row.assigned_to, (countMap.get(row.assigned_to) ?? 0) + 1);
  }

  let assigned = 0;
  for (const order of orders) {
    const pids = (order.order_items ?? []).map((i) => i.product_id);
    const agent = [...countMap.entries()].filter(([id]) => agentAllows(allowed, id, pids)).sort((a, b) => a[1] - b[1])[0];
    if (!agent) continue; // aucun agent ne traite ce produit

    await supabase.from("orders").update({ assigned_to: agent[0], assigned_at: new Date().toISOString(), call_status: "pending_call" } as never).eq("id", order.id);
    countMap.set(agent[0], (countMap.get(agent[0]) ?? 0) + 1);
    assigned++;
  }

  revalidatePath("/admin/call-center");
  return { success: true, assigned, skipped: orders.length - assigned };
}
/** Agent / admin : corriger nom, ville, adresse du client — avant l'envoi au livreur seulement. */
export async function updateCcCustomer(orderId: string, data: { name: string; city: string; address: string }): Promise<{ ok: boolean; error?: string }> {
  const session = await requireRole([...CC_ROLES]);
  const { data: o } = await supabaseAdmin.from("orders").select("assigned_to, status, delivery_tracking_number").eq("id", orderId).maybeSingle();
  const ord = o as { assigned_to: string | null; status: string; delivery_tracking_number: string | null } | null;
  if (!ord) return { ok: false, error: "Commande introuvable" };
  if (session.role === "call_center_agent" && ord.assigned_to !== session.authId) return { ok: false, error: "Non autorisé" };
  if (ord.delivery_tracking_number || !["new", "pending", "confirmed", "no_answer"].includes(ord.status))
    return { ok: false, error: "Déjà envoyée au livreur : modification impossible ici" };
  const name = String(data.name ?? "").trim().slice(0, 120);
  const city = String(data.city ?? "").trim().slice(0, 80);
  const address = String(data.address ?? "").trim().slice(0, 300);
  if (!name || !city) return { ok: false, error: "Nom et ville obligatoires" };
  const { error } = await supabaseAdmin.from("orders")
    .update({ customer_name: name, customer_city: city, customer_address: address, updated_at: new Date().toISOString() } as never).eq("id", orderId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/admin/call-center/orders/${orderId}`);
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true };
}

/** Confirmatrice : changer la quantité d'un produit → prix recalculé automatiquement (offres LP sinon prix catalogue × qté). */
export async function updateCcQuantity(orderId: string, itemId: string, qty: number): Promise<{ ok: boolean; error?: string; total?: number }> {
  const session = await requireRole([...CC_ROLES]);
  const q = Math.floor(Number(qty));
  if (!Number.isFinite(q) || q < 1 || q > 20) return { ok: false, error: "Quantité invalide (1 à 20)" };
  const { data: o } = await supabaseAdmin.from("orders")
    .select("assigned_to, status, delivery_tracking_number, landing_page_slug, shipping_charge, discount_amount").eq("id", orderId).maybeSingle();
  const ord = o as { assigned_to: string | null; status: string; delivery_tracking_number: string | null; landing_page_slug: string | null; shipping_charge: number | null; discount_amount: number | null } | null;
  if (!ord) return { ok: false, error: "Commande introuvable" };
  if (session.role === "call_center_agent" && ord.assigned_to !== session.authId) return { ok: false, error: "Non autorisé" };
  if (ord.delivery_tracking_number || !["new", "pending", "confirmed", "no_answer"].includes(ord.status))
    return { ok: false, error: "Déjà envoyée au livreur : modification impossible ici" };

  const { data: its } = await supabaseAdmin.from("order_items").select("id, product_id, quantity, unit_price, unit_cost_mad").eq("order_id", orderId);
  const items = (its ?? []) as { id: string; product_id: string | null; quantity: number; unit_price: number; unit_cost_mad: number | null }[];
  const it = items.find((x) => x.id === itemId);
  if (!it) return { ok: false, error: "Produit introuvable" };

  const { qtyPriceTable } = await import("@/lib/call-center/qty-price");
  const table = await qtyPriceTable(it.product_id, items.length === 1 ? ord.landing_page_slug : null, Number(it.unit_price) || 0, q);
  const line = table[q];
  const unitPrice = Math.round((line / q) * 100) / 100;

  let unitCost = Number(it.unit_cost_mad ?? 0);
  if (it.product_id) {
    const { data: p } = await supabaseAdmin.from("products")
      .select("total_cost_mad, ads_cost_mad, confirmation_cost_mad, shipping_cost_mad, purchase_price_mad, packaging_cost_mad").eq("id", it.product_id).maybeSingle();
    if (p) { const { orderCost } = await import("@/lib/orders/cost"); unitCost = orderCost(p as never, q).unitEffective; }
  }
  const { error: e1 } = await supabaseAdmin.from("order_items")
    .update({ quantity: q, unit_price: unitPrice, unit_cost_mad: unitCost } as never).eq("id", itemId);
  if (e1) return { ok: false, error: e1.message };

  const all = items.map((x) => x.id === itemId ? { ...x, quantity: q, unit_price: unitPrice, unit_cost_mad: unitCost } : x);
  const subtotal = Math.round(all.reduce((s, x) => s + Number(x.unit_price) * x.quantity, 0) * 100) / 100;
  const cogs = Math.round(all.reduce((s, x) => s + Number(x.unit_cost_mad ?? 0) * x.quantity, 0) * 100) / 100;
  const ship = Number(ord.shipping_charge ?? 0), disc = Number(ord.discount_amount ?? 0);
  const { error: e2 } = await supabaseAdmin.from("orders")
    .update({ subtotal, cogs_total: cogs, estimated_profit: subtotal - disc + ship - cogs, updated_at: new Date().toISOString() } as never).eq("id", orderId);
  if (e2) return { ok: false, error: e2.message };

  await supabaseAdmin.from("order_status_history").insert({
    order_id: orderId, from_status: ord.status, to_status: ord.status, changed_by: session.authId,
    notes: `Quantité modifiée par le call center : ${it.quantity} → ${q} (prix ${line} DH).`,
  } as never);
  revalidatePath(`/admin/call-center/orders/${orderId}`);
  revalidatePath(`/admin/orders/${orderId}`);
  return { ok: true, total: subtotal - disc + ship };
}

export async function saveCallbackRules(raw: { enabled: boolean; delays: string; maxAttempts: number; hourStart: number; hourEnd: number; requeueAsNew?: boolean; requeueDays?: number; alertsEnabled?: boolean; alertIntervalSec?: number; alertBeeps?: number }) {
  await requireRole([...MANAGER_ROLES]);
  const { normalizeCallbackRules } = await import("@/lib/call-center/callback-rules");
  const rules = normalizeCallbackRules({ ...raw, delays: raw.delays.split(/[,\s;]+/).map(Number).filter((n) => n > 0) });
  const { error } = await supabaseAdmin.from("app_settings").upsert(
    { key: "cc_callback_rules", value: rules, category: "call_center", label: "Rappels automatiques (pas de réponse)" } as never, { onConflict: "key" });
  revalidatePath("/admin/call-center/agents");
  return error ? { success: false, error: error.message } : { success: true, rules };
}

/** Doublon probable : « fusionner » = annuler cette commande (le client garde l'autre), « garder » = 2e colis réel. */
export async function resolveDuplicate(orderId: string, choice: "merge" | "keep"): Promise<{ ok: boolean; error?: string }> {
  await requireRole(["super_admin", "admin", "manager", "call_center_agent"]);
  const { data } = await supabaseAdmin.from("orders").select("id, status, notes, duplicate_of, customer_phone").eq("id", orderId).maybeSingle();
  const o = data as { id: string; status: string; notes: string | null; duplicate_of: string | null; customer_phone: string } | null;
  if (!o) return { ok: false, error: "Commande introuvable" };
  if (!["new", "pending", "no_answer", "confirmed"].includes(o.status)) return { ok: false, error: "Commande déjà expédiée : seul un admin peut la modifier" };
  if (choice === "keep") {
    await supabaseAdmin.from("orders").update({ is_duplicate: false, notes: [o.notes, "✅ Doublon vérifié : 2e commande gardée"].filter(Boolean).join(" — ") } as never).eq("id", orderId);
  } else {
    const { updateOrderStatus } = await import("@/lib/orders/actions");
    await updateOrderStatus(orderId, "cancelled" as OrderStatus, "Doublon fusionné avec la commande d'origine");
    if (o.duplicate_of) {
      const { data: orig } = await supabaseAdmin.from("orders").select("notes").eq("id", o.duplicate_of).maybeSingle();
      const n = (orig as { notes: string | null } | null)?.notes ?? null;
      await supabaseAdmin.from("orders").update({ notes: [n, `📞 Autre numéro du client : ${o.customer_phone}`].filter(Boolean).join(" — ") } as never).eq("id", o.duplicate_of);
    }
  }
  revalidatePath(`/admin/call-center/orders/${orderId}`);
  return { ok: true };
}
