/**
 * lib/meta/conversions-api.ts
 * Envoie l'événement "Purchase" à Meta côté SERVEUR, au vrai moment de
 * conversion (commande marquée payée) — pas au moment de la commande.
 * Réutilise le token déjà stocké pour le sync Meta Ads (ad_platform_settings).
 */
import crypto from "crypto";
import { toInternationalMorocco } from "@/lib/delivery/phone-utils";

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

/** Meta exige: minuscule, sans accents, sans espaces/ponctuation, alphabet romain */
function normalizeForMeta(value: string): string {
  return value
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // strip accents (é→e, etc.)
    .toLowerCase()
    .replace(/[^a-z]/g, ""); // garde uniquement les lettres
}

export interface PurchaseEventInput {
  pixelId: string;
  accessToken: string;
  value: number;
  currency: string;
  phone: string;          // sera hashé (SHA-256), jamais envoyé en clair
  city: string;
  fullName?: string;      // prénom + nom — améliore le score de matching Meta
  country?: string;       // défaut "ma"
  fbp?: string | null;
  fbc?: string | null;
  clientIp?: string | null;
  clientUserAgent?: string | null;
  eventId: string;        // = order id, pour dédupliquer si rejoué
  eventTime?: number;     // secondes UNIX (défaut : maintenant) — Meta refuse > 7 jours
  eventName?: "Purchase" | "Lead" | "OrderConfirmed";
  actionSource?: "website" | "other" | "chat";
  contentIds?: string[];
}

export async function sendMetaPurchaseEvent(input: PurchaseEventInput): Promise<{ ok: boolean; error?: string }> {
  const url = `https://graph.facebook.com/v21.0/${input.pixelId}/events?access_token=${encodeURIComponent(input.accessToken)}`;

  const userData: Record<string, unknown> = {
    ph: [sha256(toInternationalMorocco(input.phone).replace("+", ""))],
    ct: [sha256(normalizeForMeta(input.city))],
    country: [sha256(input.country ?? "ma")],
    // Identifiant client STABLE = téléphone haché (même client = même ID sur toutes ses commandes) → meilleure correspondance Meta
    external_id: [sha256(toInternationalMorocco(input.phone).replace("+", ""))],
  };
  if (input.fullName?.trim()) {
    const parts = input.fullName.trim().split(/\s+/);
    userData.fn = [sha256(normalizeForMeta(parts[0]))];
    if (parts.length > 1) userData.ln = [sha256(normalizeForMeta(parts.slice(1).join(" ")))];
  }
  if (input.fbp) userData.fbp = input.fbp;
  if (input.fbc) userData.fbc = input.fbc;
  if (input.clientIp) userData.client_ip_address = input.clientIp;
  if (input.clientUserAgent) userData.client_user_agent = input.clientUserAgent;

  const body = {
    data: [{
      event_name: input.eventName ?? "Purchase",
      event_time: input.eventTime ?? Math.floor(Date.now() / 1000),
      event_id: input.eventId, // dédup avec un éventuel pixel navigateur qui aurait aussi tracké
      action_source: input.actionSource ?? "website",
      user_data: userData,
      custom_data: { value: input.value, currency: input.currency, ...(input.contentIds?.length ? { content_ids: input.contentIds, content_type: "product" } : {}) },
    }],
  };

  const ev = input.eventName ?? "Purchase";
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    const err = `réseau : ${e instanceof Error ? e.message : String(e)}`;
    await logCapiError({ pixelId: input.pixelId, event: ev, eventId: input.eventId, error: err });
    return { ok: false, error: err };
  }

  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    const msg = (json as { error?: { message?: string } })?.error?.message ?? res.statusText;
    await logCapiError({ pixelId: input.pixelId, event: ev, eventId: input.eventId, error: `${res.status}: ${msg}` });
    return { ok: false, error: `Meta Conversions API ${res.status}: ${msg}` };
  }
  return { ok: true };
}

/** Garde les 50 dernières erreurs d'envoi (visibles dans Profit Controller → Santé pixel). Ne jette jamais. */
async function logCapiError(e: { pixelId: string; event: string; eventId: string; error: string }) {
  try {
    const { supabaseAdmin } = await import("@/lib/supabase/admin");
    const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", "capi_errors").maybeSingle();
    const raw = (data as { value?: unknown } | null)?.value;
    const cur = (typeof raw === "string" ? JSON.parse(raw) : raw) as unknown[] | undefined;
    const list = Array.isArray(cur) ? cur : [];
    list.unshift({ at: new Date().toISOString(), ...e, error: e.error.slice(0, 200) });
    await supabaseAdmin.from("app_settings").upsert(
      { key: "capi_errors", value: JSON.stringify(list.slice(0, 50)), category: "ads", label: "Erreurs Conversions API Meta (50 dernières)" } as never,
      { onConflict: "key" },
    );
  } catch { /* le log ne doit jamais bloquer */ }
}

export { sha256 as sha256Meta, normalizeForMeta };
