import { notFound } from "next/navigation";
import { getStore } from "@/lib/stores/config";
import { getMtCatalog } from "@/lib/stores/mt-catalog";
import { MontreliyaApp } from "@/components/montreliya/app";

export const revalidate = 300;

export default async function Legal({ params }: { params: Promise<{ store: string; page: string }> }) {
  const { store, page } = await params;
  const s = await getStore(store);
  const l = s?.legal.find((x) => x.slug === page);
  if (!s || !l) notFound();
  if (s.design !== "classic") { const cat = await getMtCatalog(s); return <MontreliyaApp products={cat.products} pixelId={s.pixelId} tiktokPixelId={s.tiktokPixelId} initialRoute={{ page: "info" }} />; }
  return <article className="st-leg"><h1>{l.title}</h1><p>{l.body}</p></article>;
}
