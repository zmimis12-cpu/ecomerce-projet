---
name: meta-test-and-scale
description: "Cadre de test pub Meta : fiche avant test (produit, offre, hypothèse, 2 créatifs, plafond, seuils) puis verdict STOP / HOLD / SCALE avec preuves. Propose, n'exécute jamais."
disable-model-invocation: true
---

# meta-test-and-scale — `/meta-test-and-scale`

Lecture seule : propose seulement ; aucun lancement, pause, hausse de budget ni duplication. Le propriétaire valide chaque action.

## Données minimales
Produit/SKU, prix et offres, marge avant pub par livrée, taux de livraison mûr, dépense et commandes par créatif/ad set (IDs), statut des livraisons (clôturées ou non), budget total autorisé.

## Phase 1 — avant le test (fiche)
Produit · offre · hypothèse (1 phrase) · **deux** créatifs · plafond de dépense total du test (DH) · seuil STOP par commande reçue · seuil de rentabilité par livrée (DH) · date de lecture.

## Phase 2 — après le test (verdict)
- **STOP** : dépense ≥ plafond de coupe sans commande valide, ou coût par commande reçue > seuil de rentabilité de façon durable.
- **HOLD** : preuves insuffisantes ou livraisons non clôturées.
- **SCALE** : seulement si livraisons clôturées sur assez de colis, résultat par livrée positif et stable.
Règle : livraisons non clôturées → **pas de gagnant sur le CPL seul**.
Interdits par défaut : duplication multi-compte, hausse de budget. Si proposée : une seule variation à la fois, chiffrée (dépense, gain attendu, risque).

## Sortie
Verdict + 3 preuves chiffrées + hypothèses + prochaine variation unique (chiffrée) ; données manquantes.

## Exemple fictif
Test 90 $ ; 10 commandes valides, 4 livrées, 6 en cours → HOLD (livraisons non clôturées). Aucun SCALE avec ces seules données.
