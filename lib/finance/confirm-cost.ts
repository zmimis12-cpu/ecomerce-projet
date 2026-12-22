/**
 * Coût de confirmation d'UNE commande (une seule fois par commande → jamais de double comptage).
 *  - confirmée par WhatsApp automatique (metadata.wa_confirmation) : 0 DH de commission confirmatrice
 *  - … mais si un humain a ensuite traité une demande de modification (wa_edit_request fait par done_by) : 1 coût humain
 *    au tarif de cette personne (intervention réellement facturée), pas plus
 *  - sinon : tarif de la confirmatrice assignée, ou tarif par défaut
 * Les commandes historiques (sans wa_confirmation) gardent exactement leur calcul d'avant.
 */
export interface ConfirmCostCfg { confirmCostDefault: number; confirmCostByAgent: Record<string, number> }
export interface ConfirmCostOrder { assigned_to: string | null; metadata: Record<string, unknown> | null }

export function orderConfirmCost(o: ConfirmCostOrder, cfg: ConfirmCostCfg): number {
  const rate = (id: string | null | undefined) => (id && cfg.confirmCostByAgent[id] != null ? cfg.confirmCostByAgent[id] : cfg.confirmCostDefault);
  const m = o.metadata as { wa_confirmation?: unknown; wa_edit_request?: { status?: string; done_by?: string } } | null;
  if (m?.wa_confirmation) {
    const er = m.wa_edit_request;
    return er?.status === "done" && er.done_by && er.done_by !== "test" ? rate(er.done_by) : 0;
  }
  return rate(o.assigned_to);
}

/** Frais WhatsApp = messages Utility facturables (envoyés avec succès) × tarif, même si le client ne confirme pas. */
export function whatsappFee(sentMessages: number, feePerMessage: number): number {
  return Math.max(0, sentMessages) * Math.max(0, feePerMessage);
}
