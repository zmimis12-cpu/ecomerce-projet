/** Montant COD envoyé au transporteur : prix affiché finissant par 9 → +1 DH (299 → 300).
 *  Le client voit 299 sur la LP ; il paie 300 au livreur (pas de monnaie), le DH reste chez nous. */
export function codRoundExtra(price: number | null | undefined): number {
  const p = Math.round(Number(price ?? 0));
  return p > 0 && p % 10 === 9 ? 1 : 0;
}
export function codForCarrier(price: number | null | undefined): number {
  return Number(price ?? 0) + codRoundExtra(price);
}
