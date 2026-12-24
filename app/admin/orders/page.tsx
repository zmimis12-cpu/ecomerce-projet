import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/session";
import { getOrders } from "@/lib/orders/queries";
import { OrderList } from "@/components/orders/order-list";
import { ImportBonRetourButton } from "@/components/orders/import-bon-retour-button";
import { ExportCashPaidButton } from "@/components/orders/export-cash-paid-button";
import { hasRole } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Commandes" };
export const dynamic = "force-dynamic";

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ store?: string }> }) {
  const session = await requireRole([
    "super_admin", "admin", "manager", "call_center_agent", "finance", "viewer"
  ]);
  const isAgent   = session.role === "call_center_agent";

  // CC agents → redirect to their dedicated call center queue
  if (isAgent) {
    const { redirect } = await import("next/navigation");
    redirect("/admin/call-center/orders");
  }

  const canManage = hasRole(session.role, ["super_admin", "admin", "manager"]);
  const { orders: allOrders } = await getOrders({}, isAgent, session.authId);
  // Boutiques (multi-store) : metadata.store = slug de la marque ; absent = Hajtek. Vue « toutes » par défaut (consolidée).
  const storeOf = (o: unknown) => String(((o as { metadata?: { store?: string } }).metadata?.store) ?? "hajtek");
  const counts = new Map<string, number>();
  for (const o of allOrders) counts.set(storeOf(o), (counts.get(storeOf(o)) ?? 0) + 1);
  const wanted = (await searchParams).store;
  const orders = wanted && counts.has(wanted) ? allOrders.filter((o) => storeOf(o) === wanted) : allOrders;
  const label = (k: string) => (k === "hajtek" ? "Hajtek Zone" : k === "watch" ? "MONTRELIYA" : k);
  const { readSpeedafConfig } = await import("@/lib/delivery/speedaf/config");
  const speedafEnabled = canManage && (await readSpeedafConfig()).enabled;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Commandes</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {isAgent ? "Vos commandes assignées." : "Toutes les commandes client."}
          </p>
        </div>
        {canManage && <ImportBonRetourButton />}
        {canManage && <ExportCashPaidButton />}
      </div>
      {counts.size > 1 && (
        <div className="flex flex-wrap gap-2 text-xs">
          <Link href="/admin/orders" className={`border px-3 py-1.5 ${!wanted ? "bg-foreground text-background" : ""}`}>Toutes les boutiques ({allOrders.length})</Link>
          {[...counts.entries()].map(([k, n]) => <Link key={k} href={`/admin/orders?store=${k}`} className={`border px-3 py-1.5 ${wanted === k ? "bg-foreground text-background" : ""}`}>{label(k)} ({n})</Link>)}
        </div>
      )}
      <OrderList orders={orders} canManage={canManage} speedafEnabled={speedafEnabled} showSource={hasRole(session.role, ["super_admin", "admin"])} />
    </div>
  );
}
