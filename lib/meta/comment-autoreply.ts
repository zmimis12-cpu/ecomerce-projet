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
  /** Réponse auto aux messages privés reçus (Messenger + Instagram Direct) */
  inbox: boolean;
  inboxText: string;
  /** Commentaire négatif (mots ci-dessous) → réponse publique positive, SANS message privé avec lien */
  negWords: string;
  negText: string;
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
  inbox: true,
  negWords: "حرام, نصب, نصاب, نصابة, شفار, شفارة, كذب, كذاب, كذابين, خايب, خايبة, ماشي مزيان, غالي, تقلب, مقلب, ماوصلنيش, ما وصلنيش, ماخدامش, ما خدامش, خاسر, تخسر, فايك, arnaque, escroc, escroquerie, voleur, faux, fake, nul, mauvais, cher",
  negText: "شكرا على التعليق ديالك 🙏 رأيك كيهمنا بزاف. عندنا الدفع عند الاستلام وتقدر تشوف المنتج قبل ما تخلص ✅ إلا عندك شي سؤال ولا ملاحظة صيفط لينا ميساج وغادي نجاوبوك بكل فرح 😊",
  inboxText: "مرحبا بيك فـ Hajtek Zone 👋\n💵 الدفع عند الاستلام · 🚚 التوصيل لجميع المدن\nاختار المنتج وطلب من هنا 👇\n{liens}\nإلا عندك شي سؤال كتب لينا هنا وغادي نجاوبوك فأقرب وقت 🙏",
};

type PostInfo = { ig?: string; link: string; produit: string; prix: string };
type Posts = { at: string; pageId: string; igId?: string; igUser?: string; posts: Record<string, PostInfo> };
type LogRow = { t: string; net: "fb" | "ig"; id: string; who: string; msg: string; pub: string; dm: string };
type State = { done: Record<string, number>; log: LogRow[]; conv?: Record<string, number> };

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
  // Verrou : 2 passages en même temps = 2 réponses au même commentaire
  const lock = await setting<{ until?: number }>("comment_autoreply_lock");
  if ((lock?.until ?? 0) > Date.now()) return { ok: true, skipped: "déjà en cours" };
  await save("comment_autoreply_lock", { until: Date.now() + 4 * 60_000 }, "Réponse auto commentaires — verrou");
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

  const negList = cfg.negWords.split(/[,،\n]/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const isNeg = (m: string) => { const t = m.toLowerCase(); return negList.some((w) => t.includes(w)); };
  const reply = async (net: "fb" | "ig", cid: string, who: string, msg: string, info: PostInfo) => {
    const vars = { name: net === "fb" ? who.split(" ")[0] : "", produit: info.produit, prix: info.prix, lien: info.link };
    const neg = isNeg(msg);
    const pubText = fill(neg ? cfg.negText : cfg.publicText, vars);
    const pub = await gj(`${G}${cid}/${net === "fb" ? "comments" : "replies"}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: pubText, access_token: pageToken }) });
    let dmRes: { error?: { message?: string } } = {};
    if (cfg.dm && !neg && !onlyMentions(msg)) {
      dmRes = await gj(`${G}${pageId}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: { comment_id: cid }, message: { text: fill(cfg.dmText, vars) }, access_token: pageToken }) });
    }
    state.done[cid] = Date.now();
    state.log.unshift({ t: new Date().toISOString(), net, id: cid, who, msg: msg.slice(0, 120),
      pub: pub?.error ? `❌ ${pub.error.message}` : "✅", dm: neg ? "— (négatif)" : !cfg.dm || onlyMentions(msg) ? "—" : dmRes?.error ? `❌ ${dmRes.error.message}` : "✅" });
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
  // ── Messages privés reçus (Messenger + Instagram Direct) : 1 réponse auto par conversation / 7 j,
  //    seulement si la page n'a pas déjà écrit dans les dernières 24 h (on ne coupe pas une vraie discussion) ──
  if (cfg.inbox) {
    state.conv = state.conv ?? {};
    const prods = new Map<string, PostInfo>();
    for (const p of Object.values(cache.posts)) { const slug = p.link.match(/\/lp\/([\w-]+)/)?.[1]; if (slug && !prods.has(slug)) prods.set(slug, p); }
    const liens = [...prods.values()].map((p) => `• ${p.produit} — ${p.prix} درهم\n${p.link.replace(/cr=\w+&/, "").replace("fb_comment", "fb_inbox")}`).join("\n");
    const me = new Set([pageId, cache.igId ?? "17841475526156405"]);
    for (const platform of ["messenger", "instagram"] as const) {
      if ((platform === "messenger" && !cfg.fb) || (platform === "instagram" && !cfg.ig)) continue;
      const r = await gj(`${G}${pageId}/conversations?platform=${platform}&fields=updated_time,messages.limit(10){id,message,from,created_time}&limit=25&access_token=${pageToken}`);
      if (r.error) { errors.push(`${platform}: ${r.error.message}`); continue; }
      for (const c of (r.data ?? []) as { id: string; updated_time: string; messages?: { data: { id: string; message?: string; from?: { id: string; name?: string; username?: string }; created_time: string }[] } }[]) {
        if (sent >= cfg.maxPerRun) break;
        const msgs = c.messages?.data ?? [];
        const last = msgs[0];
        if (!last?.from || me.has(last.from.id) || new Date(last.created_time).getTime() < minT) continue;
        if (state.done[last.id]) continue;
        const uid = last.from.id;
        if ((state.conv[uid] ?? 0) > Date.now() - 7 * 86400_000) { state.done[last.id] = Date.now(); continue; }
        const pageRecent = msgs.some((m) => m.from && me.has(m.from.id) && new Date(m.created_time).getTime() > Date.now() - 24 * 3600_000);
        if (pageRecent) { state.done[last.id] = Date.now(); continue; }
        const res = await gj(`${G}${pageId}/messages`, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipient: { id: uid }, messaging_type: "RESPONSE", message: { text: fill(cfg.inboxText, { liens }) }, access_token: pageToken }) });
        state.done[last.id] = Date.now(); state.conv[uid] = Date.now();
        state.log.unshift({ t: new Date().toISOString(), net: platform === "messenger" ? "fb" : "ig", id: last.id, who: last.from.name ?? last.from.username ?? "",
          msg: `✉️ ${(last.message ?? "").slice(0, 110)}`, pub: "—", dm: res?.error ? `❌ ${res.error.message}` : "✅" });
        if (res?.error) errors.push(`${platform} ${uid}: ${res.error.message}`);
        sent++;
      }
    }
    for (const [k, v] of Object.entries(state.conv)) if (v < Date.now() - 30 * 86400_000) delete state.conv[k];
  }

  // garder l'état léger
  const keep = Date.now() - 30 * 86400_000;
  for (const [k, v] of Object.entries(state.done)) if (v < keep) delete state.done[k];
  state.log = state.log.slice(0, 200);
  if (sent) await save("comment_autoreply_state", state, "Réponse auto commentaires — état");
  await save("comment_autoreply_lock", { until: 0 }, "Réponse auto commentaires — verrou");
  return { ok: true, posts: Object.keys(cache.posts).length, sent, errors: errors.slice(0, 5) };
}
