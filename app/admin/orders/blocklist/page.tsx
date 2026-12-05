import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { loadBlocklist, BLOCK_IP_DAYS } from "@/lib/orders/blocklist";
import { UnblockButton } from "./unblock-button";
import { loadDupRules } from "@/lib/orders/dup-rules";
import { saveDupRules } from "@/lib/orders/blocklist-actions";

export const metadata: Metadata = { title: "Liste noire" };
export const dynamic = "force-dynamic";

export default async function BlocklistPage() {
  await requireRole(["super_admin", "admin", "manager"]);
  const [entries, dup] = await Promise.all([loadBlocklist(), loadDupRules()]);
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-bold">🚫 Liste noire clients</h1>
        <p className="text-sm text-muted-foreground">
          Commandes refusées en silence (le client voit « commande reçue ») : rien n&apos;est enregistré et aucun pixel n&apos;est envoyé.
          Numéro bloqué pour toujours, IP pendant {BLOCK_IP_DAYS} jours. Pour bloquer : bouton « Bloquer ce client » sur une commande.
        </p>
      </div>
      <div className="rounded-xl border bg-card divide-y">
        {entries.length === 0 && <p className="p-4 text-sm text-muted-foreground">Aucun client bloqué.</p>}
        {entries.map((e) => (
          <div key={e.phone} className="flex items-center justify-between gap-3 p-3 text-sm">
            <div>
              <div className="font-mono font-medium">{e.phone}</div>
              <div className="text-xs text-muted-foreground">
                {e.name ?? "—"} · {e.orderNumber ?? ""} · {new Date(e.at).toLocaleDateString("fr-MA")}
              </div>
            </div>
            <UnblockButton phone={e.phone} />
          </div>
        ))}
      </div>
      <form action={saveDupRules} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
        <h2 className="font-bold">🔁 Anti-doublon (même client, même produit, autre numéro)</h2>
        <p className="text-xs text-muted-foreground">Signes : même appareil (cookie Meta), même IP + même navigateur, ou même nom + même ville, sur une commande encore en cours du même produit. La commande est créée mais marquée « Doublon probable » (pas de Purchase Meta) ; la confirmatrice choisit Fusionner ou Garder. Un autre produit passe normalement.</p>
        <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={dup.enabled} /> Détection active</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="pageCheck" defaultChecked={dup.pageCheck} /> Sur la LP : si le client revient (même téléphone), afficher « عندك طلب ديجا » au lieu du formulaire</label>
        <label className="flex items-center gap-2">Fenêtre <input type="number" name="days" min={1} max={60} defaultValue={dup.days} className="w-16 rounded border px-2 py-1" /> jours</label>
        <button className="rounded-lg bg-primary px-4 py-1.5 text-primary-foreground">Enregistrer</button>
      </form>
      <Link href="/admin/orders" className="text-sm text-primary hover:underline">← Commandes</Link>
    </div>
  );
}
