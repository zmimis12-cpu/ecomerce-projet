/**
 * Réponse automatique aux commentaires FB + Instagram des posts utilisés en pub.
 * - Réponse publique courte en arabe (sans lien → pas de signal spam)
 * - Message privé (private reply) avec le lien de la LP du produit de la pub + prix
 * Réglages : app_settings `comment_autoreply` (admin /admin/marketing/commentaires)
 * Posts suivis : app_settings `comment_autoreply_posts` (rafraîchi toutes les 6 h depuis les pubs ACTIVE)
 * État     : app_settings `comment_autoreply_state` (commentaires déjà traités + journal)
 * Tourne dans le cron /api/cron/sync (toutes les 15 min). Rien n'est envoyé si `enabled` = false.
 */
import { supabaseAdmin as sbTyped } from "@/lib/supabase/admin";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const supabaseAdmin = sbTyped as any;

const G = "https://graph.facebook.com/v21.0/";

export type AutoReplyCfg = {
  enabled: boolean;
  fb: boolean;
  ig: boolean;
  dm: boolean;
  publicText: string;
  dmText: string;
  maxPerRun: number;
  /** Ignorer les commentaires plus vieux que N heures */
  maxAgeH: number;
  /** Les commentaires créés avant cette date ne sont jamais traités (évite de répondre à l'historique) */
  since?: string;
};
export const AUTOREPLY_DEFAULT: AutoReplyCfg = {
  enabled: false, fb: true, ig: true, dm: true, maxPerRun: 30, maxAgeH: 48,
  publicText: "مرحبا {name} 👋 صيفطنا ليك الرابط والثمن فالرسائل 📩",
  dmText: "مرحبا 👋 شكرا على الاهتمام ديالك بـ {produit}!\n💰 الثمن: {prix} درهم\n💵 الدفع عند الاستلام · 🚚 التوصيل لجميع المدن\nاطلب من هنا 👇\n{lien}",
};

type PostInfo = { ig?: string; link: string; produit: string; prix: string };
type Posts = { at: string; pageId: string; igId?: string; igUser?: string; posts: Record<string, PostInfo> };
type LogRow = { t: string; net: "fb" | "ig"; id: string; who: string; msg: string; pub: string; dm: string };
type State = { done: Record<string, number>; log: LogRow[] };

async function setting<T>(key: string): Promise<T | null> {
  const { data } = await supabaseAdmin.from("app_settings").select("value").eq("key", key).maybeSingle();
  let v = data?.value as unknown;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { /* texte brut */ } }
  return (v as T) ?? null;
}
async function save(key: string, value: unknown, label: string) {
  await supabaseAdmin.from("app_settings").upsert({ key, value: JSON.stringify(value), category: "marketing", label }, { onConflict: "key" });
}
export async function loadAutoReplyCfg(): Promise<AutoReplyCfg> {
  return { ...AUTOREPLY_DEFAULT, ...((await setting<Partial<AutoReplyCfg>>("comment_autoreply")) ?? {}) };
}
async function gj(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  return r.json().catch(() => ({}));
}

/** Posts des pubs ACTIVE (tous les comptes Meta) → lien LP du produit + prix. */
export async function refreshPosts(sysToken: string, pageId: string, pageToken: string): Promise<Posts> {
  const accounts = ((await setting<{ adAccountId?: string; token?: string; isActive?: boolean }[]>("meta_accounts")) ?? [])
    .filter((a) => a.isActive !== false);
  const posts: Record<string, PostInfo> = {};
  const lpCache = new Map<string, { produit: string; prix: string }>();
  for (const a of accounts) {
    const act = String(a.adAccountId ?? "").replace(/^act_/, "");
    if (!act) continue;
    const filt = encodeURIComponent(JSON.stringify([{ field: "effective_status", operator: "IN", value: ["ACTIVE"] }]));
    const r = await gj(`${G}act_${act}/ads?fields=creative{effective_object_story_id,effective_instagram_media_id,url_tags}&filtering=${filt}&limit=200&access_token=${a.token || sysToken}`);
    for (const ad of (r.data ?? []) as { creative?: { effective_object_story_id?: string; effective_instagram_media_id?: string; url_tags?: string } }[]) {
      const pid = ad.creative?.effective_object_story_id;
      if (!pid || !pid.startsWith(pageId + "_") || posts[pid]) continue;
      const p = await gj(`${G}${pid}?fields=call_to_action&access_token=${pageToken}`);
      const raw: string = p?.call_to_action?.value?.link ?? "";
      const m = raw.match(/\/lp\/([\w-]+)/);
      if (!m) continue;
      const slug = m[1];
      if (!lpCache.has(slug)) {
        const { data: lp } = await supabaseAdmin.from("landing_pages").select("offers, products(name, sale_price_mad)").eq("slug", slug).maybeSingle();
        const offers = (lp?.offers ?? []) as { price?: number; qty?: number }[];
        const prix = offers[0]?.price ?? lp?.products?.sale_price_mad ?? "";
        lpCache.set(slug, { produit: lp?.products?.name ?? "", prix: prix ? String(prix) : "" });
      }
      const cr = (ad.creative?.url_tags ?? "").match(/cr=(\w+)/)?.[1] ?? raw.match(/cr=(\w+)/)?.[1];
      const base = process.env.NEXT_PUBLIC_APP_URL || "https://www.hajtek.ma";
      const link = `${base.replace(/\/$/, "")}/lp/${slug}?${cr ? `cr=${cr}&` : ""}utm_source=fb_comment`;
      posts[pid] = { ig: ad.creative?.effective_instagram_media_id, link, ...lpCache.get(slug)! };
    }
  }
  return { at: new Date().toISOString(), pageId, posts };
}

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "").replace(/ {2,}/g, " ").trim();
/** Commentaire = seulement des mentions (@ami) → on ne répond pas en privé. */
const onlyMentions = (s: string) => s.replace(/@[\w.]+/g, "").replace(/[\s\p{P}]/gu, "") === "" && /@/.test(s);

export async function runCommentAutoReply() {
  const cfg = await loadAutoReplyCfg();
  if (!cfg.enabled) return { ok: true, enabled: false };
  const tok = await setting<{ token?: string } | string>("meta_launch_token");
  const sysToken = typeof tok === "string" ? tok : tok?.token;
  if (!sysToken) return { ok: false, error: "meta_launch_token manquant" };
  const pageId = "1165019800018717";
  const pg = await gj(`${G}${pageId}?fields=access_token,instagram_business_account{id,username}&access_token=${sysToken}`);
  const pageToken: string = pg.access_token;
  if (!pageToken) return { ok: false, error: "token de page indisponible", detail: pg.error?.message };

  let cache = await setting<Posts>("comment_autoreply_posts");
  if (!cache || Date.now() - new Date(cache.at).getTime() > 6 * 3600_000) {
    cache = await refreshPosts(sysToken, pageId, pageToken);
    cache.igId = pg.instagram_business_account?.id; cache.igUser = pg.instagram_business_account?.username;
    await save("comment_autoreply_posts", cache, "Réponse auto commentaires — posts suivis");
  }
  const state = (await setting<State>("comment_autoreply_state")) ?? { done: {}, log: [] };
  const minT = Math.max(Date.now() - cfg.maxAgeH * 3600_000, cfg.since ? new Date(cfg.since).getTime() : 0);
  let sent = 0; const errors: string[] = [];

  const reply = async (net: "fb" | "ig", cid: string, who: string, msg: string, info: PostInfo) => {
    const vars = { name: net === "fb" ? who.split(" ")[0] : "", produit: info.produit, prix: info.prix, lien: info.link };
    const pubText = fill(cfg.publicText, vars);
    const pub = await gj(`${G}${cid}/${net === "fb" ? "comments" : "replies"}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: pubText, access_token: pageToken }) });
    let dmRes: { error?: { message?: string } } = {};
    if (cfg.dm && !onlyMentions(msg)) {
      dmRes = await gj(`${G}${pageId}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: { comment_id: cid }, message: { text: fill(cfg.dmText, vars) }, access_token: pageToken }) });
    }
    state.done[cid] = Date.now();
    state.log.unshift({ t: new Date().toISOString(), net, id: cid, who, msg: msg.slice(0, 120),
      pub: pub?.error ? `❌ ${pub.error.message}` : "✅", dm: !cfg.dm || onlyMentions(msg) ? "—" : dmRes?.error ? `❌ ${dmRes.error.message}` : "✅" });
    if (pub?.error) errors.push(`${net} ${cid}: ${pub.error.message}`);
    sent++;
  };

  for (const [pid, info] of Object.entries(cache.posts)) {
    if (sent >= cfg.maxPerRun) break;
    if (cfg.fb) {
      const r = await gj(`${G}${pid}/comments?fields=id,from{id,name},message,created_time&order=reverse_chronological&limit=25&access_token=${pageToken}`);
      if (r.error) errors.push(`fb ${pid}: ${r.error.message}`);
      for (const c of (r.data ?? []) as { id: string; from?: { id: string; name: string }; message?: string; created_time: string }[]) {
        if (sent >= cfg.maxPerRun) break;
        if (state.done[c.id] || c.from?.id === pageId || new Date(c.created_time).getTime() < minT) continue;
        await reply("fb", c.id, c.from?.name ?? "", c.message ?? "", info);
      }
    }
    if (cfg.ig && info.ig) {
      const r = await gj(`${G}${info.ig}/comments?fields=id,username,text,timestamp&limit=25&access_token=${pageToken}`);
      if (r.error) errors.push(`ig ${info.ig}: ${r.error.message}`);
      for (const c of (r.data ?? []) as { id: string; username?: string; text?: string; timestamp: string }[]) {
        if (sent >= cfg.maxPerRun) break;
        if (state.done[c.id] || (cache.igUser && c.username === cache.igUser) || new Date(c.timestamp).getTime() < minT) continue;
        await reply("ig", c.id, c.username ?? "", c.text ?? "", info);
      }
    }
  }
  // garder l'état léger
  const keep = Date.now() - 30 * 86400_000;
  for (const [k, v] of Object.entries(state.done)) if (v < keep) delete state.done[k];
  state.log = state.log.slice(0, 200);
  if (sent) await save("comment_autoreply_state", state, "Réponse auto commentaires — état");
  return { ok: true, posts: Object.keys(cache.posts).length, sent, errors: errors.slice(0, 5) };
}
