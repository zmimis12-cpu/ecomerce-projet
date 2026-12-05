/** Réglages anti-doublon (même client, même produit) — app_settings « dup_order_rules », modifiables dans l'admin. */
import { supabaseAdmin } from "@/lib/supabase/admin";

export type DupRules = { enabled: boolean; days: number; pageCheck: boolean };
export const DUP_DEFAULT: DupRules = { enabled: true, days: 15, pageCheck: true };
/** Commandes « vivantes » : ni annulées / refusées / retournées, ni déjà livrées (un client livré qui recommande = vrai achat). */
export const DUP_DEAD = '("cancelled","returned","refused","refused_delivery","delivered","paid","exchanged")';

export async function loadDupRules(): Promise<DupRules> {
  const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", "dup_order_rules").maybeSingle();
  try {
    const raw = (data as { value?: unknown } | null)?.value;
    const v = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<DupRules> | null;
    return { ...DUP_DEFAULT, ...(v ?? {}), days: Math.min(60, Math.max(1, Number(v?.days ?? DUP_DEFAULT.days) || DUP_DEFAULT.days)) };
  } catch { return DUP_DEFAULT; }
}

/** Nom comparable : minuscules, espaces simples ; seulement s'il a ≥ 2 mots (sinon trop de faux doublons). */
export function dupName(s: string): string | null {
  const n = String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  return n.split(" ").length >= 2 && n.length >= 6 ? n : null;
}
