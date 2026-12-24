import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getStores } from "@/lib/stores/config";
import { StoresEditor } from "./stores-editor";

export const metadata: Metadata = { title: "Boutiques marques" };
export const dynamic = "force-dynamic";

export default async function StoresPage() {
  await requireRole(["super_admin", "admin"]);
  const [stores, { data }] = await Promise.all([
    getStores(),
    supabaseAdmin.from("landing_pages").select("slug, title, is_active").order("created_at", { ascending: false }).limit(300),
  ]);
  const pages = ((data ?? []) as { slug: string; title: string | null; is_active: boolean }[]).map((p) => ({ slug: p.slug, title: p.title ?? p.slug, active: p.is_active }));
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-bold">🏬 Boutiques marques</h1>
        <p className="text-sm text-muted-foreground">
          Boutiques indépendantes (autre marque, autre domaine) sur le même back-office. Un produit = une landing page (créée dans « Landing pages », modèle SHOP) ajoutée à la liste de la boutique.
          Domaine : à ajouter dans Vercel + variable <code>STORE_HOSTS</code>. Tant que « En ligne » est décoché, la boutique reste invisible (aperçu : /s/&lt;slug&gt;).
        </p>
      </div>
      <StoresEditor initial={stores} pages={pages} />
    </div>
  );
}
