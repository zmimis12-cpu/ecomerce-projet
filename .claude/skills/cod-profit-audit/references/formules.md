# Formules — cod-profit-audit
- reçue = commande non doublon. valide = reçue hors annulée/refusée téléphone.
- terminée = livrée + retournée/refusée à la livraison + perdue. en cours = confirmée/expédiée/en route.
- taux livraison (cohorte mûre) = livrées ÷ terminées. Ne pas inclure les en cours.
- marge livrée = prix encaissé − (achat + emballage)×qté − livraison − confirmation − montage.
- résultat cohorte = Σ marge livrées − pub de la cohorte. Par livrée = résultat ÷ livrées (N/A si 0 livrée).
- seuil pub / reçue = marge livrée × taux livraison. seuil pub / livrée = marge livrée.
- trésorerie = encaissements transporteur nets − pub payée − achats payés (dates de paiement réelles).
- virement net : ne pas additionner CA livré + virement. Rapprocher : CA livré − frais transporteur = virement attendu ; écart = à expliquer.
- donnée absente → « inconnu », exclue du calcul et listée ; jamais 0.
