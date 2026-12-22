import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { decide, extractButtonEvents, payloadFor, verifyMetaSignature, type OrderLite } from "./inbound-core";

const ID = "11111111-2222-3333-4444-555555555555";
const mk = (o: Partial<OrderLite> = {}): OrderLite => ({ id: ID, status: "new", customer_phone: "0612345678", is_duplicate: false, metadata: {}, ...o });
const FROM = "212612345678";

test("signature : valide / fausse / absente / sans secret", () => {
  const raw = '{"a":1}'; const sig = "sha256=" + createHmac("sha256", "sec").update(raw).digest("hex");
  assert.equal(verifyMetaSignature(raw, sig, "sec"), true);
  assert.equal(verifyMetaSignature(raw + " ", sig, "sec"), false);
  assert.equal(verifyMetaSignature(raw, sig, "autre"), false);
  assert.equal(verifyMetaSignature(raw, null, "sec"), false);
  assert.equal(verifyMetaSignature(raw, "sha256=zz", "sec"), false);
  assert.equal(verifyMetaSignature(raw, sig, ""), false);
  assert.equal(verifyMetaSignature(raw, sig, undefined), false);
});

const wrap = (m: unknown) => ({ entry: [{ changes: [{ value: { messages: [m] } }] }] });
test("extraction : bouton modèle avec payload, texte seul, interactive, texte libre ignoré", () => {
  const a = extractButtonEvents(wrap({ id: "w1", from: FROM, timestamp: "1", type: "button", button: { payload: payloadFor("confirm", ID), text: "تأكيد الطلب" } }));
  assert.deepEqual([a[0].kind, a[0].orderId], ["confirm", ID]);
  const b = extractButtonEvents(wrap({ id: "w2", from: FROM, type: "button", button: { payload: "", text: "تعديل الطلب" } }));
  assert.deepEqual([b[0].kind, b[0].orderId], ["edit", null]);
  const c = extractButtonEvents(wrap({ id: "w3", from: FROM, type: "interactive", interactive: { type: "button_reply", button_reply: { id: payloadFor("edit", ID), title: "x" } } }));
  assert.deepEqual([c[0].kind, c[0].orderId], ["edit", ID]);
  assert.equal(extractButtonEvents(wrap({ id: "w4", from: FROM, type: "text", text: { body: "مؤكد" } })).length, 0);
  assert.equal(extractButtonEvents(wrap({ id: "w5", from: FROM, type: "button", button: { payload: "hz:c:pas-un-uuid", text: "?" } }))[0].orderId, null);
  assert.equal(extractButtonEvents(null).length, 0);
  assert.equal(extractButtonEvents({ entry: [{ changes: [{ value: { statuses: [{}] } }] }] }).length, 0);
});

test("confirmer : en attente → confirm ; no_answer aussi", () => {
  assert.equal(decide(mk(), { kind: "confirm", from: FROM }).action, "confirm");
  assert.equal(decide(mk({ status: "no_answer" }), { kind: "confirm", from: "0612345678" }).action, "confirm");
});
test("confirmer : jamais sur annulée / expédiée / livrée / refusée / retour / payée / en transit", () => {
  for (const s of ["cancelled", "sent_to_delivery", "in_transit", "delivered", "paid", "exchanged", "returned", "refused_delivery", "refused"]) {
    const d = decide(mk({ status: s }), { kind: "confirm", from: FROM });
    assert.deepEqual([d.action, (d as { reason?: string }).reason], ["ignore", "terminal_status"], s);
  }
});
test("confirmer : déjà confirmée → rien ; déjà confirmée par WhatsApp → rien", () => {
  assert.deepEqual(decide(mk({ status: "confirmed" }), { kind: "confirm", from: FROM }), { action: "ignore", reason: "already_confirmed" });
  assert.deepEqual(decide(mk({ metadata: { wa_confirmation: { at: "x" } } }), { kind: "confirm", from: FROM }), { action: "ignore", reason: "already_wa_confirmed" });
});
test("confirmer : numéro différent / doublon probable / identification ambiguë → alerte, pas de confirmation", () => {
  assert.deepEqual(decide(mk(), { kind: "confirm", from: "212699999999" }), { action: "alert_only", reason: "phone_mismatch" });
  assert.deepEqual(decide(mk({ is_duplicate: true }), { kind: "confirm", from: FROM }), { action: "alert_only", reason: "duplicate" });
  assert.deepEqual(decide(mk(), { kind: "confirm", from: FROM }, 2), { action: "alert_only", reason: "ambiguous_order" });
  assert.deepEqual(decide(null, { kind: "confirm", from: FROM }, 2), { action: "ignore", reason: "ambiguous_order" });
  assert.deepEqual(decide(null, { kind: "confirm", from: FROM }, 0), { action: "ignore", reason: "order_not_found" });
  assert.equal(decide(mk({ customer_phone: "" }), { kind: "confirm", from: FROM }).action, "alert_only");
});
test("modifier : crée une demande, jamais de confirmation ; pas si terminale ; pas deux fois", () => {
  assert.equal(decide(mk(), { kind: "edit", from: FROM }).action, "edit_request");
  assert.equal(decide(mk({ status: "confirmed" }), { kind: "edit", from: FROM }).action, "edit_request");
  assert.deepEqual(decide(mk({ status: "delivered" }), { kind: "edit", from: FROM }), { action: "ignore", reason: "terminal_status" });
  assert.deepEqual(decide(mk({ status: "cancelled" }), { kind: "edit", from: FROM }), { action: "ignore", reason: "terminal_status" });
  assert.deepEqual(decide(mk({ metadata: { wa_edit_request: { status: "open" } } }), { kind: "edit", from: FROM }), { action: "ignore", reason: "edit_already_open" });
  assert.equal(decide(mk({ metadata: { wa_edit_request: { status: "done" } } }), { kind: "edit", from: FROM }).action, "edit_request");
});
test("bouton inconnu → ignoré", () => {
  assert.deepEqual(decide(mk(), { kind: "unknown", from: FROM }), { action: "ignore", reason: "unknown_button" });
});

test("refuser : en attente → refuse ; payload et texte reconnus", () => {
  const a = extractButtonEvents(wrap({ id: "r1", from: FROM, type: "button", button: { payload: payloadFor("refuse", ID), text: "رفض الطلب" } }));
  assert.deepEqual([a[0].kind, a[0].orderId], ["refuse", ID]);
  const b = extractButtonEvents(wrap({ id: "r2", from: FROM, type: "button", button: { payload: "", text: "رفض الطلب" } }));
  assert.deepEqual([b[0].kind, b[0].orderId], ["refuse", null]);
  assert.deepEqual(decide(mk(), { kind: "refuse", from: FROM }), { action: "refuse" });
  assert.deepEqual(decide(mk({ status: "no_answer" }), { kind: "refuse", from: FROM }), { action: "refuse" });
});

test("refuser : jamais sur confirmée / annulée / expédiée / livrée / déjà refusée ; autre numéro / doublon / ambigu = alerte", () => {
  for (const st of ["confirmed", "cancelled", "sent_to_delivery", "in_transit", "delivered", "paid", "exchanged", "returned", "refused", "refused_delivery"]) {
    assert.equal(decide(mk({ status: st }), { kind: "refuse", from: FROM }).action, "ignore", st);
  }
  assert.deepEqual(decide(mk(), { kind: "refuse", from: "212699999999" }), { action: "alert_only", reason: "phone_mismatch" });
  assert.deepEqual(decide(mk({ is_duplicate: true }), { kind: "refuse", from: FROM }), { action: "alert_only", reason: "duplicate" });
  assert.deepEqual(decide(mk(), { kind: "refuse", from: FROM }, 2), { action: "alert_only", reason: "ambiguous_order" });
  assert.deepEqual(decide(mk({ metadata: { wa_refusal: { at: "x" } } }), { kind: "refuse", from: FROM }), { action: "ignore", reason: "already_wa_refused" });
});
