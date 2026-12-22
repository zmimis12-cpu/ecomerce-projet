---
name: budget-pacing
description: "Pilotage budgétaire pub multi-comptes/plateformes : dépenses constatées, budgets actifs, marge de test, facturation bancaire vs spend, taux de change, risque trésorerie. Propose des actions, n'en exécute aucune."
disable-model-invocation: true
---

# budget-pacing — `/budget-pacing`

Lecture seule : aucune modification de budget, aucune pause, aucun accès à un compte externe. Les actions sont **proposées**, jamais exécutées.

## Données minimales
Dépense constatée par compte/plateforme et par jour ; budgets journaliers actifs ; plafond global et marge de test ; relevés de facturation bancaire (si dispo) ; taux de change utilisé ; trésorerie disponible.

## Méthode
1. Trois colonnes séparées : **spend** (dépensé selon la plateforme) · **facturation bancaire** (débité réellement) · **budget futur** (budgets actifs × jours restants).
2. Lister les comptes/plateformes sans donnée : « donnée manquante », jamais 0.
3. Indiquer le taux de change utilisé et l'écart possible (spend en devise vs débit en DH).
4. Pacing : dépense du jour vs budget actif, projection fin de mois, marge de test restante.
5. Risque trésorerie : budget futur vs trésorerie + encaissements attendus ; signaler le décalage livraison/paiement.

## Sortie
Tableau par compte (spend, facturé, budget actif, projection), total, taux utilisé, comptes manquants, risque (faible/moyen/élevé), 2–3 actions **proposées** à valider.

## Exemple fictif
Compte A : spend 50 $ (≈ 500 DH au taux 10,0), facturé 45 $ (écart 5 $ = délai de prélèvement), budget actif 20 $/j. Compte B : donnée manquante. Risque moyen. Proposition : vérifier B avant toute hausse.
