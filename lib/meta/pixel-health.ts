/**
 * Santé des pixels Meta (lecture seule) : events reçus sur 24 h (navigateur vs serveur),
 * comparés aux commandes réelles, + dernières erreurs d'envoi Conversions API.
 */
import { supabaseAdmin } from "@/lib/supabase/admin";

export interface PixelHealth {
  pixelId: string; name: string | null; error?: string;
  perEvent: Record<string, number>;   // Lead, Purchase, PageView…
  browser: number; server: number;
}
export interface PixelHealthReport {
  at: string; orders24h: number; pixels: PixelHealth[];
  capiErrors: { at: string; pixelId: string; event: string; eventId: string; error: string }[];
  warnings: string[];
}

const PIXELS = ["2461844207638312", "2140645139813157"];

async function setting(key: string): Promise<unknown> {
  const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", key).maybeSingle();
  const v = (data as { value?: unknown } | null)?.value;
  if (typeof v === "string") { try { return JSON.parse(v); } catch { return v; } }
  return v;
}

export async function getPixelHealth(): Promise<PixelHealthReport> {
  const tokRaw = await setting("meta_launch_token");
  const token = typeof tokRaw === "object" && tokRaw ? (tokRaw as { token?: string }).token : undefined;
  const since = Math.floor(Date.now() / 1000) - 24 * 3600;
  const G = "https://graph.facebook.com/v21.0/";
  const warnings: string[] = [];

  const { count } = await supabaseAdmin.from("orders").select("id", { count: "exact", head: true })
    .gte("created_at", new Date(since * 1000).toISOString()).eq("is_duplicate", false);
  const orders24h = count ?? 0;

  const pixels: PixelHealth[] = [];
  for (const pixelId of PIXELS) {
    const h: PixelHealth = { pixelId, name: null, perEvent: {}, browser: 0, server: 0 };
    if (!token) { h.error = "token Meta introuvable"; pixels.push(h); continue; }
    try {
      const [ev, src, info] = await Promise.all([
        fetch(`${G}${pixelId}/stats?aggregation=event&start_time=${since}&access_token=${token}`).then((r) => r.json()),
        fetch(`${G}${pixelId}/stats?aggregation=event_source&start_time=${since}&access_token=${token}`).then((r) => r.json()),
        fetch(`${G}${pixelId}?fields=name&access_token=${token}`).then((r) => r.json()),
      ]);
      h.name = info?.name ?? null;
      for (const b of ev?.data ?? []) for (const d of b.data ?? []) h.perEvent[d.value] = (h.perEvent[d.value] ?? 0) + d.count;
      for (const b of src?.data ?? []) for (const d of b.data ?? []) {
        if (d.value === "BROWSER") h.browser += d.count; else if (d.value === "SERVER") h.server += d.count;
      }
      if (ev?.error) h.error = ev.error.message;
    } catch (e) { h.error = e instanceof Error ? e.message : String(e); }
    pixels.push(h);
  }

  const errs = (await setting("capi_errors")) as PixelHealthReport["capiErrors"] | undefined;
  const capiErrors = (Array.isArray(errs) ? errs : []).filter((e) => Date.parse(e.at) > since * 1000);

  for (const p of pixels) {
    if (p.error) { warnings.push(`Pixel ${p.pixelId} : lecture impossible (${p.error})`); continue; }
    const lead = p.perEvent["Lead"] ?? 0, pur = p.perEvent["Purchase"] ?? 0;
    if (orders24h >= 5 && lead === 0) warnings.push(`Pixel ${p.pixelId} : 0 Lead reçu en 24 h alors qu'il y a ${orders24h} commandes`);
    if (orders24h >= 5 && pur === 0) warnings.push(`Pixel ${p.pixelId} : 0 Purchase reçu en 24 h`);
    if (orders24h >= 5 && p.server === 0) warnings.push(`Pixel ${p.pixelId} : aucun event SERVEUR (Conversions API) en 24 h`);
  }
  if (capiErrors.length) warnings.push(`${capiErrors.length} erreur(s) d'envoi Conversions API en 24 h`);
  return { at: new Date().toISOString(), orders24h, pixels, capiErrors, warnings };
}
