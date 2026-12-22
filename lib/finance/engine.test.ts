/** Tests du moteur financier — lancer : npx tsx --test lib/finance/engine.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  observedResult, breakEven, targets, budgetBreakEven, funnelRates, scenario,
  forecastFunnel, minDeliveryRate, classify, targetsFromAdRoi, trafficLight, riskAllowance, currentLoss, targetBudget, breakEvenBudget, splitEditorCost, winnerStatus, dynamicBudget, type ProductFinance, type Funnel,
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

// ── 08/12 : charges actuelles, montage, protection du capital, winner ───────
const projecteur: ProductFinance = { pricePerDelivered: 549, supplierCost: 360, supplierTerms: "delivered", deliveredCost: 35, shipCost: 5, failCost: 0, confirmCost: 10, leadCost: 0, targetProfitPerDelivered: null, editorCost: 15 };
const split: ProductFinance = { ...projecteur, pricePerDelivered: 650, supplierCost: 450 };

const projD: ProductFinance = { ...projecteur, chargesOnDelivery: true };
const splitD: ProductFinance = { ...split, chargesOnDelivery: true };
test("09/12 : confirmation 10 + emballage 5 facturés à la livraison → marges 124 / 135, seuils 54,78/41,08 et 67,50/50,63", () => {
  // marge avant pub par livrée : 549−360−35−15−10−5 = 124 ; 650−450−35−15−10−5 = 135
  const bp = breakEven(projD, 110 / 249, 1, 1); // livraison globale 110/249
  assert.ok(Math.abs(bp.cpaDeliveredBreakEven! - 124) < 0.01, String(bp.cpaDeliveredBreakEven));
  assert.ok(Math.abs(bp.cplBreakEven - 54.78) < 0.01, String(bp.cplBreakEven));
  assert.ok(Math.abs(targetsFromAdRoi(bp, 110 / 249, 1, 33.33)!.cplTarget - 41.08) < 0.02);
  const bs = breakEven(splitD, 43 / 86, 1, 1);
  assert.ok(Math.abs(bs.cpaDeliveredBreakEven! - 135) < 0.01);
  assert.ok(Math.abs(bs.cplBreakEven - 67.5) < 0.01, String(bs.cplBreakEven));
  assert.ok(Math.abs(targetsFromAdRoi(bs, 43 / 86, 1, 33.33)!.cplTarget - 50.63) < 0.02);
});
test("09/12 : l ancien barème (par confirmée/expédiée) reste calculable et différent ; l observé n est pas réécrit", () => {
  const old = breakEven(projecteur, 171 / 249, 169 / 171, 110 / 169);
  assert.ok(Math.abs(old.cplBreakEven - 51.15) < 0.02);
  const fx: Funnel = { leads: 10, confirmed: 8, shipped: 8, delivered: 4, paid: 0, failed: 4, inTransit: 0, toShip: 0, pendingLeads: 0 };
  assert.equal(observedResult(projecteur, fx, 0).confirmation, 80); // charges historiques réelles : par confirmée
  assert.equal(observedResult(projD, fx, 0).confirmation, 80);      // observedResult ne lit pas le drapeau
});
test("09/12 : scénario + taux de livraison minimum cohérents avec le nouveau barème", () => {
  const sc = scenario(projD, 100, 1, 1, 110 / 249, 100 * 54.78);
  assert.ok(Math.abs(sc.result) < 5, String(sc.result)); // CPL = break-even → résultat ≈ 0
  const md = minDeliveryRate(projD, 1, 1, 54.78)!;
  assert.ok(Math.abs(md - 110 / 249) < 0.002, String(md));
});

test("montage vidéo : retranché du break-even et du résultat observé, ignoré si non défini", () => {
  const sans = breakEven({ ...projecteur, editorCost: 0 }, 0.7, 1, 0.5).cplBreakEven;
  const avec = breakEven(projecteur, 0.7, 1, 0.5).cplBreakEven;
  assert.ok(Math.abs((sans - avec) - 0.7 * 0.5 * 15) < 0.02);
  const f2: Funnel = { leads: 10, confirmed: 7, shipped: 7, delivered: 4, paid: 0, failed: 3, inTransit: 0, toShip: 0, pendingLeads: 0 };
  assert.equal(observedResult(projecteur, f2, 0).editor, 60);
  assert.equal(observedResult({ ...projecteur, editorCost: undefined }, f2, 0).editor, 0);
});

test("montage : charges réelles connues séparées des estimées (0 enregistré = réel)", () => {
  const sp = splitEditorCost([5, 5, null, null, 0, 8], 15);
  assert.deepEqual(sp, { known: 18, knownCount: 4, estimated: 30, estimatedCount: 2, total: 48 });
});

test("risque supplémentaire autorisé : signes explicites", () => {
  assert.equal(riskAllowance(200, -150), 50);   // prévisionnel −150, plafond 200 → 50 (pas 350)
  assert.equal(riskAllowance(200, -250), 0);    // plafond dépassé → jamais négatif
  assert.equal(riskAllowance(200, 0), 200);
  assert.equal(riskAllowance(200, 120), 200);   // un bénéfice n'augmente pas le plafond de perte
  assert.equal(currentLoss(-150), 150);
  assert.equal(currentLoss(80), 0);
});

test("budget cible ≠ plafond : commandes × CPL cible / break-even", () => {
  assert.equal(targetBudget(10, 38.36), 383.6);
  assert.equal(targetBudget(10, null), null);
  assert.equal(breakEvenBudget(10, 51.15), 511.5);
  assert.equal(breakEvenBudget(10, -5), 0);
  assert.equal(dynamicBudget(0, 38.36), 0);
  assert.equal(dynamicBudget(12, 38.36), 460.32);
});

test("winner : potentiel / financier / scalable — un CPL faible ne suffit pas", () => {
  const cfgW = { minLeads: 20, minClosedFinancial: 30, minClosedScalable: 60, minCohortsScalable: 2, objectivePct: 33.33 };
  // CPL 30 ≤ cible 38, mais seulement 8 colis clôturés → potentiel
  assert.equal(winnerStatus({ spend: 900, leads: 30, cplTarget: 38.36, matureClosed: 8, realResult: null, cohorts: 0 }, cfgW), "potentiel");
  // CPL bas mais résultat réel négatif sur assez de colis → aucun (jamais winner sur le CPL)
  assert.equal(winnerStatus({ spend: 900, leads: 30, cplTarget: 38.36, matureClosed: 40, realResult: -300, cohorts: 2 }, cfgW), "aucun");
  // résultat réel > 0 mais ROI < 33,33 % → financier
  assert.equal(winnerStatus({ spend: 1000, leads: 30, cplTarget: 38.36, matureClosed: 40, realResult: 200, cohorts: 1 }, cfgW), "financier");
  // ROI ≥ 33,33 %, volume ≥ 60, 2 cohortes → scalable
  assert.equal(winnerStatus({ spend: 1000, leads: 80, cplTarget: 38.36, matureClosed: 70, realResult: 500, cohorts: 2 }, cfgW), "scalable");
  // ROI correct mais une seule cohorte → pas scalable
  assert.equal(winnerStatus({ spend: 1000, leads: 80, cplTarget: 38.36, matureClosed: 70, realResult: 500, cohorts: 1 }, cfgW), "financier");
  // trop peu de commandes → aucun
  assert.equal(winnerStatus({ spend: 100, leads: 5, cplTarget: 38.36, matureClosed: 0, realResult: null, cohorts: 0 }, cfgW), "aucun");
});

test("objectif 500 DH pour 1 500 DH de pub = 33,33 %", () => {
  const be = breakEven(projecteur, 171 / 249, 169 / 171, 110 / 169);
  const tg = targetsFromAdRoi(be, 171 / 249, 169 / 171, (500 / 1500) * 100)!;
  const orders = 1500 / tg.cplTarget;
  // à la cible, la marge avant pub couvre pub + 33,33 % de bénéfice
  assert.ok(Math.abs(orders * be.cplBreakEven - 2000) < 5);
});

import { orderConfirmCost, whatsappFee } from "./confirm-cost";
import { leadBasis } from "./engine";

test("coût de confirmation : humain, WhatsApp auto = 0, intervention humaine après WhatsApp = 1 seul coût", () => {
  const cfg = { confirmCostDefault: 6, confirmCostByAgent: { hajar: 10 } };
  assert.equal(orderConfirmCost({ assigned_to: "hajar", metadata: {} }, cfg), 10);
  assert.equal(orderConfirmCost({ assigned_to: "autre", metadata: null }, cfg), 6);
  assert.equal(orderConfirmCost({ assigned_to: null, metadata: null }, cfg), 6);
  assert.equal(orderConfirmCost({ assigned_to: null, metadata: { wa_confirmation: { at: "x" } } }, cfg), 0);
  // WhatsApp auto + demande de modification close par Hajar → 10 (une seule fois, pas 0+10+10)
  assert.equal(orderConfirmCost({ assigned_to: null, metadata: { wa_confirmation: { at: "x" }, wa_edit_request: { status: "done", done_by: "hajar" } } }, cfg), 10);
  // demande encore ouverte ou close « test » : pas de coût
  assert.equal(orderConfirmCost({ assigned_to: null, metadata: { wa_confirmation: {}, wa_edit_request: { status: "open" } } }, cfg), 0);
  assert.equal(orderConfirmCost({ assigned_to: null, metadata: { wa_confirmation: {}, wa_edit_request: { status: "done", done_by: "test" } } }, cfg), 0);
  // confirmée par humain après une demande de modification : coût humain normal, pas de doublon
  assert.equal(orderConfirmCost({ assigned_to: "hajar", metadata: { wa_edit_request: { status: "done", done_by: "hajar" } } }, cfg), 10);
});

test("frais WhatsApp : 0,23 DH par message envoyé, même sans confirmation ; jamais négatif", () => {
  assert.equal(Math.round(whatsappFee(100, 0.23) * 100) / 100, 23);
  assert.equal(whatsappFee(0, 0.23), 0);
  assert.equal(whatsappFee(-3, 0.23), 0);
  assert.equal(whatsappFee(5, -1), 0);
});

test("engine : ligne Frais WhatsApp dans le résultat + break-even ; absent = résultats inchangés (historique préservé)", () => {
  const base = { ...pfTest0(), };
  const f = { leads: 100, confirmed: 60, shipped: 55, delivered: 30, paid: 30, failed: 25, inTransit: 0, toShip: 0, pendingLeads: 0 };
  const a = observedResult(base, f, 1000);
  const b = observedResult({ ...base, waFee: 0.23 }, f, 1000);
  assert.equal(a.waFees, 0);
  assert.equal(b.waFees, 23);
  assert.equal(r2(a.result - b.result), 23);
  assert.equal(b.revenue, a.revenue); assert.equal(b.supplier, a.supplier); assert.equal(b.confirmation, a.confirmation);
  assert.equal(r2(a.nonAdCosts + 23), b.nonAdCosts);
  assert.equal(leadBasis({ ...base, leadCost: 1, waFee: 0.23 }), 1.23);
  // le break-even baisse exactement de waFee (coût par lead)
  const be0 = breakEven(base, 0.6, 0.9, 0.5), be1 = breakEven({ ...base, waFee: 0.23 }, 0.6, 0.9, 0.5);
  assert.equal(r2(be0.cplBreakEven - be1.cplBreakEven), 0.23);
});
function pfTest0() { return { pricePerDelivered: 549, supplierCost: 360, supplierTerms: "delivered" as const, deliveredCost: 35, shipCost: 5, failCost: 0, confirmCost: 10, leadCost: 0, targetProfitPerDelivered: null, editorCost: 15 }; }
