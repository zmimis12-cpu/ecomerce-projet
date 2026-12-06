"use server";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { loadAutoReplyCfg } from "./comment-autoreply";

export async function saveAutoReply(formData: FormData) {
  await requireRole(["super_admin", "admin", "manager"]);
  const old = await loadAutoReplyCfg();
  const enabled = formData.get("enabled") === "on";
  const next = {
    ...old,
    enabled,
    fb: formData.get("fb") === "on",
    ig: formData.get("ig") === "on",
    dm: formData.get("dm") === "on",
    publicText: String(formData.get("publicText") ?? old.publicText).slice(0, 500),
    dmText: String(formData.get("dmText") ?? old.dmText).slice(0, 1000),
    inbox: formData.get("inbox") === "on",
    negWords: String(formData.get("negWords") ?? old.negWords).slice(0, 2000),
    negText: String(formData.get("negText") ?? old.negText).slice(0, 800),
    inboxText: String(formData.get("inboxText") ?? old.inboxText).slice(0, 1500),
    maxPerRun: Math.min(100, Math.max(1, Number(formData.get("maxPerRun")) || old.maxPerRun)),
    maxAgeH: Math.min(168, Math.max(1, Number(formData.get("maxAgeH")) || old.maxAgeH)),
    // à l'activation : on ne répond qu'aux commentaires arrivés APRÈS (pas l'historique)
    since: enabled && !old.enabled ? new Date().toISOString() : old.since,
  };
  await supabaseAdmin.from("app_settings").upsert(
    { key: "comment_autoreply", value: JSON.stringify(next), category: "marketing", label: "Réponse auto commentaires" } as never, { onConflict: "key" });
  revalidatePath("/admin/ads/commentaires");
}

/** Remplace le token système Meta (meta_launch_token.token) — jamais affiché, seulement les 4 derniers caractères. */
export async function saveMetaLaunchToken(formData: FormData) {
  await requireRole(["super_admin", "admin"]);
  const t = String(formData.get("token") ?? "").trim();
  if (!/^EAA[\w]+$/.test(t)) return;
  const chk = await fetch(`https://graph.facebook.com/v21.0/debug_token?input_token=${t}&access_token=${t}`).then((r) => r.json()).catch(() => null);
  if (!chk?.data?.is_valid) return;
  const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", "meta_launch_token").maybeSingle();
  let v = (data as { value?: unknown } | null)?.value as Record<string, unknown> | string | null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { v = {}; } }
  const next = { ...((v as Record<string, unknown>) ?? {}), token: t, updated_at: new Date().toISOString(), scopes: chk.data.scopes ?? [] };
  await supabaseAdmin.from("app_settings").upsert(
    { key: "meta_launch_token", value: JSON.stringify(next), category: "ads", label: "Token Meta système (deals)" } as never, { onConflict: "key" });
  revalidatePath("/admin/ads/commentaires");
}
