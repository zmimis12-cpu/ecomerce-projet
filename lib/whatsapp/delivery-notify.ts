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

type Kind = "out" | "unreachable" | "confirmed" | "status" | "postponed" | "callback";
interface Cfg { enabled?: boolean; template?: string; lang?: string; requireConsent?: boolean; kinds?: Kind[]; templates?: Partial<Record<Kind, string>> }

const DEFAULT_TPL: Record<Kind, string> = { out: "hz_out_for_delivery_ar", unreachable: "hz_delivery_unreachable_ar", confirmed: "hz_delivery_confirmed_ar", status: "hz_delivery_status_ar", postponed: "hz_delivery_postponed_ar", callback: "hz_delivery_callback_ar" };
// « Où est le colis » : seulement les étapes d'acheminement (les statuts bloquants passent par le call center).
const PLACE_AR: { re: RegExp; text: string }[] = [
  { re: /^re[çc]u/i, text: "تسلمو الطلب ديالك فمركز الشركة وجاري التحضير للتوزيع" },
  { re: /collected|cr[ée]{1,2} chez speedaf/i, text: "شركة التوصيل تسلمات الطلب ديالك وجاري توصيلو" },
  { re: /hub/i, text: "وصل لمركز التوزيع ديال مدينتك" },
  { re: /programm/i, text: "الطلب ديالك مبرمج للتوصيل" },
];

const toMeta = (p: string) => "212" + String(p ?? "").replace(/\D/g, "").slice(-9);
const fmtPhone = (p: string) => { const d = String(p ?? "").replace(/\D/g, "").replace(/^212/, "0"); return d.startsWith("0") ? d : "0" + d; };

/** Statut transporteur (sans « * ») → type de message, ou null. « Confirmé par livreur » = le livreur a appelé et confirmé avec le client. */
export function deliveryKind(ext: string | null | undefined): { kind: Kind; place?: string } | null {
  const s = String(ext ?? "").replace(/\s*\*+$/, "").trim();
  if (/injoignable/i.test(s)) return { kind: "unreachable" };
  if (/confirm[ée] par livreur/i.test(s)) return { kind: "confirmed" };
  if (/en cours de livraison/i.test(s)) return { kind: "out" };
  if (/report[ée]e/i.test(s)) return { kind: "postponed" };
  if (/rappel en cours/i.test(s)) return { kind: "callback" };
  const pl = PLACE_AR.find((x) => x.re.test(s));
  return pl ? { kind: "status", place: pl.text } : null;
}

export async function notifyOutForDelivery(): Promise<{ enabled: boolean; sent: number; failed: number; skipped: number }> {
  const { data: row } = await db.from("app_settings").select("value").eq("key", "wa_delivery_notify").maybeSingle();
  const cfg = ((typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) ?? {}) as Cfg;
  if (!cfg.enabled) return { enabled: false, sent: 0, failed: 0, skipped: 0 };
  const kinds = new Set<Kind>(cfg.kinds?.length ? cfg.kinds : cfg.template ? ["out"] : []);
  const tplName = (k: Kind) => (k === "out" ? cfg.templates?.out ?? cfg.template ?? DEFAULT_TPL.out : cfg.templates?.[k] ?? DEFAULT_TPL[k]);
  if (!kinds.size) return { enabled: false, sent: 0, failed: 0, skipped: 0 };

  const { data: st } = await db.from("whatsapp_settings").select("*").limit(1).maybeSingle();
  if (!st?.is_active || !st.access_token || !st.phone_number_id) return { enabled: true, sent: 0, failed: 0, skipped: 0 };
  const creds: MetaCreds = { accessToken: st.access_token, phoneNumberId: st.phone_number_id };

  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  const { data: orders } = await db.from("orders")
    .select("id, customer_name, customer_phone, total_amount_mad, delivery_driver_phone, delivery_tracking_number, delivery_external_status, is_duplicate, metadata")
    .in("status", ["sent_to_delivery", "in_transit"]).not("delivery_tracking_number", "is", null)
    .gte("sent_to_delivery_at", since).limit(300);

  let sent = 0, failed = 0, skipped = 0;
  for (const o of (orders ?? []) as { id: string; customer_name: string; customer_phone: string; total_amount_mad: number | null; delivery_driver_phone: string | null; delivery_tracking_number: string; delivery_external_status: string | null; is_duplicate: boolean | null; metadata: Record<string, unknown> | null }[]) {
    const meta = (o.metadata ?? {}) as { wa_consent?: unknown; wa_delivery_notice?: unknown; wa_dn?: Record<string, unknown> };
    const k = deliveryKind(o.delivery_external_status);
    if ((meta as { store?: unknown }).store) { skipped++; continue; } // autre marque : pas de WhatsApp Hajtek
    if (!k || !kinds.has(k.kind) || o.is_duplicate || (cfg.requireConsent && !meta.wa_consent)) { skipped++; continue; }
    if (k.kind !== "status" && !o.delivery_driver_phone) { skipped++; continue; } // ces modèles donnent le n° du livreur
    // un message par commande ET par type (ancienne clé wa_delivery_notice = « out » déjà envoyé)
    if (meta.wa_dn?.[k.kind] || (k.kind === "out" && meta.wa_delivery_notice)) { skipped++; continue; }
    const stamp = { ...(meta.wa_dn ?? {}), [k.kind]: { at: new Date().toISOString(), status: "sending" } };
    const { data: claim } = await db.from("orders").update({ metadata: { ...meta, wa_dn: stamp } })
      .eq("id", o.id).is(`metadata->wa_dn->>${k.kind}`, null).select("id");
    if (!claim?.length) { skipped++; continue; }
    const { data: items } = await db.from("order_items").select("product_name").eq("order_id", o.id).limit(1);
    const product = (items?.[0]?.product_name as string) || "الطلب";
    const name = o.customer_name || "", drv = fmtPhone(o.delivery_driver_phone ?? ""), trk = o.delivery_tracking_number;
    const params = k.kind === "out" || k.kind === "unreachable" || k.kind === "postponed" || k.kind === "callback" ? [name, product, drv, trk]
      : k.kind === "confirmed" ? [name, product, String(Math.round(Number(o.total_amount_mad || 0))), drv, trk]
      : [name, product, k.place ?? "", trk];
    const res = await sendWhatsAppTemplate(creds, toMeta(o.customer_phone), tplName(k.kind), cfg.lang || "ar", params, []);
    await db.from("whatsapp_message_log").insert({ order_id: o.id, phone: toMeta(o.customer_phone), message_type: "delivery_template", status: res.ok ? "sent" : "failed", error: res.error ?? null });
    await db.from("orders").update({ metadata: { ...meta, wa_dn: { ...stamp, [k.kind]: { at: new Date().toISOString(), status: res.ok ? "sent" : "failed", error: res.error ?? null } } } }).eq("id", o.id);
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
