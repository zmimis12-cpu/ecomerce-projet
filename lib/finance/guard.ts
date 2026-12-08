/**
 * lib/finance/guard.ts — GARDE GLOBALE (cron 15 min) : consolide les 9 comptes Meta (+ dépenses non attribuées).
 * LECTURE SEULE côté Meta (GET) : n'arrête, ne modifie et ne duplique AUCUNE campagne. Il calcule, écrit l'état
 * dans app_settings `global_guard_state` et lève des alertes. Toute pause reste décidée par Zack.
 *
 * Distinctions (08/12) : plafond journalier ≠ budget rentable. Budget rentable = commandes × CPL cible.
 */
import { supabaseAdmin as sbTyped } from "@/lib/supabase/admin";
import { getProfitController } from "./controller";
import { r2, riskAllowance } from "./engine";
import { activeTikTokAccounts, tiktokToMad, TIKTOK_API } from "@/lib/ads/tiktok-accounts";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = sbTyped as any;
const G = "https://graph.facebook.com/v21.0/";

async function setting<T>(key: string): Promise<T | null> {
  const { data } = await sb.from("app_settings").select("value").eq("key", key).maybeSingle();
  let v = data?.value as unknown;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { /* texte brut */ } }
  return (v as T) ?? null;
}

export interface GuardState {
  at: string;
  spendToday: number; spendWindow: number; windowDays: number;
  targetBudget: number; breakEvenBudget: number; overTarget: number;
  netToday: number; lossToday: number; riskAllowance: number | null; testsRoom: number; testWaveSpent: number;
  engagedDaily: number; engagedRemainingToday: number; maxPotentialLoss: number;
  profitableBudgetToday: number | null; dailyBudgetCap: number;
  accounts: { account: string; label: string; spendToday: number; activeCampaigns: number; engaged: number; ok: boolean; error?: string; source?: "meta" | "tiktok" | "google" }[];
  /** true si une source (compte Meta, TikTok, Google) n'a pas pu être lue en direct → aucun budget recommandé */
  incomplete: boolean; incompleteReasons: string[];
  recommendation: string;
  unattributedSpend: number; accountsRead: number; accountsTotal: number;
  alerts: { level: "rouge" | "orange"; text: string }[];
  activeCampaigns: { account: string; id: string; name: string; budgetMad: number; kind: "CBO" | "ABO" }[];
}


/** Sources hors Meta : TikTok (ad groups ENABLE) + Google Ads (campagnes ENABLED). Lecture seule. */
async function readOtherSources(fx: number, spendBy: Map<string, number>, prev: GuardState | null) {
  const rows: GuardState["accounts"] = [];
  const active: GuardState["activeCampaigns"] = [];
  const stale = (label: string, id: string, src: "tiktok" | "google", err: string) => {
    rows.push({ account: id, label, spendToday: r2(spendBy.get(src) ?? 0), activeCampaigns: 0, engaged: 0, ok: false, error: err, source: src });
  };
  // TikTok
  try {
    const accs = await activeTikTokAccounts();
    if (!accs.length) rows.push({ account: "tiktok", label: "TikTok (aucun compte actif)", spendToday: r2(spendBy.get("tiktok") ?? 0), activeCampaigns: 0, engaged: 0, ok: true, source: "tiktok" });
    for (const a of accs) {
      const label = `TikTok ${a.label}`;
      try {
        const toMad = await tiktokToMad(a);
        const get = async (path: string, extra: Record<string, string>) => {
          const u = new URL(`${TIKTOK_API}/${path}/`); u.searchParams.set("advertiser_id", a.advertiserId); u.searchParams.set("page_size", "200");
          for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
          const j = await fetch(u.toString(), { headers: { "Access-Token": a.token }, cache: "no-store" }).then((r) => r.json());
          if (j.code !== 0) throw new Error(String(j.message ?? "erreur TikTok").slice(0, 100));
          return (j.data?.list ?? []) as Record<string, unknown>[];
        };
        const camps = await get("campaign/get", { fields: JSON.stringify(["campaign_id", "campaign_name", "operation_status", "budget", "budget_mode"]) });
        const ags = await get("adgroup/get", { fields: JSON.stringify(["adgroup_id", "adgroup_name", "campaign_id", "operation_status", "budget", "budget_mode"]) });
        const campOn = new Map(camps.filter((c) => c.operation_status === "ENABLE").map((c) => [String(c.campaign_id), c]));
        let engaged = 0, n = 0;
        for (const g of ags) {
          if (g.operation_status !== "ENABLE" || !campOn.has(String(g.campaign_id))) continue;
          const cb = Number(campOn.get(String(g.campaign_id))?.budget ?? 0);
          const b = Number(g.budget ?? 0) > 0 ? Number(g.budget) : cb; // budget d'ad group, sinon budget de campagne
          const mad = b * toMad; engaged += mad; n++;
          active.push({ account: label, id: String(g.adgroup_id), name: String(g.adgroup_name ?? g.adgroup_id), budgetMad: r2(mad), kind: "ABO" });
        }
        rows.push({ account: a.advertiserId, label, spendToday: r2(spendBy.get("tiktok") ?? 0), activeCampaigns: n, engaged: r2(engaged), ok: true, source: "tiktok" });
      } catch (e) { rows.push({ account: a.advertiserId, label, spendToday: r2(spendBy.get("tiktok") ?? 0), activeCampaigns: 0, engaged: 0, ok: false, error: e instanceof Error ? e.message.slice(0, 120) : "erreur TikTok", source: "tiktok" }); }
    }
  } catch (e) { stale("TikTok", "tiktok", "tiktok", e instanceof Error ? e.message.slice(0, 120) : "erreur TikTok"); }
  // Google Ads
  try {
    const c = await setting<{ client_id: string; client_secret: string; refresh_token: string; developer_token: string; api_version?: string; spend_customer_ids?: string[] }>("google_ads");
    if (c?.refresh_token && c.developer_token) {
      const tk = await fetch("https://oauth2.googleapis.com/token", { method: "POST", cache: "no-store", body: new URLSearchParams({ client_id: c.client_id, client_secret: c.client_secret, refresh_token: c.refresh_token, grant_type: "refresh_token" }) }).then((r) => r.json());
      if (!tk.access_token) throw new Error(`OAuth Google : ${tk.error_description ?? tk.error ?? "refusé"}`);
      for (const id of (c.spend_customer_ids?.length ? c.spend_customer_ids : ["7186317988"]).map((x) => String(x).replace(/\D/g, ""))) {
        const r = await fetch(`https://googleads.googleapis.com/${c.api_version ?? "v24"}/customers/${id}/googleAds:search`, {
          method: "POST", cache: "no-store",
          headers: { Authorization: `Bearer ${tk.access_token}`, "developer-token": c.developer_token, "login-customer-id": id, "Content-Type": "application/json" },
          body: JSON.stringify({ query: "SELECT customer.currency_code, campaign.id, campaign.name, campaign_budget.amount_micros FROM campaign WHERE campaign.status = 'ENABLED'" }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(`Google ${id} : ${j?.error?.message ?? r.status}`);
        let engaged = 0, n = 0;
        for (const row of (j.results ?? []) as { customer?: { currencyCode?: string }; campaign: { id: string; name: string }; campaignBudget?: { amountMicros?: string } }[]) {
          const mad = (Number(row.campaignBudget?.amountMicros ?? 0) / 1e6) * (row.customer?.currencyCode === "MAD" ? 1 : fx); engaged += mad; n++;
          active.push({ account: `Google ${id}`, id: String(row.campaign.id), name: row.campaign.name, budgetMad: r2(mad), kind: "CBO" });
        }
        rows.push({ account: id, label: `Google Ads ${id}`, spendToday: r2(spendBy.get("google") ?? 0), activeCampaigns: n, engaged: r2(engaged), ok: true, source: "google" });
      }
    }
  } catch (e) { stale("Google Ads", "google", "google", e instanceof Error ? e.message.slice(0, 120) : "erreur Google"); }
  void prev;
  return { rows, active };
}

/** Journal d'exécution (preuve que le cron de 15 min tourne) + envoi Telegram des NOUVELLES alertes si configuré. */
async function logRunAndNotify(state: GuardState) {
  const log = (await setting<{ at: string; read: string; incomplete: boolean; alerts: number; sent: number }[]>("global_guard_log")) ?? [];
  const sentKey = (await setting<{ day: string; keys: string[] }>("global_guard_sent")) ?? { day: "", keys: [] };
  const day = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
  const already = new Set(sentKey.day === day ? sentKey.keys : []);
  const fresh = state.alerts.filter((a) => !already.has(a.text.replace(/\d+/g, "#")));
  let sent = 0;
  const tg = await setting<{ botToken?: string; chatId?: string }>("alert_telegram");
  if (tg?.botToken && tg?.chatId && fresh.length) {
    const text = `🛡️ Garde HajtekZone\n${fresh.map((a) => (a.level === "rouge" ? "🔴 " : "🟠 ") + a.text).join("\n")}${state.incomplete ? "\n⚠️ Contrôle incomplet — aucun nouveau budget recommandé" : ""}`;
    try { const r = await fetch(`https://api.telegram.org/bot${tg.botToken}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: tg.chatId, text }) }); if (r.ok) { sent = fresh.length; fresh.forEach((a) => already.add(a.text.replace(/\d+/g, "#"))); } } catch { /* alerte non envoyée : visible dans l'admin */ }
  }
  log.unshift({ at: state.at, read: `${state.accountsRead}/${state.accountsTotal}`, incomplete: state.incomplete, alerts: state.alerts.length, sent });
  const up = (key: string, value: unknown, label: string) => sb.from("app_settings").upsert([{ key, value: JSON.stringify(value), category: "finance", label }], { onConflict: "key" });
  await up("global_guard_log", log.slice(0, 96), "Garde globale (journal 24 h)");
  await up("global_guard_sent", { day, keys: [...already] }, "Garde globale (alertes déjà envoyées)");
}

export async function runGlobalGuard(): Promise<GuardState> {
  const d = await getProfitController({ light: true });
  const cfg = d.cfg, g = d.global;
  const accounts = (await setting<{ adAccountId: string; label: string; token?: string; isActive?: boolean }[]>("meta_accounts")) ?? [];
  const tok = await setting<{ token?: string } | string>("meta_launch_token");
  const sys = typeof tok === "string" ? tok : tok?.token;
  const { data: fxRow } = await sb.from("ad_spend_detail").select("fx_rate").eq("platform", "meta").order("id", { ascending: false }).limit(1);
  const fx = Number(fxRow?.[0]?.fx_rate) || 10.15;

  const spendByAcc = new Map<string, number>();
  for (const l of d.campaigns) spendByAcc.set(l.account.replace(/^act_/, ""), (spendByAcc.get(l.account.replace(/^act_/, "")) ?? 0) + l.spendToday);

  const spendBy = new Map<string, number>();
  {
    const day = new Date(Date.now() + 3600_000).toISOString().slice(0, 10);
    const { data: o } = await sb.from("product_ad_spend").select("platform, spend_mad").neq("platform", "meta").eq("period_start", day);
    for (const x of (o ?? []) as { platform: string; spend_mad: number }[]) spendBy.set(x.platform, (spendBy.get(x.platform) ?? 0) + Number(x.spend_mad));
  }
  const prev = await getGuardState();
  const rows: GuardState["accounts"] = [];
  const active: GuardState["activeCampaigns"] = [];
  for (const a of accounts.filter((x) => x.isActive !== false)) {
    const label = a.label, id = a.adAccountId;
    let ok = false, error: string | undefined, engaged = 0, n = 0;
    for (const t of [sys, a.token].filter(Boolean) as string[]) {
      try {
        const cj = await fetch(`${G}act_${id}/campaigns?fields=id,name,daily_budget&effective_status=${encodeURIComponent('["ACTIVE"]')}&limit=200&access_token=${t}`, { cache: "no-store" }).then((r) => r.json());
        if (cj.error) { error = String(cj.error.message ?? "erreur").slice(0, 120); continue; }
        const sj = await fetch(`${G}act_${id}/adsets?fields=campaign_id,daily_budget&effective_status=${encodeURIComponent('["ACTIVE"]')}&limit=500&access_token=${t}`, { cache: "no-store" }).then((r) => r.json());
        if (sj.error) { error = String(sj.error.message ?? "erreur").slice(0, 120); continue; }
        const byCamp = new Map<string, number>();
        for (const s of sj.data ?? []) byCamp.set(s.campaign_id, (byCamp.get(s.campaign_id) ?? 0) + (Number(s.daily_budget) || 0) / 100);
        for (const c of cj.data ?? []) {
          const cbo = Number(c.daily_budget) / 100;
          const usd = cbo > 0 ? cbo : (byCamp.get(c.id) ?? 0);
          if (!(byCamp.has(c.id) || cbo > 0)) continue; // campagne « active » sans ad set actif : ne dépense rien
          engaged += usd * fx; n++;
          active.push({ account: label, id: c.id, name: c.name, budgetMad: r2(usd * fx), kind: cbo > 0 ? "CBO" : "ABO" });
        }
        ok = true; error = undefined; break;
      } catch (e) { error = e instanceof Error ? e.message.slice(0, 120) : "erreur réseau"; }
    }
    if (!ok && prev) {
      // Meta limite le débit : on garde la dernière valeur connue de ce compte (marquée périmée) plutôt que de sous-estimer le budget engagé
      const old = prev.accounts.find((x) => x.account === id);
      if (old && old.ok) { engaged = old.engaged; n = old.activeCampaigns; for (const c of prev.activeCampaigns.filter((c) => c.account === label)) active.push(c); error = `périmé (dernière lecture ${prev.at.slice(0, 16)}) — ${error ?? ""}`; }
    }
    rows.push({ account: id, label, spendToday: r2(spendByAcc.get(id) ?? 0), activeCampaigns: n, engaged: r2(engaged), ok, error, source: "meta" });
  }
  const oth = await readOtherSources(fx, spendBy, prev);
  rows.push(...oth.rows); active.push(...oth.active);

  const engagedDaily = r2(rows.reduce((t, r) => t + r.engaged, 0));
  const engagedRemaining = r2(Math.max(0, engagedDaily - g.spendToday));
  const ra = riskAllowance(cfg.maxLossPerDay, g.netToday);
  const unattributedSpend = r2(d.campaigns.filter((l) => !l.productId).reduce((t, l) => t + l.spend, 0));
  // Budget rentable du jour = commandes du jour × CPL cible (jamais le plafond de dépense)
  const profitableToday = r2(d.products.reduce((t, p) => t + (p.cplTarget != null && !p.lowData ? p.leadsToday * p.cplTarget : 0), 0));

  const alerts: GuardState["alerts"] = [];
  const failed = rows.filter((r) => !r.ok || /^périmé/.test(r.error ?? ""));
  const incomplete = failed.length > 0;
  const incompleteReasons = failed.map((f) => `${f.label} : ${f.error ?? "non lisible"}`);
  if (incomplete) alerts.push({ level: "rouge", text: `CONTRÔLE INCOMPLET — ${failed.length} source(s) non lues en direct : ${failed.map((f) => f.label).join(", ")}. Aucun nouveau budget recommandé.` });
  if (g.overTarget > 0) alerts.push({ level: "orange", text: `Dépassement du budget cible : ${Math.round(g.overTarget)} DH dépensés au-delà de (commandes × CPL cible)` });
  if (-g.netToday > cfg.maxLossPerDay) alerts.push({ level: "rouge", text: `Perte prévisionnelle du jour ${Math.round(-g.netToday)} DH > plafond ${cfg.maxLossPerDay} DH` });
  if (engagedRemaining > ra) alerts.push({ level: "rouge", text: `Budgets engagés restants aujourd'hui (${Math.round(engagedRemaining)} DH) > risque supplémentaire autorisé (${Math.round(ra)} DH) — proposer réduction/pause (validation requise)` });
  if (engagedDaily > cfg.dailyBudgetCap) alerts.push({ level: "orange", text: `Budgets journaliers actifs ${Math.round(engagedDaily)} DH > plafond global ${cfg.dailyBudgetCap} DH` });
  if (g.testingProducts > cfg.maxTestProducts) alerts.push({ level: "rouge", text: `${g.testingProducts} produits en test aujourd'hui (max ${cfg.maxTestProducts})` });
  if (g.testingAccounts > cfg.maxTestAccounts) alerts.push({ level: "rouge", text: `${g.testingAccounts} comptes de test actifs aujourd'hui (max ${cfg.maxTestAccounts})` });

  const state: GuardState = {
    at: new Date().toISOString(), spendToday: g.spendToday, spendWindow: g.adsTotal, windowDays: cfg.controllerDays,
    targetBudget: g.targetBudgetTotal, breakEvenBudget: g.breakEvenBudgetTotal, overTarget: g.overTarget,
    netToday: g.netToday, lossToday: r2(Math.max(0, -g.netToday)), riskAllowance: incomplete ? null : ra, testsRoom: incomplete ? 0 : g.testsRoom, testWaveSpent: g.testWaveSpent,
    engagedDaily, engagedRemainingToday: engagedRemaining, maxPotentialLoss: r2(g.potentialLossNow + engagedRemaining),
    profitableBudgetToday: incomplete ? null : profitableToday, incomplete, incompleteReasons,
    recommendation: incomplete ? "Contrôle incomplet — aucun nouveau budget recommandé" : "Contrôle complet (toutes les sources lues)", dailyBudgetCap: cfg.dailyBudgetCap, accounts: rows, unattributedSpend,
    accountsRead: rows.filter((r) => r.ok && !/^périmé/.test(r.error ?? "")).length, accountsTotal: rows.length, alerts, activeCampaigns: active,
  };
  await sb.from("app_settings").upsert([{ key: "global_guard_state", value: JSON.stringify(state), category: "finance", label: "Garde globale (état)" }], { onConflict: "key" });
  await logRunAndNotify(state).catch(() => undefined);
  return state;
}

export async function getGuardLog() { return (await setting<{ at: string; read: string; incomplete: boolean; alerts: number; sent: number }[]>("global_guard_log")) ?? []; }
export async function getGuardState(): Promise<GuardState | null> { return setting<GuardState>("global_guard_state"); }
