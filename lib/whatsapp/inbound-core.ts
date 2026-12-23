/**
 * Logique PURE (sans base de données) du webhook WhatsApp entrant :
 * signature Meta, extraction des clics de boutons, décision selon la commande.
 * Testée dans inbound.test.ts.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type ButtonKind = "confirm" | "edit" | "refuse" | "cart_yes" | "cart_no" | "unknown";

export interface ButtonEvent {
  wamid: string;          // id du message entrant (clé d'anti-doublon)
  from: string;           // numéro WhatsApp du client (chiffres, sans +)
  kind: ButtonKind;
  orderId: string | null; // lu dans le payload du bouton (hz:c:<uuid> / hz:e:<uuid>)
  text: string;
  ts: number;             // secondes
}

/** x-hub-signature-256 = "sha256=" + HMAC-SHA256(corps brut, secret de l'app). Refuse si pas de secret. */
export function verifyMetaSignature(raw: string, header: string | null, secret: string | undefined | null): boolean {
  if (!secret || !header || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  const got = header.slice(7).trim();
  if (got.length !== expected.length) return false;
  try { return timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex")); } catch { return false; }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm = (s: string) => s.replace(/[\u064B-\u065F\u0640]/g, "").replace(/\s+/g, " ").trim();
const TXT_CONFIRM = norm("تأكيد الطلب");
const TXT_EDIT = norm("تعديل الطلب");
const TXT_REFUSE = norm("رفض الطلب");
const TXT_CANCEL = norm("إلغاء الطلب");

export function payloadFor(kind: "confirm" | "edit" | "refuse", orderId: string): string {
  return `hz:${kind === "confirm" ? "c" : kind === "edit" ? "e" : "r"}:${orderId}`;
}

function parseButton(payload: string, text: string): { kind: ButtonKind; orderId: string | null } {
  const m = /^hz:([ceran]):(.+)$/.exec(payload.trim());
  if (m) {
    const id = m[2].trim();
    return { kind: m[1] === "c" ? "confirm" : m[1] === "r" ? "refuse" : m[1] === "a" ? "cart_yes" : m[1] === "n" ? "cart_no" : "edit", orderId: UUID.test(id) ? id.toLowerCase() : null };
  }
  const t = norm(text);
  if (t === TXT_CONFIRM) return { kind: "confirm", orderId: null };
  if (t === TXT_EDIT) return { kind: "edit", orderId: null };
  if (t === TXT_REFUSE || t === TXT_CANCEL) return { kind: "refuse", orderId: null };
  return { kind: "unknown", orderId: null };
}

/** Extrait les clics de boutons (modèle quick-reply ou interactive) d'un payload webhook Meta. Ignore tout le reste. */
export function extractButtonEvents(body: unknown): ButtonEvent[] {
  const out: ButtonEvent[] = [];
  const entries = (body as { entry?: unknown[] } | null)?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) {
    const changes = (e as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const msgs = (c as { value?: { messages?: unknown[] } })?.value?.messages;
      if (!Array.isArray(msgs)) continue;
      for (const raw of msgs) {
        const m = raw as { id?: string; from?: string; timestamp?: string; type?: string;
          button?: { payload?: string; text?: string };
          interactive?: { type?: string; button_reply?: { id?: string; title?: string } } };
        if (!m?.id || !m.from) continue;
        let payload = "", text = "";
        if (m.type === "button" && m.button) { payload = String(m.button.payload ?? ""); text = String(m.button.text ?? ""); }
        else if (m.type === "interactive" && m.interactive?.type === "button_reply") {
          payload = String(m.interactive.button_reply?.id ?? ""); text = String(m.interactive.button_reply?.title ?? "");
        } else continue; // texte libre, images… : pas un clic de bouton
        const p = parseButton(payload, text);
        out.push({ wamid: m.id, from: String(m.from).replace(/\D/g, ""), kind: p.kind, orderId: p.orderId, text, ts: Number(m.timestamp) || 0 });
      }
    }
  }
  return out;
}

/** Messages TEXTE entrants (réponse libre du client, ex. la ville demandée pour un panier abandonné). */
export function extractTextEvents(body: unknown): { wamid: string; from: string; text: string }[] {
  const out: { wamid: string; from: string; text: string }[] = [];
  const entries = (body as { entry?: unknown[] } | null)?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) for (const c of ((e as { changes?: unknown[] })?.changes ?? []) as unknown[]) {
    const msgs = (c as { value?: { messages?: unknown[] } })?.value?.messages;
    if (!Array.isArray(msgs)) continue;
    for (const raw of msgs) {
      const m = raw as { id?: string; from?: string; type?: string; text?: { body?: string } };
      if (m?.id && m.from && m.type === "text" && m.text?.body) out.push({ wamid: m.id, from: String(m.from).replace(/\D/g, ""), text: String(m.text.body).trim().slice(0, 200) });
    }
  }
  return out;
}

/** 9 derniers chiffres (indépendant de +212 / 0 / 00212). */
export function phoneKey(p: string | null | undefined): string {
  return String(p ?? "").replace(/\D/g, "").slice(-9);
}

export const PENDING_STATUSES = ["new", "no_answer"] as const;
const EDITABLE_STATUSES = ["new", "no_answer", "confirmed"] as const;

export interface OrderLite {
  id: string;
  status: string;
  customer_phone: string | null;
  is_duplicate: boolean | null;
  metadata: Record<string, unknown> | null;
}

export type Decision =
  | { action: "confirm" }
  | { action: "refuse" }
  | { action: "edit_request" }
  | { action: "alert_only"; reason: "phone_mismatch" | "duplicate" | "ambiguous_order" }
  | { action: "ignore"; reason: "unknown_button" | "order_not_found" | "terminal_status" | "already_confirmed" | "already_wa_confirmed" | "already_wa_refused" | "edit_already_open" | "ambiguous_order" };

/**
 * Décision sans effet de bord.
 * @param order commande identifiée (null = introuvable)
 * @param candidates nb de commandes possibles quand l'identification se fait par numéro (pas de payload) : doit valoir 1
 */
export function decide(order: OrderLite | null, ev: Pick<ButtonEvent, "kind" | "from">, candidates = 1): Decision {
  if (ev.kind === "unknown") return { action: "ignore", reason: "unknown_button" };
  if (!order) return { action: "ignore", reason: candidates > 1 ? "ambiguous_order" : "order_not_found" };
  if (candidates > 1) return { action: "alert_only", reason: "ambiguous_order" };
  const allowed = ev.kind === "confirm" || ev.kind === "refuse" ? PENDING_STATUSES : EDITABLE_STATUSES;
  if (!(allowed as readonly string[]).includes(order.status)) {
    // « confirmée » + clic Confirmer = rien à faire ; tout autre statut (annulée, expédiée, livrée, refusée…) = intouchable
    return order.status === "confirmed" && ev.kind === "confirm"
      ? { action: "ignore", reason: "already_confirmed" } : { action: "ignore", reason: "terminal_status" };
  }
  const phoneOk = phoneKey(order.customer_phone) !== "" && phoneKey(order.customer_phone) === phoneKey(ev.from);
  if (ev.kind === "confirm") {
    if (!phoneOk) return { action: "alert_only", reason: "phone_mismatch" };
    if (order.is_duplicate) return { action: "alert_only", reason: "duplicate" };
    if (order.metadata && (order.metadata as { wa_confirmation?: unknown }).wa_confirmation) return { action: "ignore", reason: "already_wa_confirmed" };
    return { action: "confirm" };
  }
  if (ev.kind === "refuse") {
    if (!phoneOk) return { action: "alert_only", reason: "phone_mismatch" };
    if (order.is_duplicate) return { action: "alert_only", reason: "duplicate" };
    if (order.metadata && (order.metadata as { wa_refusal?: unknown }).wa_refusal) return { action: "ignore", reason: "already_wa_refused" };
    return { action: "refuse" };
  }
  // edit : jamais de modification automatique ; on ouvre (une seule fois) une demande
  const open = (order.metadata as { wa_edit_request?: { status?: string } } | null)?.wa_edit_request?.status === "open";
  if (open) return { action: "ignore", reason: "edit_already_open" };
  return { action: "edit_request" };
}
