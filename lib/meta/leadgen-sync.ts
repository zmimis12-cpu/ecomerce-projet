/**
 * Formulaire instantané Meta (lead ads) → commandes GestionPro.
 * Pour les clients avec pass réseaux sociaux (*6) qui ne peuvent pas ouvrir le site.
 * Réglage : app_settings `meta_leadgen_forms` = [{ formId, productId, lpSlug }]
 * État   : app_settings `meta_leadgen_state` = { [formId]: { last: ISO, done: string[] } }
 * Chaque lead passe par /api/public/orders (validation, faux numéros, liste noire, doublons)
 * sans pixel (le lead est déjà compté par Meta).
 */
import { supabaseAdmin as sbTyped } from "@/lib/supabase/admin";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const supabaseAdmin = sbTyped as any;

type FormCfg = { formId: string; productId: string; lpSlug: string };
type State = Record<string, { last?: string; done?: string[] }>;
type Lead = { id: string; created_time: string; ad_id?: string; campaign_id?: string; field_data?: { name: string; values: string[] }[] };

const G = "https://graph.facebook.com/v21.0/";

async function setting<T>(key: string): Promise<T | null> {
  const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", key).maybeSingle();
  let v = data?.value as unknown;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { /* texte brut */ } }
  return (v as T) ?? null;
}

export async function syncMetaLeadForms() {
  const forms = (await setting<FormCfg[]>("meta_leadgen_forms")) ?? [];
  if (!forms.length) return { ok: true, forms: 0 };
  const tok = await setting<{ token?: string } | string>("meta_launch_token");
  const sysToken = typeof tok === "string" ? tok : tok?.token;
  if (!sysToken) return { ok: false, error: "meta_launch_token manquant" };
  const state = (await setting<State>("meta_leadgen_state")) ?? {};
  const pageTokens = new Map<string, string>();
  const base = process.env.NEXT_PUBLIC_APP_URL || "https://www.hajtek.ma";
  const res: Record<string, unknown> = {};

  for (const f of forms) {
    try {
      const fr = await fetch(`${G}${f.formId}?fields=page_id&access_token=${sysToken}`).then((r) => r.json());
      const pageId = String(fr.page_id ?? "");
      if (!pageId) { res[f.formId] = fr.error?.message ?? "page inconnue"; continue; }
      if (!pageTokens.has(pageId)) {
        const pr = await fetch(`${G}${pageId}?fields=access_token&access_token=${sysToken}`).then((r) => r.json());
        if (pr.access_token) pageTokens.set(pageId, pr.access_token);
      }
      const pt = pageTokens.get(pageId) ?? sysToken;
      const st = state[f.formId] ?? {};
      const since = st.last ? Math.floor(new Date(st.last).getTime() / 1000) - 3600 : Math.floor(Date.now() / 1000) - 7 * 86400;
      const filtering = encodeURIComponent(JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]));
      const lr = await fetch(`${G}${f.formId}/leads?fields=id,created_time,ad_id,campaign_id,field_data&limit=100&filtering=${filtering}&access_token=${pt}`).then((r) => r.json());
      if (lr.error) { res[f.formId] = lr.error.message; continue; }
      const leads = ((lr.data ?? []) as Lead[]).sort((a, b) => a.created_time.localeCompare(b.created_time));
      const done = new Set(st.done ?? []);
      const { data: lp } = await supabaseAdmin.from("landing_pages").select("offers").eq("slug", f.lpSlug).maybeSingle();
      const offers = ((lp?.offers ?? []) as { id: string; qty: number; price: number }[]);
      let created = 0, rejected = 0;
      for (const l of leads) {
        if (done.has(l.id)) continue;
        const fd = Object.fromEntries((l.field_data ?? []).map((x) => [x.name, x.values?.[0] ?? ""]));
        const offreTxt = String(fd.offre ?? "");
        const qty = Math.max(1, Math.min(3, parseInt(offreTxt, 10) || 1));
        const offer = offers.find((o) => Number(o.qty) === qty);
        let creative_code: string | undefined;
        if (l.ad_id) {
          const { data: ca } = await supabaseAdmin.from("creative_ads").select("creative_id").eq("ad_id", l.ad_id).maybeSingle();
          if (ca?.creative_id) {
            const { data: cr } = await supabaseAdmin.from("creatives").select("code").eq("id", ca.creative_id).maybeSingle();
            creative_code = cr?.code ?? undefined;
          }
        }
        const r = await fetch(`${base}/api/public/orders`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-hz-internal": process.env.CRON_SECRET ?? "", "user-agent": "meta-leadform" },
          body: JSON.stringify({
            customer_name: fd.full_name ?? "", customer_phone: fd.phone_number ?? "", customer_city: fd.city ?? "",
            quantity: qty, offer_id: offer?.id ?? "", bundle_price: offer?.price ?? 0,
            product_id: f.productId, product_slug: f.lpSlug, creative_code,
            notes: `📋 Formulaire instantané Meta (*6) · ${offreTxt}`,
            tracking: { utm_source: "facebook_form", utm_campaign: l.campaign_id ?? "" },
          }),
        });
        if (r.ok) created++; else rejected++;
        if (r.status < 500) done.add(l.id); // 5xx → on réessaie au prochain passage
        if (!st.last || l.created_time > st.last) st.last = l.created_time;
      }
      st.done = [...done].slice(-500);
      state[f.formId] = st;
      res[f.formId] = { leads: leads.length, created, rejected };
    } catch (e) {
      res[f.formId] = e instanceof Error ? e.message : String(e);
    }
  }
  await supabaseAdmin.from("app_settings").upsert({ key: "meta_leadgen_state", value: state }, { onConflict: "key" });
  return { ok: true, ...res };
}
