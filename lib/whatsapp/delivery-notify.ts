/**
 * Suivi de livraison WhatsApp (demandé par Zack 22/12) : quand un colis est « En transit » ET que Digylog a donné
 * le téléphone du livreur → UN message modèle au client (livreur + n° de suivi). Une seule fois par commande.
 * Réglage app_settings « wa_delivery_notify » = { enabled, template, lang, requireConsent }  (enabled=false par défaut).
 * Appelé par le cron sync (15 min). Jamais de texte libre : modèle approuvé uniquement.
 */
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendWhatsAppTemplate, type MetaCreds } from "@/lib/whatsapp/meta-client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

interface Cfg { enabled?: boolean; template?: string; lang?: string; requireConsent?: boolean }

const toMeta = (p: string) => "212" + String(p ?? "").replace(/\D/g, "").slice(-9);
const fmtPhone = (p: string) => { const d = String(p ?? "").replace(/\D/g, "").replace(/^212/, "0"); return d.startsWith("0") ? d : "0" + d; };

export async function notifyOutForDelivery(): Promise<{ enabled: boolean; sent: number; failed: number; skipped: number }> {
  const { data: row } = await db.from("app_settings").select("value").eq("key", "wa_delivery_notify").maybeSingle();
  const cfg = ((typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) ?? {}) as Cfg;
  if (!cfg.enabled || !cfg.template) return { enabled: false, sent: 0, failed: 0, skipped: 0 };

  const { data: st } = await db.from("whatsapp_settings").select("*").limit(1).maybeSingle();
  if (!st?.is_active || !st.access_token || !st.phone_number_id) return { enabled: true, sent: 0, failed: 0, skipped: 0 };
  const creds: MetaCreds = { accessToken: st.access_token, phoneNumberId: st.phone_number_id };

  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  const { data: orders } = await db.from("orders")
    .select("id, customer_name, customer_phone, delivery_driver_phone, delivery_tracking_number, is_duplicate, metadata")
    .eq("status", "in_transit").not("delivery_driver_phone", "is", null).not("delivery_tracking_number", "is", null)
    .gte("sent_to_delivery_at", since).limit(200);

  let sent = 0, failed = 0, skipped = 0;
  for (const o of (orders ?? []) as { id: string; customer_name: string; customer_phone: string; delivery_driver_phone: string; delivery_tracking_number: string; is_duplicate: boolean | null; metadata: Record<string, unknown> | null }[]) {
    const meta = o.metadata ?? {};
    if (o.is_duplicate || (meta as { wa_delivery_notice?: unknown }).wa_delivery_notice || (cfg.requireConsent && !(meta as { wa_consent?: unknown }).wa_consent)) { skipped++; continue; }
    // revendication atomique : une seule notification par commande
    const { data: claim } = await db.from("orders").update({ metadata: { ...meta, wa_delivery_notice: { at: new Date().toISOString(), status: "sending" } } })
      .eq("id", o.id).is("metadata->wa_delivery_notice", null).select("id");
    if (!claim?.length) { skipped++; continue; }
    const { data: items } = await db.from("order_items").select("product_name").eq("order_id", o.id).limit(1);
    const product = (items?.[0]?.product_name as string) || "الطلب";
    const res = await sendWhatsAppTemplate(creds, toMeta(o.customer_phone), cfg.template, cfg.lang || "ar",
      [o.customer_name || "", product, fmtPhone(o.delivery_driver_phone), o.delivery_tracking_number], []);
    await db.from("whatsapp_message_log").insert({ order_id: o.id, phone: toMeta(o.customer_phone), message_type: "delivery_template", status: res.ok ? "sent" : "failed", error: res.error ?? null });
    await db.from("orders").update({ metadata: { ...meta, wa_delivery_notice: { at: new Date().toISOString(), status: res.ok ? "sent" : "failed", error: res.error ?? null } } }).eq("id", o.id);
    if (res.ok) sent++; else failed++;
    await new Promise((r) => setTimeout(r, 400));
  }
  return { enabled: true, sent, failed, skipped };
}

/** Statuts transporteur = colis bloqué à signaler au call center (le client doit être contacté). */
export function isDeliveryProblem(ext: string | null | undefined): boolean {
  const s = String(ext ?? "").toLowerCase();
  return /injoignable|report[ée]e|rappel en cours|refus|ne r[ée]pond|adresse|annul/.test(s);
}

/** Cron : ouvre une alerte (metadata.delivery_issue) quand un colis passe en statut bloquant, la ferme quand ce n'est plus le cas. */
export async function flagDeliveryIssues(): Promise<{ opened: number; closed: number }> {
  const { data } = await db.from("orders")
    .select("id, delivery_external_status, metadata")
    .in("status", ["sent_to_delivery", "in_transit"]).not("delivery_external_status", "is", null).limit(600);
  let opened = 0, closed = 0;
  for (const o of (data ?? []) as { id: string; delivery_external_status: string; metadata: Record<string, unknown> | null }[]) {
    const meta = o.metadata ?? {};
    const cur = (meta as { delivery_issue?: { status?: string; open?: boolean } }).delivery_issue;
    const ext = String(o.delivery_external_status).replace(/\s*\*+$/, "").trim();
    if (isDeliveryProblem(ext)) {
      if (cur?.status === ext) continue; // déjà signalé (ouvert ou traité) pour ce statut
      await db.from("orders").update({ metadata: { ...meta, delivery_issue: { status: ext, open: true, at: new Date().toISOString() } } }).eq("id", o.id);
      opened++;
    } else if (cur?.open) {
      await db.from("orders").update({ metadata: { ...meta, delivery_issue: { ...cur, open: false, closed_at: new Date().toISOString(), closed_by: "statut" } } }).eq("id", o.id);
      closed++;
    }
  }
  return { opened, closed };
}

/** La confirmatrice a traité la commande (appel / changement de statut) → l'alerte colis bloqué est close. */
export async function closeDeliveryIssue(orderId: string, by: string): Promise<void> {
  const { data } = await db.from("orders").select("metadata").eq("id", orderId).maybeSingle();
  const m = (data?.metadata ?? {}) as { delivery_issue?: { open?: boolean } };
  if (!m.delivery_issue?.open) return;
  await db.from("orders").update({ metadata: { ...m, delivery_issue: { ...m.delivery_issue, open: false, closed_at: new Date().toISOString(), closed_by: by } } }).eq("id", orderId);
}
