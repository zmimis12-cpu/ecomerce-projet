export function isValidMoroccanPhone(raw: string): boolean {
  const cleaned = raw.replace(/[\s\-\.]/g, "");
  return /^(\+212|0)(5|6|7)\d{8}$/.test(cleaned);
}
export function formatMad(amount: number): string {
  return `${amount.toLocaleString("fr-MA")} MAD`;
}
