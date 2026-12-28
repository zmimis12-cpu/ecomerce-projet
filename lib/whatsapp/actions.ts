"use server";
/**
 * lib/whatsapp/actions.ts
 * Envoi automatique du message de confirmation Darija + médias produit
 * quand une nouvelle commande est créée — via Meta WhatsApp Cloud API.
 */
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { toInternationalMorocco } from "@/lib/delivery/phone-utils";
import { payloadFor } from "@/lib/whatsapp/inbound-core";
import { sendWhatsAppText, sendWhatsAppMedia, sendWhatsAppTemplate, type MetaCreds } from "@/lib/whatsapp/meta-client";

const MANAGER = ["super_admin", "admin", "manager"] as const;

interface WhatsAppSettings {
  id: string;
  provider: string;
  access_token: string;
  phone_number_id: string;
  is_active: boolean;
  message_template: string;
}

async function getSettings(): Promise<WhatsAppSettings | null> {
  const { data } = await supabaseAdmin.from("whatsapp_settings").select("*").limit(1).maybeSingle();
  return data as WhatsAppSettings | null;
}

const DEFAULT_CONFIRM_TEMPLATE =
  "السلام عليكم {name} 🌸\nشكراً على الثقة ديالك 🙏\nتوصلنا بالطلب ديالك:\n📦 {product}\n{qty_line}\n💰 المجموع: {total} درهم — الدفع عند الاستلام 🚚\n📍 المدينة: {city}\n🏠 العنوان: {address}\n\nالطلب ديالك محجوز ليك دابا ✅\nباش نصيفطوه ليك، غير جاوبنا بكلمة « مؤكد » ✅\nوإلا بغيتي تبدل شي حاجة (العنوان ولا الكمية) كتب لينا هنا 👇";

type OrderLite = { customer_name: string; customer_city: string; customer_address: string; total_amount_mad: number | null };
type ItemLite = { product_name: string; unit_price: number; quantity: number };

/** Variables : {name} {product} {qty} {qty_line} {price} {total} {city} {address}.
 *  {qty_line} = « 🔢 الكمية: N » seulement si le client a pris plus d'une pièce. */
function orderVars(o: OrderLite, items: ItemLite[]): Record<string, string> {
  const qty = items.reduce((n, i) => n + Number(i.quantity || 1), 0);
  const sum = items.reduce((n, i) => n + Number(i.unit_price || 0) * Number(i.quantity || 1), 0);
  const total = Number(o.total_amount_mad || 0) || sum;
  return {
    name: o.customer_name ?? "", city: o.customer_city ?? "", address: o.customer_address ?? "",
    product: items.map((i) => i.product_name).join(" + "),
    qty: String(qty), qty_line: qty > 1 ? `🔢 الكمية: ${qty} قطع` : "",
    price: String(total), total: String(total),
  };
}

function fillTemplate(template: string, vars: Record<string, string>): string {
  // Une ligne qui ne contient que des variables vides (ex. {qty_line} pour 1 pièce) disparaît.
  return template.split("\n").flatMap((line) => {
    const out = line.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? "");
    return /\{\w+\}/.test(line) && out.trim() === "" ? [] : [out];
  }).join("\n");
}

/** Meta veut le numéro SANS "+" (ex: 212612345678) */
function toMetaFormat(phone: string): string {
  return toInternationalMorocco(phone).replace("+", "");
}

/**
 * Génère le lien wa.me (clic-to-chat manuel) + la liste des médias produit,
 * SANS passer par l'API Meta — aucune restriction "numéro non autorisé",
 * aucun risque de ban, marche avec n'importe quel client dès aujourd'hui.
 * L'agent clique le lien (ouvre WhatsApp avec le texte pré-rempli), envoie,
 * puis transfère manuellement les photos/vidéos affichées juste en dessous.
 */
export async function generateManualWhatsAppConfirmation(orderId: string): Promise<{
  success: boolean;
  waLink?: string;
  message?: string;
  media?: { media_url: string; media_type: string }[];
  error?: string;
}> {
  await requireRole([...MANAGER]);

  const settings = await getSettings();
  const template = settings?.message_template || DEFAULT_CONFIRM_TEMPLATE;

  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("id, customer_name, customer_phone, customer_city, customer_address, total_amount_mad")
    .eq("id", orderId)
    .single();
  if (!order) return { success: false, error: "Commande introuvable." };
  const o = order as { id: string; customer_name: string; customer_phone: string; customer_city: string; customer_address: string; total_amount_mad: number | null };

  const { data: items } = await supabaseAdmin
    .from("order_items")
    .select("product_id, product_name, unit_price, quantity")
    .eq("order_id", orderId);
  const firstItem = (items ?? [])[0] as { product_id: string; product_name: string; unit_price: number; quantity: number } | undefined;
  if (!firstItem) return { success: false, error: "Commande sans articles." };
  const message = fillTemplate(template, orderVars(o, (items ?? []) as ItemLite[]));

  const phone = toMetaFormat(o.customer_phone);
  const waLink = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

  const { data: media } = await supabaseAdmin
    .from("product_whatsapp_media")
    .select("media_url, media_type")
    .eq("product_id", firstItem.product_id)
    .order("display_order");

  return { success: true, waLink, message, media: (media ?? []) as { media_url: string; media_type: string }[] };
}

/**
 * Appelée automatiquement à la création d'une commande (voir lib/orders/actions.ts)
 * ET manuellement via le bouton "Renvoyer confirmation WhatsApp" sur une commande existante.
 * Best-effort: ne bloque jamais la création de commande si WhatsApp échoue.
 */
export async function sendOrderConfirmationWhatsApp(orderId: string, force = false): Promise<{
  sent: boolean; reason?: string; error?: string;
}> {
  try {
    const settings = await getSettings();
    if (!settings || !settings.is_active || !settings.access_token || !settings.phone_number_id) {
      return { sent: false, reason: "WhatsApp non configuré ou désactivé (voir Réglages)." };
    }

    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, customer_name, customer_phone, customer_city, customer_address, total_amount_mad, is_duplicate, metadata")
      .eq("id", orderId)
      .single();
    if (!order) return { sent: false, reason: "Commande introuvable." };
    const o = order as { id: string; customer_name: string; customer_phone: string; customer_city: string; customer_address: string; total_amount_mad: number | null; is_duplicate: boolean | null; metadata: { wa_consent?: unknown; store?: string } | null };

    // Autre marque (ex. MONTRELIYA) : aucun envoi depuis le numéro WhatsApp de Hajtek Zone
    // tant que la marque n'a pas son propre numéro WhatsApp.
    if (o.metadata?.store) return { sent: false, reason: "Boutique séparée : pas de WhatsApp auto (numéro de la marque non configuré)." };

    // ── Anti-doublon : pas d'envoi pour un doublon probable, ni si une confirmation est déjà partie
    // pour cette commande ou pour ce numéro dans les dernières 24 h (envoi manuel « Renvoyer » = force).
    if (!force) {
      if (o.is_duplicate) return { sent: false, reason: "Doublon probable : pas d'envoi automatique." };
      const phoneKey = toMetaFormat(o.customer_phone);
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { data: prior } = await supabaseAdmin.from("whatsapp_message_log").select("id")
        .eq("status", "sent").in("message_type", ["confirmation_text", "confirmation_template"])
        .or(`order_id.eq.${orderId},and(phone.eq.${phoneKey},created_at.gte.${since})`).limit(1);
      if ((prior ?? []).length) return { sent: false, reason: "Confirmation déjà envoyée (anti-doublon)." };
    }

    const { data: items } = await supabaseAdmin
      .from("order_items")
      .select("product_id, product_name, unit_price, quantity")
      .eq("order_id", orderId);
    const firstItem = (items ?? [])[0] as { product_id: string; product_name: string; unit_price: number; quantity: number } | undefined;
    if (!firstItem) return { sent: false, reason: "Commande sans articles." };
    const phone = toMetaFormat(o.customer_phone);
    const creds: MetaCreds = { accessToken: settings.access_token, phoneNumberId: settings.phone_number_id };

    const text = fillTemplate(settings.message_template, orderVars(o, (items ?? []) as ItemLite[]));

    // Modèle approuvé (réglage app_settings « whatsapp_template » = { name, lang, params:[…variables] }) :
    // obligatoire pour écrire en premier à un client. Sans modèle → texte libre (accepté seulement dans la fenêtre de 24 h).
    const { data: tplRow } = await supabaseAdmin.from("app_settings").select("value").eq("key", "whatsapp_template").maybeSingle();
    const tpl = ((tplRow as { value?: unknown } | null)?.value ?? null) as { name?: string; lang?: string; params?: string[]; buttons?: ("confirm" | "edit" | "refuse")[] } | null;
    const vars = orderVars(o, (items ?? []) as ItemLite[]);
    // Modèle = message initié par l'entreprise : seulement si le client a vu la phrase de consentement du formulaire.
    // Envoi AUTOMATIQUE = uniquement via modèle approuvé (jamais de texte libre non sollicité, décision 22/12).
    // Y compris l'envoi manuel « Renvoyer » (force) : jamais de texte libre à un client qui n'a pas écrit en premier.
    if (!tpl?.name) return { sent: false, reason: "Aucun modèle WhatsApp approuvé actif : pas d'envoi (texte libre refusé par WhatsApp hors fenêtre 24 h)." };
    if (tpl?.name && !force && !o.metadata?.wa_consent) return { sent: false, reason: "Pas de consentement WhatsApp enregistré pour cette commande." };
    const textRes = tpl?.name
      ? await sendWhatsAppTemplate(creds, phone, tpl.name, tpl.lang || "ar", (tpl.params ?? []).map((k) => String((vars as Record<string, unknown>)[k] ?? "")), (tpl.buttons?.length ? tpl.buttons : (["confirm", "edit"] as ("confirm" | "edit" | "refuse")[])).map((k) => payloadFor(k, orderId)))
      : await sendWhatsAppText(creds, phone, text);
    await supabaseAdmin.from("whatsapp_message_log").insert({
      order_id: orderId, phone, message_type: tpl?.name ? "confirmation_template" : "confirmation_text",
      status: textRes.ok ? "sent" : "failed", error: textRes.error ?? null,
    } as never);

    if (!textRes.ok) return { sent: false, error: textRes.error }; // pas la peine d'envoyer les médias si le texte a échoué

    // Envoi des photos/vidéos "preuve produit" liées à ce produit
    const { data: media } = await supabaseAdmin
      .from("product_whatsapp_media")
      .select("media_url, media_type")
      .eq("product_id", firstItem.product_id)
      .order("display_order");

    let mediaFailed: string | undefined;
    for (const m of (media ?? []) as { media_url: string; media_type: string }[]) {
      const mediaRes = await sendWhatsAppMedia(creds, phone, m.media_url, m.media_type === "video" ? "video" : "image");
      await supabaseAdmin.from("whatsapp_message_log").insert({
        order_id: orderId, phone, message_type: "media",
        status: mediaRes.ok ? "sent" : "failed", error: mediaRes.error ?? null,
      } as never);
      if (!mediaRes.ok) mediaFailed = mediaRes.error;
    }

    return mediaFailed
      ? { sent: true, reason: `Texte envoyé, mais un média a échoué: ${mediaFailed}` }
      : { sent: true };
  } catch (e) {
    // Best-effort total — on log juste, jamais de throw (ne doit jamais casser la création de commande)
    console.error("[whatsapp] sendOrderConfirmationWhatsApp failed:", e);
    return { sent: false, error: e instanceof Error ? e.message : "Erreur inconnue." };
  }
}

/** Wrapper avec vérification de rôle — pour le bouton manuel "Renvoyer" sur une commande existante */
export async function resendOrderConfirmationWhatsApp(orderId: string) {
  await requireRole([...MANAGER]);
  return sendOrderConfirmationWhatsApp(orderId, true);
}

// ── Réglages ──────────────────────────────────────────────────────────────────
export async function getWhatsAppSettings(): Promise<WhatsAppSettings | null> {
  await requireRole([...MANAGER]);
  return getSettings();
}

export async function saveWhatsAppSettings(data: {
  access_token: string; phone_number_id: string;
  is_active: boolean; message_template: string;
}): Promise<{ success: boolean; error?: string }> {
  await requireRole([...MANAGER]);

  const existing = await getSettings();
  const payload = {
    provider: "meta_cloud",
    // jeton masqué (••••) ou vide = on garde l'existant ; jamais écrasé par la valeur masquée
    access_token: (!data.access_token.trim() || data.access_token.startsWith("••••")) && existing ? existing.access_token : data.access_token.trim(),
    phone_number_id: data.phone_number_id.trim(),
    is_active: data.is_active,
    message_template: data.message_template,
    updated_at: new Date().toISOString(),
  };

  const { error } = existing
    ? await supabaseAdmin.from("whatsapp_settings").update(payload as never).eq("id", existing.id)
    : await supabaseAdmin.from("whatsapp_settings").insert(payload as never);

  if (error) return { success: false, error: error.message };
  revalidatePath("/admin/settings/whatsapp");
  return { success: true };
}

export async function testWhatsAppMessage(toPhone: string): Promise<{ success: boolean; error?: string }> {
  await requireRole([...MANAGER]);
  const settings = await getSettings();
  if (!settings || !settings.access_token) return { success: false, error: "Configure d'abord ton access token et phone_number_id Meta." };

  const creds: MetaCreds = { accessToken: settings.access_token, phoneNumberId: settings.phone_number_id };
  const res = await sendWhatsAppText(creds, toMetaFormat(toPhone), "✅ Test GestionPro — la connexion WhatsApp fonctionne !");
  return res.ok ? { success: true } : { success: false, error: res.error };
}

// ── Médias produit (photos/vidéos preuve) ────────────────────────────────────
export async function listProductWhatsAppMedia(productId: string) {
  await requireRole([...MANAGER]);
  const { data } = await supabaseAdmin
    .from("product_whatsapp_media")
    .select("id, media_url, media_type, storage_path, display_order")
    .eq("product_id", productId)
    .order("display_order");
  return data ?? [];
}

export async function addProductWhatsAppMedia(productId: string, formData: FormData): Promise<{ success: boolean; error?: string }> {
  await requireRole([...MANAGER]);

  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return { success: false, error: "Fichier requis." };

  const isVideo = file.type.startsWith("video/");
  const ext = file.name.split(".").pop() || (isVideo ? "mp4" : "jpg");
  const path = `whatsapp-media/${productId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const { error: uploadError } = await supabaseAdmin.storage
    .from("whatsapp-media")
    .upload(path, buffer, { contentType: file.type, upsert: false, cacheControl: "31536000" });
  if (uploadError) {
    return { success: false, error: `Échec upload: ${uploadError.message}` };
  }
  const { data: urlData } = supabaseAdmin.storage.from("whatsapp-media").getPublicUrl(path);
  const publicUrl = urlData.publicUrl;

  const { error } = await supabaseAdmin.from("product_whatsapp_media").insert({
    product_id: productId, media_url: publicUrl, media_type: isVideo ? "video" : "image",
    storage_path: path,
  } as never);
  if (error) { await supabaseAdmin.storage.from("whatsapp-media").remove([path]); return { success: false, error: error.message }; }

  revalidatePath(`/admin/products/${productId}`);
  return { success: true };
}

export async function deleteProductWhatsAppMedia(id: string, storagePath: string | null): Promise<{ success: boolean; error?: string }> {
  await requireRole([...MANAGER]);
  if (storagePath) await supabaseAdmin.storage.from("whatsapp-media").remove([storagePath]);
  const { error } = await supabaseAdmin.from("product_whatsapp_media").delete().eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}
