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
    maxPerRun: Math.min(100, Math.max(1, Number(formData.get("maxPerRun")) || old.maxPerRun)),
    maxAgeH: Math.min(168, Math.max(1, Number(formData.get("maxAgeH")) || old.maxAgeH)),
    // à l'activation : on ne répond qu'aux commentaires arrivés APRÈS (pas l'historique)
    since: enabled && !old.enabled ? new Date().toISOString() : old.since,
  };
  await supabaseAdmin.from("app_settings").upsert(
    { key: "comment_autoreply", value: JSON.stringify(next), category: "marketing", label: "Réponse auto commentaires" } as never, { onConflict: "key" });
  revalidatePath("/admin/ads/commentaires");
}
