---
name: cod-profit-audit
description: "Audit de rentabilité COD HajtekZone (DH) : rapproche exports GestionPro, dépenses pub, frais fournisseur et bordereaux transporteur ; résultat par cohorte vs trésorerie ; seuil de rentabilité par commande reçue et livrée. Lecture seule."
disable-model-invocation: true
---

# cod-profit-audit — `/cod-profit-audit`

Lecture seule : aucune écriture dans GestionPro/Meta, aucun accès externe, aucune installation.

## Données minimales
- Export commandes (id, date création, statut, produit/SKU, qté, prix, ville, livreur, date livraison, date règlement).
- Dépense pub par jour (devise d'origine + taux utilisé) ; frais confirmation, emballage, livraison, montage vidéo.
- Prix d'achat fournisseur + condition de paiement (à la livraison ou à la commande).
- Bordereaux transporteur : montant encaissé, frais retenus, net viré.
- Période + date de coupe. Si une donnée manque : la lister, **jamais la mettre à 0**.

## Méthode (détail : `references/formules.md`, à charger seulement pour les calculs)
1. Dédupliquer par ID commande ; exclure `is_duplicate`.
2. Funnel : reçues → confirmées → expédiées → livrées → réglées ; retournées/refusées/annulées à part.
3. Deux vues séparées : **cohorte** (commandes créées dans la période, mûres vs en cours) et **trésorerie** (argent réellement versé).
4. Chaque frais compté **une fois**, à son déclencheur réel (achat à la livraison ; confirmation selon règle du métier ; livraison à la livraison ; pub à la dépense).
5. Un virement net de frais = CA livré − frais. Ne jamais l'ajouter au CA livré (double comptage).
6. Seuils : marge avant pub par livrée = prix − achat − emballage − confirmation − livraison − montage ; seuil par livrée = pub max / livrée = marge ; seuil par commande reçue = marge × (livrées ÷ reçues terminées).

## Sortie
Tableau court (DH) : période, hypothèses, entonnoir, marge avant pub, pub, résultat cohorte, trésorerie, seuil / reçue, seuil / livrée, écarts de rapprochement, données manquantes. Les commandes en cours = prévision séparée, jamais mélangée au réalisé.

## Exemple fictif
10 commandes valides, 4 livrées, marge totale avant pub 600 DH, pub 400 DH → résultat 200 DH = 50 DH par livrée ; 6 en cours non comptées ; taux livraison 40 % (mûres : à confirmer).
