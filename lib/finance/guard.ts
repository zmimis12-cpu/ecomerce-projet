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
  netToday: number; lossToday: number; riskAllowance: number; testsRoom: number; testWaveSpent: number;
  engagedDaily: number; engagedRemainingToday: number; maxPotentialLoss: number;
  profitableBudgetToday: number; dailyBudgetCap: number;
  accounts: { account: string; label: string; spendToday: number; activeCampaigns: number; engaged: number; ok: boolean; error?: string }[];
  unattributedSpend: number; accountsRead: number; accountsTotal: number;
  alerts: { level: "rouge" | "orange"; text: string }[];
  activeCampaigns: { account: string; id: string; name: string; budgetMad: number; kind: "CBO" | "ABO" }[];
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
    rows.push({ account: id, label, spendToday: r2(spendByAcc.get(id) ?? 0), activeCampaigns: n, engaged: r2(engaged), ok, error });
  }

  const engagedDaily = r2(rows.reduce((t, r) => t + r.engaged, 0));
  const engagedRemaining = r2(Math.max(0, engagedDaily - g.spendToday));
  const ra = riskAllowance(cfg.maxLossPerDay, g.netToday);
  const unattributedSpend = r2(d.campaigns.filter((l) => !l.productId).reduce((t, l) => t + l.spend, 0));
  // Budget rentable du jour = commandes du jour × CPL cible (jamais le plafond de dépense)
  const profitableToday = r2(d.products.reduce((t, p) => t + (p.cplTarget != null && !p.lowData ? p.leadsToday * p.cplTarget : 0), 0));

  const alerts: GuardState["alerts"] = [];
  const failed = rows.filter((r) => !r.ok);
  if (failed.length) alerts.push({ level: "orange", text: `${failed.length} compte(s) Meta non lisibles : ${failed.map((f) => f.label).join(", ")} — budgets engagés incomplets` });
  if (g.overTarget > 0) alerts.push({ level: "orange", text: `Dépassement du budget cible : ${Math.round(g.overTarget)} DH dépensés au-delà de (commandes × CPL cible)` });
  if (-g.netToday > cfg.maxLossPerDay) alerts.push({ level: "rouge", text: `Perte prévisionnelle du jour ${Math.round(-g.netToday)} DH > plafond ${cfg.maxLossPerDay} DH` });
  if (engagedRemaining > ra) alerts.push({ level: "rouge", text: `Budgets engagés restants aujourd'hui (${Math.round(engagedRemaining)} DH) > risque supplémentaire autorisé (${Math.round(ra)} DH) — proposer réduction/pause (validation requise)` });
  if (engagedDaily > cfg.dailyBudgetCap) alerts.push({ level: "orange", text: `Budgets journaliers actifs ${Math.round(engagedDaily)} DH > plafond global ${cfg.dailyBudgetCap} DH` });
  if (g.testingProducts > cfg.maxTestProducts) alerts.push({ level: "rouge", text: `${g.testingProducts} produits en test aujourd'hui (max ${cfg.maxTestProducts})` });
  if (g.testingAccounts > cfg.maxTestAccounts) alerts.push({ level: "rouge", text: `${g.testingAccounts} comptes de test actifs aujourd'hui (max ${cfg.maxTestAccounts})` });

  const state: GuardState = {
    at: new Date().toISOString(), spendToday: g.spendToday, spendWindow: g.adsTotal, windowDays: cfg.controllerDays,
    targetBudget: g.targetBudgetTotal, breakEvenBudget: g.breakEvenBudgetTotal, overTarget: g.overTarget,
    netToday: g.netToday, lossToday: r2(Math.max(0, -g.netToday)), riskAllowance: ra, testsRoom: g.testsRoom, testWaveSpent: g.testWaveSpent,
    engagedDaily, engagedRemainingToday: engagedRemaining, maxPotentialLoss: r2(g.potentialLossNow + engagedRemaining),
    profitableBudgetToday: profitableToday, dailyBudgetCap: cfg.dailyBudgetCap, accounts: rows, unattributedSpend,
    accountsRead: rows.filter((r) => r.ok).length, accountsTotal: rows.length, alerts, activeCampaigns: active,
  };
  await sb.from("app_settings").upsert([{ key: "global_guard_state", value: JSON.stringify(state), category: "finance", label: "Garde globale (état)" }], { onConflict: "key" });
  return state;
}

export async function getGuardState(): Promise<GuardState | null> { return setting<GuardState>("global_guard_state"); }
