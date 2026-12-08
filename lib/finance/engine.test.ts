/** Tests du moteur financier — lancer : npx tsx --test lib/finance/engine.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  observedResult, breakEven, targets, budgetBreakEven, funnelRates, scenario,
  forecastFunnel, minDeliveryRate, classify, targetsFromAdRoi, trafficLight, type ProductFinance, type Funnel,
} from "./engine";

const pf: ProductFinance = {
  pricePerDelivered: 349, supplierCost: 100, supplierTerms: "delivered",
  deliveredCost: 35, shipCost: 5, failCost: 20, confirmCost: 10, leadCost: 0, targetProfitPerDelivered: 75,
};
const f: Funnel = { leads: 100, confirmed: 70, shipped: 70, delivered: 35, paid: 0, failed: 35, inTransit: 0, toShip: 0, pendingLeads: 0 };

test("scénario du cahier des charges — résultat observé", () => {
  const o = observedResult(pf, f, 4000);
  assert.equal(o.revenue, 12215);
  assert.equal(o.supplier, 3500);
  assert.equal(o.confirmation, 700);
  assert.equal(o.shipping, 350);
  assert.equal(o.delivery, 1225);
  assert.equal(o.returns, 700);
  assert.equal(o.nonAdCosts, 6475);
  assert.equal(o.totalCosts, 10475);
  assert.equal(o.result, 1740);
  assert.equal(o.resultPerDelivered, 49.71);
  assert.equal(o.cpl, 40);
  assert.equal(o.cpaConfirmed, 57.14);
  assert.equal(o.cpaDelivered, 114.29);
});

test("scénario — break-even et cibles 75 DH", () => {
  const be = breakEven(pf, 0.7, 1, 0.5);
  assert.equal(be.cplBreakEven, 57.4);
  assert.equal(be.cpaConfirmedBreakEven, 82);
  assert.equal(be.cpaDeliveredBreakEven, 164);
  const bb = budgetBreakEven(pf, 100, 0.7, 1, 0.5);
  assert.equal(bb.budget, 5740);
  assert.equal(bb.roasBreakEven, 2.13);
  const t = targets(be, 0.7, 75)!;
  assert.equal(t.cplTarget, 31.15);
  assert.equal(t.cpaConfirmedTarget, 44.5);
  assert.equal(t.cpaDeliveredTarget, 89);
  assert.equal(r(t.cplTarget * 100), 3115); // budget cible 3 115 DH
});
const r = (n: number) => Math.round(n);

test("pub dépensée sans lead = perte égale à la pub", () => {
  const o = observedResult(pf, { ...f, leads: 0, confirmed: 0, shipped: 0, delivered: 0, failed: 0 }, 100);
  assert.equal(o.result, -100);
  assert.equal(o.cpl, null); // division par zéro → N/A
});

test("division par zéro → N/A, jamais 0 % ou 100 %", () => {
  const rt = funnelRates({ ...f, leads: 0, confirmed: 0, shipped: 0, delivered: 0, failed: 0 });
  assert.equal(rt.confirmation, null);
  assert.equal(rt.deliveryClosed, null);
  assert.equal(rt.maturation, null);
});

test("capture 1 : colis surtout en transit", () => {
  const rt = funnelRates({ leads: 31, confirmed: 24, shipped: 13, delivered: 5, paid: 0, failed: 0, inTransit: 8, toShip: 8, pendingLeads: 0 });
  assert.equal(Math.round(rt.confirmation! * 10000) / 100, 77.42);
  assert.equal(Math.round(rt.shipping! * 10000) / 100, 54.17);
  assert.equal(Math.round(rt.deliveredOverShipped! * 10000) / 100, 38.46);
  assert.equal(Math.round(rt.leadToDelivered! * 10000) / 100, 16.13);
  assert.equal(rt.deliveryClosed, 1);
  assert.equal(Math.round(rt.maturation! * 10000) / 100, 38.46);
});

test("coût fournisseur dû seulement à la livraison : retours sans coût d'achat", () => {
  const o = observedResult(pf, { ...f, delivered: 0, failed: 70 }, 0);
  assert.equal(o.supplier, 0);
});

test("coût fournisseur dû à l'expédition", () => {
  const o = observedResult({ ...pf, supplierTerms: "shipped" }, f, 0);
  assert.equal(o.supplier, 7000);
  // break-even cohérent : M baisse de c·s·C·(1−d) par lead
  const be = breakEven({ ...pf, supplierTerms: "shipped" }, 0.7, 1, 0.5);
  assert.equal(be.cplBreakEven, r2(57.4 - 0.7 * 100 * 0.5));
});
const r2 = (n: number) => Math.round(n * 100) / 100;

test("prévision : les livrées restent acquises, seules les commandes ouvertes reçoivent une probabilité", () => {
  const open: Funnel = { leads: 20, confirmed: 10, shipped: 10, delivered: 4, paid: 0, failed: 2, inTransit: 4, toShip: 0, pendingLeads: 0 };
  const fc = forecastFunnel(open, { c: 0.7, s: 1, d: 0.5 });
  assert.equal(fc.delivered, 6);  // 4 acquises + 4 × 0,5
  assert.equal(fc.failed, 4);
  assert.equal(fc.inTransit, 0);
});

test("taux de livraison minimum rentable", () => {
  const d = minDeliveryRate(pf, 0.7, 1, 40)!; // CPL 40
  const be = breakEven(pf, 0.7, 1, d);
  assert.ok(Math.abs(be.cplBreakEven - 40) < 0.05);
});

test("scénario 50 % reproduit le résultat observé", () => {
  const sc = scenario(pf, 100, 0.7, 1, 0.5, 4000);
  assert.equal(sc.result, 1740);
  assert.equal(sc.budgetBreakEven, 5740);
});

test("marge négative même avec pub gratuite", () => {
  const be = breakEven({ ...pf, pricePerDelivered: 120 }, 0.7, 1, 0.3);
  assert.equal(be.profitableEvenWithFreeAds, false);
});

test("classification : 100 % sur 2 colis ≠ winner", () => {
  const st = classify(pf, { leads: 22, confirmed: 16, shipped: 10, delivered: 2, paid: 0, failed: 0, inTransit: 8, toShip: 6, pendingLeads: 0 }, 150, { spendReconciled: true });
  assert.equal(st, "donnees_insuffisantes");
  assert.equal(classify({ ...pf, supplierCost: null }, f, 50, { spendReconciled: true }), "couts_incomplets");
  assert.equal(classify(pf, f, 49.71, { spendReconciled: true }), "rentable_sous_objectif");
  assert.equal(classify(pf, f, 2, { spendReconciled: true }), "break_even");
  assert.equal(classify(pf, f, 80, { spendReconciled: true }), "candidat_scaling");
});

test("objectif 33,33 % : break-even 52,08 → target 39,06", () => {
  const be = { q: 0.42, marginPerLead: 52.08, cplBreakEven: 52.08, cpaConfirmedBreakEven: null, cpaShippedBreakEven: null, cpaDeliveredBreakEven: 124, profitableEvenWithFreeAds: true };
  const tg = targetsFromAdRoi(be, 0.7, 1, 33.33)!;
  assert.ok(Math.abs(tg.cplTarget - 39.07) < 0.02);
  assert.ok(Math.abs(tg.cpaConfirmedTarget! - 55.81) < 0.05);
  assert.ok(Math.abs(tg.cpaDeliveredTarget! - 93) < 0.05);
  assert.equal(targetsFromAdRoi(be, 0.7, 1, null), null);
});

test("feux : vert / orange / rouge / insuffisant / dépense sans commande", () => {
  assert.equal(trafficLight(300, 10, 39.06, 52.08).light, "vert");
  assert.equal(trafficLight(450, 10, 39.06, 52.08).light, "orange");
  assert.equal(trafficLight(600, 10, 39.06, 52.08).light, "rouge");
  assert.equal(trafficLight(60, 2, 39.06, 52.08).light, "insuffisant");
  assert.equal(trafficLight(30, 0, 39.06, 52.08).light, "insuffisant");
  assert.equal(trafficLight(110, 0, 39.06, 52.08).light, "rouge");
});
