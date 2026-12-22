#!/usr/bin/env node
/**
 * Suivi du test « confirmation de nuit » — LECTURE SEULE (aucune écriture, aucune pub touchée).
 * Usage : node scripts/night-test-report.mjs [--from 2026-12-23] [--to 2026-12-30] [--product Sécateur]
 * Clé : SUPABASE_SERVICE_ROLE_KEY + NEXT_PUBLIC_SUPABASE_URL (env ou env.env).
 * Créneaux (heure du Maroc, UTC+1) : 09h–21h · 21h–00h · 00h–09h.
 * Mesures par créneau et par produit : délai du 1er appel (médiane), taux de confirmation,
 * taux de livraison (livrées ÷ colis terminés), livrées par commande, marge avant pub par commande.
 * La pub n'est pas ventilée par créneau (Meta ne la donne pas par heure de commande).
 * Bilan provisoire tant que < 30 commandes par créneau ou colis non clôturés.
 */
import fs from "node:fs";

const env = { ...process.env };
try {
  for (const l of fs.readFileSync(new URL("../env.env", import.meta.url), "utf8").split("\n")) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}
const URL_ = (env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/^.*(https?:\/\/)/, "$1").replace(/\/+$/, ""), KEY = env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !KEY) { console.error("Clés Supabase manquantes."); process.exit(1); }
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const today = new Date().toISOString().slice(0, 10);
const from = arg("from", "2026-12-23"), to = arg("to", today), onlyProduct = arg("product", "");

async function all(path) {
  const out = [];
  for (let o = 0; ; o += 1000) {
    const r = await fetch(`${URL_}/rest/v1/${path}&limit=1000&offset=${o}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const b = await r.json(); out.push(...b); if (b.length < 1000) return out;
  }
}
const slotOf = (iso) => {
  const h = (new Date(iso).getUTCHours() + 1) % 24; // Maroc = UTC+1
  return h >= 9 && h < 21 ? "09h–21h" : h >= 21 ? "21h–00h" : "00h–09h";
};
const DELIVERED = new Set(["delivered", "paid", "exchanged"]);
const TERMINAL = new Set([...DELIVERED, "returned", "refused_delivery"]);
const NOT_CONF = new Set(["new", "no_answer", "cancelled", "refused"]);
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);

const [orders, items, prods, calls] = await Promise.all([
  all(`orders?select=id,created_at,status,total_amount_mad,actual_delivery_cost,expected_delivery_cost,editor_earning_mad&is_duplicate=eq.false&created_at=gte.${from}T00:00:00Z&created_at=lt.${to}T23:59:59Z`),
  all(`order_items?select=order_id,product_id,product_name,quantity`),
  all(`products?select=id,name,purchase_price_mad,packaging_cost_mad`),
  all(`call_logs?select=order_id,created_at&order=created_at.asc`),
]);
const P = new Map(prods.map((p) => [p.id, p]));
const itemsBy = new Map();
for (const i of items) (itemsBy.get(i.order_id) ?? itemsBy.set(i.order_id, []).get(i.order_id)).push(i);
const firstCall = new Map();
for (const c of calls) if (!firstCall.has(c.order_id)) firstCall.set(c.order_id, c.created_at);

const CONF_COST = 10; // confirmation facturée à la livraison (réglage actuel)
const groups = new Map(); // "créneau|produit"
for (const o of orders) {
  const its = itemsBy.get(o.id) ?? [];
  const prod = (its[0] && (P.get(its[0].product_id)?.name ?? its[0].product_name)) || "?";
  if (onlyProduct && !prod.toLowerCase().includes(onlyProduct.toLowerCase())) continue;
  const slot = slotOf(o.created_at);
  for (const key of [`${slot}|TOUS`, `${slot}|${prod.slice(0, 24)}`]) {
    const g = groups.get(key) ?? groups.set(key, { n: 0, conf: 0, term: 0, del: 0, margin: 0, delays: [] }).get(key);
    g.n++;
    if (!NOT_CONF.has(o.status)) g.conf++;
    if (TERMINAL.has(o.status)) g.term++;
    if (DELIVERED.has(o.status)) {
      g.del++;
      const goods = its.reduce((s, i) => s + ((P.get(i.product_id)?.purchase_price_mad ?? 0) + (P.get(i.product_id)?.packaging_cost_mad ?? 0)) * (i.quantity ?? 1), 0);
      g.margin += Number(o.total_amount_mad ?? 0) - goods - Number(o.actual_delivery_cost ?? o.expected_delivery_cost ?? 35) - CONF_COST - Number(o.editor_earning_mad ?? 0);
    }
    const fc = firstCall.get(o.id);
    if (fc) g.delays.push((new Date(fc) - new Date(o.created_at)) / 60000);
  }
}
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : "N/A");
console.log(`Suivi confirmation de nuit — commandes créées du ${from} au ${to} (heure du Maroc, hors doublons)`);
console.log("Créneau | Produit | Cmd | Délai 1er appel (médiane) | Confirmées | Livrées/terminées | Livrées/cmd | Marge avant pub/cmd (DH)");
for (const key of [...groups.keys()].sort()) {
  const [slot, prod] = key.split("|"); const g = groups.get(key);
  const d = median(g.delays);
  console.log([slot, prod, g.n, d == null ? "N/A" : `${Math.round(d)} min`, pct(g.conf, g.n), `${g.del}/${g.term} = ${pct(g.del, g.term)}`, pct(g.del, g.n), g.n ? Math.round(g.margin / g.n) : "N/A"].join(" | "));
}
const small = [...groups.entries()].filter(([k, g]) => k.endsWith("|TOUS") && g.n < 30);
console.log(`\n${small.length ? "BILAN PROVISOIRE : moins de 30 commandes sur " + small.map(([k]) => k.split("|")[0]).join(", ") + ". " : ""}Décision définitive : après clôture des livraisons (7 à 14 jours) et rentabilité réelle (pub non ventilée par créneau, coût de la confirmatrice à ajouter).`);
