/**
 * Paniers abandonnés par WhatsApp (demandé par Zack 23/12) :
 *  1) cron : modèle « hz_abandoned_cart_ar » (boutons كمل الطلب / ما بغيتش) au client qui a laissé son téléphone sans commander
 *     (30 min → 48 h après, une seule fois, jamais si une commande vivante existe pour ce numéro + produit). Réglage app_settings « wa_abandoned » { enabled } (off par défaut).
 *  2) clic « كمل الطلب » : si la ville est connue → vraie commande (mêmes règles que la LP) puis confirmée automatiquement comme un clic « تأكيد » ;
 *     sinon on demande la ville par message texte (fenêtre 24 h ouverte par le clic) et la commande est créée dès que le client répond.
 *  3) clic « ما بغيتش » : panier = pas intéressé.
 */
import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendWhatsAppTemplate, sendWhatsAppText, type MetaCreds } from "@/lib/whatsapp/meta-client";
import { phoneKey, type ButtonEvent } from "@/lib/whatsapp/inbound-core";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;
const TEMPLATE = "hz_abandoned_cart_ar";
const toMeta = (p: string) => "212" + String(p ?? "").replace(/\D/g, "").slice(-9);

interface Cart { id: string; product_id: string | null; customer_name: string | null; customer_phone: string; customer_city: string | null; quantity: number | null; status: string; order_id: string | null; created_at: string; payload: Record<string, unknown> | null }

async function creds(): Promise<MetaCreds | null> {
  const { data: st } = await db.from("whatsapp_settings").select("*").limit(1).maybeSingle();
  return st?.is_active && st.access_token && st.phone_number_id ? { accessToken: st.access_token, phoneNumberId: st.phone_number_id } : null;
}

async function setPayload(c: Cart, patch: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  await db.from("abandoned_carts").update({ payload: { ...(c.payload ?? {}), ...patch }, ...extra, updated_at: new Date().toISOString() }).eq("id", c.id);
}

/** Crée la vraie commande du panier (mêmes règles que la landing page) puis la confirme comme un clic « تأكيد ». */
async function createAndConfirm(c: Cart, city: string): Promise<{ ok: boolean; orderNumber?: string; error?: string }> {
  if (c.status === "converted" || c.order_id) return { ok: false, error: "déjà converti" };
  if (!c.product_id) return { ok: false, error: "produit inconnu" };
  const p = c.payload ?? {};
  const body = {
    ...p, customer_name: c.customer_name || "زبون", customer_phone: c.customer_phone, customer_city: city,
    customer_address: typeof p.customer_address === "string" && p.customer_address.trim() ? p.customer_address : "سيتم تأكيد العنوان عبر الهاتف",
    quantity: c.quantity ?? 1, product_id: c.product_id, notes: "🛒 Panier abandonné récupéré par WhatsApp (client a confirmé)", website: "",
  };
  const { POST } = await import("@/app/api/public/orders/route");
  const res = await POST(new NextRequest("https://internal/api/public/orders", { method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": `10.78.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, "user-agent": "GestionPro abandoned-wa" },
    body: JSON.stringify(body) }));
  const out = await res.json() as { success?: boolean; orderNumber?: string; error?: string };
  if (!out.success || !out.orderNumber) return { ok: false, error: out.error ?? "échec création commande" };
  const { data: o } = await db.from("orders").select("id").eq("order_number", out.orderNumber).maybeSingle();
  if (o?.id) {
    await db.from("abandoned_carts").update({ status: "converted", order_id: o.id, updated_at: new Date().toISOString() }).eq("id", c.id);
    // le client vient de confirmer : même traitement qu'un clic « تأكيد » (confirmée, sans confirmatrice, Sheet, Meta)
    const { processButtonEvent } = await import("@/lib/whatsapp/inbound");
    await processButtonEvent({ wamid: `cart:${c.id}`, from: toMeta(c.customer_phone), kind: "confirm", orderId: o.id, text: "كمل الطلب", ts: Math.floor(Date.now() / 1000) });
  }
  return { ok: true, orderNumber: out.orderNumber };
}

/** Clic sur un bouton du modèle panier abandonné. */
export async function processCartEvent(ev: ButtonEvent): Promise<{ done: boolean; note: string }> {
  const claim = `wa_in:${ev.wamid}`;
  const { error } = await db.from("app_settings").insert({ key: claim, value: { at: new Date().toISOString(), kind: ev.kind, cart: ev.orderId } });
  if (error) return { done: false, note: "duplicate_event" };
  try {
    if (!ev.orderId) return { done: false, note: "no_cart" };
    const { data } = await db.from("abandoned_carts").select("*").eq("id", ev.orderId).maybeSingle();
    const c = data as Cart | null;
    if (!c) return { done: false, note: "cart_not_found" };
    if (phoneKey(c.customer_phone) !== phoneKey(ev.from)) return { done: false, note: "phone_mismatch" };
    if (ev.kind === "cart_no") {
      if (c.status === "pending") await db.from("abandoned_carts").update({ status: "not_interested", handled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", c.id);
      return { done: true, note: "not_interested" };
    }
    if (c.status === "converted") return { done: false, note: "already_converted" };
    const cr = await creds();
    const city = (c.customer_city ?? "").trim();
    if (city.length >= 3) {
      const r = await createAndConfirm(c, city);
      if (r.ok && cr) await sendWhatsAppText(cr, toMeta(c.customer_phone), `شكرا ليك 🙏 تسجل الطلب ديالك (${r.orderNumber}) وغادي يتواصل معاك الموزع باش يوصلك.`);
      return { done: r.ok, note: r.ok ? "converted" : `error:${r.error}` };
    }
    await setPayload(c, { wa_state: "awaiting_city", wa_state_at: new Date().toISOString() });
    if (cr) await sendWhatsAppText(cr, toMeta(c.customer_phone), "مرحبا بيك 🙏 باش نكملو ليك الطلب، عافاك كتب لينا المدينة ديالك (غير سميتها).");
    return { done: true, note: "asked_city" };
  } catch (e) {
    await db.from("app_settings").delete().eq("key", claim);
    throw e;
  }
}

/** Message texte entrant : si ce numéro a un panier qui attend sa ville, on la prend et on crée la commande. */
export async function processCityText(ev: { wamid: string; from: string; text: string }): Promise<{ done: boolean; note: string }> {
  const key = phoneKey(ev.from);
  if (key.length < 9) return { done: false, note: "bad_phone" };
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data } = await db.from("abandoned_carts").select("*").ilike("customer_phone", `%${key}`).neq("status", "converted").gte("updated_at", since).order("updated_at", { ascending: false }).limit(5);
  const c = ((data ?? []) as Cart[]).find((x) => (x.payload as { wa_state?: string } | null)?.wa_state === "awaiting_city");
  if (!c) return { done: false, note: "no_waiting_cart" };
  const claim = `wa_in:${ev.wamid}`;
  const { error } = await db.from("app_settings").insert({ key: claim, value: { at: new Date().toISOString(), kind: "city_text", cart: c.id } });
  if (error) return { done: false, note: "duplicate_event" };
  try {
    const city = ev.text.replace(/\s+/g, " ").trim().slice(0, 40);
    const cr = await creds();
    if (city.length < 3 || /\d{5,}/.test(city)) {
      if (cr) await sendWhatsAppText(cr, toMeta(c.customer_phone), "عافاك كتب لينا غير سمية المدينة (مثلا: الدار البيضاء).");
      await db.from("app_settings").delete().eq("key", claim);
      return { done: false, note: "city_invalid" };
    }
    await setPayload(c, { wa_state: "city_received" }, { customer_city: city });
    const r = await createAndConfirm({ ...c, customer_city: city }, city);
    if (r.ok && cr) await sendWhatsAppText(cr, toMeta(c.customer_phone), `شكرا ليك 🙏 تسجل الطلب ديالك (${r.orderNumber}) وغادي يتواصل معاك الموزع باش يوصلك.`);
    return { done: r.ok, note: r.ok ? "converted" : `error:${r.error}` };
  } catch (e) {
    await db.from("app_settings").delete().eq("key", claim);
    throw e;
  }
}

/** Cron : envoie le modèle aux paniers récents non convertis (désactivé tant que app_settings « wa_abandoned » n'a pas enabled=true). */
export async function sendAbandonedCartTemplates(): Promise<{ enabled: boolean; sent: number; failed: number; skipped: number }> {
  const { data: row } = await db.from("app_settings").select("value").eq("key", "wa_abandoned").maybeSingle();
  const cfg = ((typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) ?? {}) as { enabled?: boolean; minMinutes?: number; maxHours?: number };
  if (!cfg.enabled) return { enabled: false, sent: 0, failed: 0, skipped: 0 };
  const cr = await creds();
  if (!cr) return { enabled: true, sent: 0, failed: 0, skipped: 0 };
  const now = Date.now();
  const from = new Date(now - (cfg.maxHours ?? 48) * 3600000).toISOString();
  const to = new Date(now - (cfg.minMinutes ?? 30) * 60000).toISOString();
  const { data } = await db.from("abandoned_carts").select("*").eq("status", "pending").gte("created_at", from).lte("created_at", to).limit(40);
  const { data: bl } = await db.from("app_settings").select("value").eq("key", "order_blocklist").maybeSingle();
  const blocked = JSON.stringify(bl?.value ?? "");
  let sent = 0, failed = 0, skipped = 0;
  for (const c of (data ?? []) as Cart[]) {
    const pl = (c.payload ?? {}) as { wa_sent?: unknown };
    const key = phoneKey(c.customer_phone);
    if (pl.wa_sent || !c.product_id || key.length < 9 || blocked.includes(key)) { skipped++; continue; }
    const { data: live } = await db.from("orders").select("id").ilike("customer_phone", `%${key}`).not("status", "in", "(cancelled,refused,returned)").gte("created_at", from).limit(1);
    if (live?.length) { skipped++; continue; }
    const { data: claim } = await db.from("abandoned_carts").update({ payload: { ...(c.payload ?? {}), wa_sent: { at: new Date().toISOString(), status: "sending" } } }).eq("id", c.id).is("payload->wa_sent", null).select("id");
    if (!claim?.length) { skipped++; continue; }
    const { data: pr } = await db.from("products").select("name").eq("id", c.product_id).maybeSingle();
    const res = await sendWhatsAppTemplate(cr, toMeta(c.customer_phone), TEMPLATE, "ar", [c.customer_name || "", pr?.name ?? "المنتج"], [`hz:a:${c.id}`, `hz:n:${c.id}`]);
    await db.from("whatsapp_message_log").insert({ phone: toMeta(c.customer_phone), message_type: "abandoned_template", status: res.ok ? "sent" : "failed", error: res.error ?? null });
    await db.from("abandoned_carts").update({ payload: { ...(c.payload ?? {}), wa_sent: { at: new Date().toISOString(), status: res.ok ? "sent" : "failed", error: res.error ?? null } } }).eq("id", c.id);
    if (res.ok) sent++; else failed++;
    await new Promise((r) => setTimeout(r, 400));
  }
  return { enabled: true, sent, failed, skipped };
}
