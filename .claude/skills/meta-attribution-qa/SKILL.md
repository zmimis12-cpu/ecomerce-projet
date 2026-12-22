---
name: meta-attribution-qa
description: "Contrôle d'attribution pub : rapproche compte/campagne/ad set/ad/date avec IDs et UTM, déduplique les commandes, sépare attribué / non attribué, distingue leads Meta et commandes réelles GestionPro. Lecture seule."
disable-model-invocation: true
---

# meta-attribution-qa — `/meta-attribution-qa`

Lecture seule : ne lance, ne pause, ne modifie aucune pub ; aucun accès à un compte externe autre que les exports fournis.

## Données minimales
- Dépenses Meta par jour (compte, campagne, ad set, ad, IDs, devise, taux).
- Commandes GestionPro (id, date, `utm_campaign`, `hz_adset`, `hz_ad`, `creative_code`, `is_duplicate`).
- Leads/résultats déclarés par Meta (même période).

## Méthode
1. Clé de jointure = **IDs** (campagne/ad set/ad), puis UTM. Jamais un lien déduit du **nom** de campagne.
2. Dédupliquer les commandes par ID ; exclure les doublons marqués.
3. Classer chaque commande : attribuée (ID trouvé et cohérent) / non attribuée (ID absent ou inconnu) / conflit (ID et UTM discordants).
4. Toute dépense connue reste dans le **total**, même sans produit (ligne « non attribuée »). Total attribué + non attribué = total Meta (écart doit être 0).
5. Comparer leads Meta vs commandes réelles : ne jamais les additionner ni les confondre ; l'écart est un indicateur de qualité de tracking.

## Sortie
Tableaux : réconciliation dépense (attribuée / non attribuée / total), commandes attribuées / non attribuées / conflits, leads Meta vs commandes réelles par campagne, anomalies et données manquantes.

## Exemple fictif
Dépense 100 $ : 80 $ avec ad set connu, 20 $ sans produit → total 100 $ (attribué 80, non attribué 20). 12 leads Meta, 7 commandes réelles dont 1 doublon → 6 valides ; 2 sans ID → non attribuées.
