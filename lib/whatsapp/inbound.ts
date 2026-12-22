/**
 * Traitement (avec base de données) des clics de boutons WhatsApp.
 * Règles validées par Zack (22/12) — voir inbound-core.ts pour la décision pure.
 *  - « تأكيد الطلب »  : commande encore en attente (Nouvelle / pas de réponse) → Confirmée, source = WhatsApp automatique,
 *                       assignation retirée, confirmed_by NULL (pas attribuée à la confirmatrice), date/heure enregistrées.
 *  - « رفض الطلب »     : commande en attente → Refusée (source WhatsApp, sans confirmatrice, assignation retirée).
 *  - « تعديل الطلب »  : demande de modification ouverte + alerte confirmatrice, commande NON modifiée / NON confirmée.
 *  - jamais de modification d'une commande annulée / expédiée / livrée / etc. ; jamais de confirmation si l'identification est ambiguë.
 *  - anti-doublon : chaque message entrant (wamid) n'est traité qu'une fois (clé app_settings « wa_in:<wamid> »).
 */
import { supabaseAdmin } from "@/lib/supabase/admin";
import { decide, phoneKey, type ButtonEvent, type Decision, type OrderLite } from "@/lib/whatsapp/inbound-core";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

export interface ProcessResult { wamid: string; decision: Decision | { action: "ignore"; reason: "duplicate_event" }; orderId?: string; done: boolean }

const SEL = "id, status, customer_phone, is_duplicate, metadata, notes";
const WINDOW_DAYS = 5;

async function resolveOrder(ev: ButtonEvent): Promise<{ order: (OrderLite & { notes: string | null }) | null; candidates: number }> {
  if (ev.orderId) {
    const { data } = await db.from("orders").select(SEL).eq("id", ev.orderId).maybeSingle();
    return { order: data ?? null, candidates: data ? 1 : 0 };
  }
  // Pas de payload : identification par numéro, uniquement si UNE seule commande récente possible.
  const key = phoneKey(ev.from);
  if (key.length < 9) return { order: null, candidates: 0 };
  const since = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
  const { data } = await db.from("orders").select(SEL).ilike("customer_phone", `%${key}`)
    .in("status", ["new", "no_answer", "confirmed"]).gte("created_at", since).limit(5);
  const rows = (data ?? []) as (OrderLite & { notes: string | null })[];
  return { order: rows.length === 1 ? rows[0] : null, candidates: rows.length };
}

async function history(orderId: string, status: string, notes: string) {
  await db.from("order_status_history").insert({ order_id: orderId, from_status: status, to_status: status === "confirmed" ? "confirmed" : status, changed_by: null, notes });
}

export async function processButtonEvent(ev: ButtonEvent, opts: { sideEffects?: boolean } = {}): Promise<ProcessResult> {
  const sideEffects = opts.sideEffects !== false;
  // 1) anti-doublon atomique : la clé existe déjà → événement déjà traité
  const claimKey = `wa_in:${ev.wamid}`;
  const { error: claimErr } = await db.from("app_settings").insert({ key: claimKey, value: { at: new Date().toISOString(), kind: ev.kind } });
  if (claimErr) {
    if (String(claimErr.code) === "23505" || /duplicate key/i.test(String(claimErr.message))) {
      return { wamid: ev.wamid, decision: { action: "ignore", reason: "duplicate_event" }, done: false };
    }
    throw new Error(`claim: ${claimErr.message}`);
  }
  try {
    const { order, candidates } = await resolveOrder(ev);
    const decision = decide(order, ev, candidates);
    const now = new Date().toISOString();
    const base = { wamid: ev.wamid, decision, orderId: order?.id };
    if (!order || decision.action === "ignore") {
      await db.from("app_settings").update({ value: { at: now, kind: ev.kind, order: order?.id ?? null, result: decision } }).eq("key", claimKey);
      return { ...base, done: false };
    }
    const meta = (order.metadata ?? {}) as Record<string, unknown>;

    if (decision.action === "confirm") {
      const { data: upd } = await db.from("orders").update({
        status: "confirmed", confirmed_at: now, confirmed_by: null,
        assigned_to: null, assigned_at: null, callback_scheduled_at: null,
        metadata: { ...meta, wa_confirmation: { at: now, wamid: ev.wamid, source: "whatsapp_auto" } },
      }).eq("id", order.id).in("status", ["new", "no_answer"]).select("id");
      if (!upd?.length) { // statut changé entre-temps (ex. la confirmatrice vient de traiter) : on ne touche à rien
        await db.from("app_settings").update({ value: { at: now, order: order.id, result: { action: "ignore", reason: "status_changed" } } }).eq("key", claimKey);
        return { ...base, decision: { action: "ignore", reason: "terminal_status" }, done: false };
      }
      await history(order.id, "confirmed", "Confirmée par WhatsApp automatique (bouton « تأكيد الطلب »)");
      if (sideEffects) {
        import("@/lib/meta/confirmed-event").then((m) => m.sendMetaConfirmedIfNeeded(order.id, now)).catch(console.error);
        import("@/lib/automation/sync-engine").then(async (m) => {
          await db.from("orders").update({ sheet_sync_status: "pending" }).eq("id", order.id);
          const r = await m.syncOrderToGoogleSheets(order.id, "confirmed");
          await db.from("orders").update({ sheet_sync_status: (r as { success?: boolean })?.success === false ? "failed" : "synced" }).eq("id", order.id);
        }).catch(console.error);
      }
      await db.from("app_settings").update({ value: { at: now, order: order.id, result: decision } }).eq("key", claimKey);
      return { ...base, done: true };
    }

    if (decision.action === "refuse") {
      const { data: upd } = await db.from("orders").update({
        status: "refused", assigned_to: null, assigned_at: null, callback_scheduled_at: null,
        metadata: { ...meta, wa_refusal: { at: now, wamid: ev.wamid, source: "whatsapp_auto" } },
        notes: [order.notes, `❌ Refus client par WhatsApp (bouton « رفض الطلب ») — ${new Date().toLocaleString("fr-FR", { timeZone: "Africa/Casablanca" })}`].filter(Boolean).join("\n"),
      }).eq("id", order.id).in("status", ["new", "no_answer"]).select("id");
      if (!upd?.length) {
        await db.from("app_settings").update({ value: { at: now, order: order.id, result: { action: "ignore", reason: "status_changed" } } }).eq("key", claimKey);
        return { ...base, decision: { action: "ignore", reason: "terminal_status" }, done: false };
      }
      await db.from("order_status_history").insert({ order_id: order.id, from_status: order.status, to_status: "refused", changed_by: null, notes: "Refusée par le client via WhatsApp (bouton « رفض الطلب »)" });
      await db.from("app_settings").update({ value: { at: now, order: order.id, result: decision } }).eq("key", claimKey);
      return { ...base, done: true };
    }

    // edit_request ou alert_only : on ouvre une demande visible par la confirmatrice, SANS toucher aux champs de la commande
    const reason = decision.action === "alert_only" ? decision.reason : "customer_edit";
    const label = decision.action === "alert_only"
      ? (reason === "phone_mismatch" ? "⚠️ Clic « تأكيد » depuis un autre numéro — à vérifier au téléphone"
        : reason === "duplicate" ? "⚠️ Clic « تأكيد » sur un doublon probable — à vérifier"
        : "⚠️ Clic WhatsApp ambigu (plusieurs commandes) — à vérifier")
      : "✏️ Le client demande une modification (WhatsApp « تعديل الطلب »)";
    const stamp = new Date(Date.now()).toLocaleString("fr-FR", { timeZone: "Africa/Casablanca" });
    const { data: upd } = await db.from("orders").update({
      metadata: { ...meta, wa_edit_request: { status: "open", at: now, wamid: ev.wamid, reason } },
      notes: [order.notes, `${label} — ${stamp}`].filter(Boolean).join("\n"),
    }).eq("id", order.id).in("status", ["new", "no_answer", "confirmed"]).select("id");
    if (upd?.length) await history(order.id, order.status, label);
    await db.from("app_settings").update({ value: { at: now, order: order.id, result: decision } }).eq("key", claimKey);
    return { ...base, done: !!upd?.length };
  } catch (e) {
    await db.from("app_settings").delete().eq("key", claimKey); // Meta pourra réessayer
    throw e;
  }
}

/** La confirmatrice a traité la commande (appel enregistré / statut changé) → la demande de modification est close. */
export async function closeEditRequest(orderId: string, by: string): Promise<void> {
  const { data } = await db.from("orders").select("metadata").eq("id", orderId).maybeSingle();
  const m = (data?.metadata ?? {}) as { wa_edit_request?: { status?: string } };
  if (m.wa_edit_request?.status !== "open") return;
  await db.from("orders").update({ metadata: { ...m, wa_edit_request: { ...m.wa_edit_request, status: "done", done_at: new Date().toISOString(), done_by: by } } }).eq("id", orderId);
}
