/**
 * Simulation de bout en bout du webhook WhatsApp sur des commandes FACTICES (créées puis supprimées).
 * Aucun envoi WhatsApp, aucun événement pub (sideEffects:false sauf scénarios sans effet de bord).
 *   SUPABASE_SERVICE_ROLE_KEY=… NEXT_PUBLIC_SUPABASE_URL=… npx tsx scripts/wa-inbound-sim.ts
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { supabaseAdmin } from "../lib/supabase/admin";
import { processButtonEvent, closeEditRequest } from "../lib/whatsapp/inbound";
import { payloadFor, type ButtonEvent } from "../lib/whatsapp/inbound-core";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;
const TAG = "TEST WA CLAUDE";
const made: string[] = []; const claims: string[] = [];
let n = 0;
const PH = (i: number) => `0699900${String(i).padStart(3, "0")}`;
const F = (i: number) => "212" + PH(i).slice(1);
async function mk(status: string, phone: string, extra: Record<string, unknown> = {}) {
  n++;
  const { data, error } = await db.from("orders").insert({
    order_number: `TESTWA-${Date.now()}-${n}`, customer_name: TAG, customer_phone: phone, customer_city: "Casablanca",
    customer_address: "test", status, subtotal: 299, ...extra,
  }).select("id").single();
  if (error) throw new Error(error.message);
  made.push(data.id); return data.id as string;
}
const get = async (id: string) => (await db.from("orders").select("status, confirmed_at, confirmed_by, assigned_to, metadata, notes, callback_scheduled_at").eq("id", id).single()).data;
let w = 0;
const ev = (kind: "confirm" | "edit", id: string | null, from: string, wamid?: string): ButtonEvent => {
  const x = wamid ?? `wamid.TEST${Date.now()}_${++w}`; claims.push(`wa_in:${x}`);
  return { wamid: x, from, kind, orderId: id, text: "", ts: 0 };
};
const ok = (m: string) => console.log("  ✓", m);

async function main() {
  const { data: agent } = await db.from("users").select("id").eq("role", "call_center_agent").limit(1).maybeSingle();
  try {
    // 1) confirmer une commande « Nouvelle » assignée à une confirmatrice
    const a = await mk("new", PH(1), { assigned_to: agent?.id ?? null, assigned_at: new Date().toISOString(), confirmed_by: null });
    const e1 = ev("confirm", a, F(1));
    let r = await processButtonEvent(e1, { sideEffects: false });
    assert.equal(r.decision.action, "confirm");
    let o = await get(a);
    assert.equal(o.status, "confirmed"); assert.ok(o.confirmed_at); assert.equal(o.confirmed_by, null); assert.equal(o.assigned_to, null);
    assert.equal(o.metadata.wa_confirmation.source, "whatsapp_auto"); assert.ok(o.metadata.wa_confirmation.at);
    const hist = (await db.from("order_status_history").select("notes").eq("order_id", a)).data;
    assert.ok(hist.some((h: { notes: string }) => /WhatsApp automatique/.test(h.notes)));
    ok("confirmer : Confirmée, source WhatsApp auto, assignation retirée, confirmed_by vide, date enregistrée, historique");
    // 2) même message rejoué
    const t0 = o.confirmed_at;
    r = await processButtonEvent({ ...e1 }, { sideEffects: false });
    assert.equal((r.decision as { reason?: string }).reason, "duplicate_event"); o = await get(a); assert.equal(o.confirmed_at, t0);
    ok("anti-doublon : même wamid rejoué = ignoré");
    // 3) nouveau clic (autre wamid) sur commande déjà confirmée
    r = await processButtonEvent(ev("confirm", a, F(1)), { sideEffects: false });
    assert.equal((r.decision as { reason?: string }).reason, "already_confirmed"); ok("2e clic Confirmer sur commande confirmée = rien");
    // 4) no_answer
    const b = await mk("no_answer", PH(2), { callback_scheduled_at: new Date().toISOString() });
    r = await processButtonEvent(ev("confirm", b, F(2)), { sideEffects: false });
    o = await get(b); assert.equal(o.status, "confirmed"); assert.equal(o.callback_scheduled_at, null); ok("pas de réponse → Confirmée, rappel annulé");
    // 5) statuts intouchables
    for (const s of ["cancelled", "sent_to_delivery", "in_transit", "delivered", "paid", "returned", "refused_delivery", "refused"]) {
      const id = await mk(s, PH(3));
      for (const k of ["confirm", "edit"] as const) {
        r = await processButtonEvent(ev(k, id, F(3)), { sideEffects: false });
        o = await get(id); assert.equal(o.status, s); assert.equal(o.confirmed_at, null); assert.equal(o.notes, null); assert.equal(o.metadata?.wa_edit_request, undefined);
      }
    }
    ok("annulée / expédiée / en route / livrée / payée / retour / refus : aucune modification (confirmer ET modifier)");
    // 6) numéro différent
    const c = await mk("new", PH(4));
    r = await processButtonEvent(ev("confirm", c, "21268888888"), { sideEffects: false });
    o = await get(c); assert.equal(r.decision.action, "alert_only"); assert.equal(o.status, "new"); assert.equal(o.metadata.wa_edit_request.status, "open"); assert.equal(o.confirmed_at, null);
    ok("clic depuis un autre numéro : pas confirmée, alerte confirmatrice");
    // 7) doublon probable
    const d = await mk("new", PH(5), { is_duplicate: true });
    r = await processButtonEvent(ev("confirm", d, F(5)), { sideEffects: false });
    o = await get(d); assert.equal(o.status, "new"); assert.equal((r.decision as { reason?: string }).reason, "duplicate"); ok("doublon probable : pas confirmée, alerte");
    // 8) demande de modification
    const e = await mk("new", PH(6));
    r = await processButtonEvent(ev("edit", e, F(6)), { sideEffects: false });
    o = await get(e); assert.equal(o.status, "new"); assert.equal(o.confirmed_at, null); assert.equal(o.confirmed_by, null); assert.equal(o.metadata.wa_edit_request.status, "open"); assert.match(o.notes, /modification/);
    r = await processButtonEvent(ev("edit", e, F(6)), { sideEffects: false });
    assert.equal((r.decision as { reason?: string }).reason, "edit_already_open");
    assert.equal(((await get(e)).notes.match(/modification/g) ?? []).length, 1);
    ok("modifier : demande ouverte + note, NON confirmée/modifiée, 2e clic = pas de doublon d'alerte");
    await closeEditRequest(e, "test"); o = await get(e); assert.equal(o.metadata.wa_edit_request.status, "done"); ok("demande close quand la confirmatrice traite");
    // 9) sans payload : 1 seule commande candidate → ok ; 2 candidates → ambigu
    const solo = await mk("new", "0699900777");
    r = await processButtonEvent(ev("confirm", null, "212699900777"), { sideEffects: false });
    assert.equal((await get(solo)).status, "confirmed"); ok("sans payload, 1 seule commande possible : identifiée par le numéro");
    const t1 = await mk("new", "0699900888"), t2 = await mk("new", "0699900888");
    r = await processButtonEvent(ev("confirm", null, "212699900888"), { sideEffects: false });
    assert.equal((await get(t1)).status, "new"); assert.equal((await get(t2)).status, "new"); ok("sans payload, 2 commandes possibles : AUCUNE confirmée (ambigu)");
    // 10) commande inconnue
    r = await processButtonEvent(ev("confirm", "99999999-9999-4999-8999-999999999999", F(9)), { sideEffects: false });
    assert.equal((r.decision as { reason?: string }).reason, "order_not_found"); ok("commande inconnue : ignoré");
    // 11) route : signature
    process.env.WHATSAPP_APP_SECRET = "secret-test-sim";
    const { POST, GET } = await import("../app/api/webhooks/whatsapp/route");
    const { NextRequest } = await import("next/server");
    const f = await mk("new", PH(7));
    const wamid = `wamid.TESTROUTE${Date.now()}`; claims.push(`wa_in:${wamid}`);
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: wamid, from: F(7), timestamp: "1", type: "button", button: { payload: payloadFor("edit", f), text: "تعديل الطلب" } }] } }] }] });
    const sig = "sha256=" + createHmac("sha256", "secret-test-sim").update(body).digest("hex");
    const mkReq = (h: Record<string, string>) => new NextRequest("http://localhost/api/webhooks/whatsapp", { method: "POST", body, headers: h });
    assert.equal((await POST(mkReq({}))).status, 401);
    assert.equal((await POST(mkReq({ "x-hub-signature-256": "sha256=" + "0".repeat(64) }))).status, 401);
    assert.equal((await get(f)).metadata?.wa_edit_request, undefined);
    ok("route : sans signature / fausse signature = 401, rien traité");
    assert.equal((await POST(mkReq({ "x-hub-signature-256": sig }))).status, 200);
    assert.equal((await get(f)).metadata.wa_edit_request.status, "open");
    assert.equal((await POST(mkReq({ "x-hub-signature-256": sig }))).status, 200); // rejoué
    assert.equal(((await get(f)).notes.match(/modification/g) ?? []).length, 1);
    ok("route : bonne signature = traité ; message rejoué = pas de doublon");
    process.env.WHATSAPP_VERIFY_TOKEN = "vt-test";
    const g1 = await GET(new NextRequest("http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=vt-test&hub.challenge=abc"));
    const g2 = await GET(new NextRequest("http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=faux&hub.challenge=abc"));
    assert.equal(await g1.text(), "abc"); assert.equal(g2.status, 403); ok("route GET : vérification de l'abonnement OK / mauvais token = 403");
    console.log("\nTOUS LES SCÉNARIOS OK");
  } finally {
    for (const id of made) { await db.from("order_status_history").delete().eq("order_id", id); await db.from("orders").delete().eq("id", id); }
    await db.from("app_settings").delete().in("key", claims);
    const left = (await db.from("orders").select("id").eq("customer_name", TAG)).data ?? [];
    console.log(`nettoyage : ${made.length} commandes factices supprimées, restantes=${left.length}`);
  }
}
main().catch((e) => { console.error("ÉCHEC", e); process.exit(1); });
