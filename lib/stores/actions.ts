"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/session";
import { type StoreConfig } from "./config";

/** Enregistre la liste complète des boutiques (app_settings.stores). Aucun secret ici : le token CAPI reste côté serveur. */
export async function saveStores(json: string): Promise<{ success: boolean; error?: string }> {
  await requireRole(["super_admin", "admin"]);
  let list: Partial<StoreConfig>[];
  try { list = JSON.parse(json); } catch { return { success: false, error: "JSON invalide" }; }
  if (!Array.isArray(list) || list.length === 0) return { success: false, error: "Au moins une boutique" };
  const seen = new Set<string>();
  for (const s of list) {
    if (!s.slug || !/^[a-z0-9-]{2,30}$/.test(s.slug)) return { success: false, error: `Slug invalide : ${s.slug ?? ""}` };
    if (seen.has(s.slug)) return { success: false, error: `Slug en double : ${s.slug}` };
    seen.add(s.slug);
  }
  const { error } = await supabaseAdmin.from("app_settings").upsert(
    { key: "stores", value: list, category: "stores", label: "Boutiques marques" } as never, { onConflict: "key" });
  if (error) return { success: false, error: error.message };
  revalidatePath("/admin/stores");
  return { success: true };
}
