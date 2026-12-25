import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getStore, base } from "@/lib/stores/config";
import { getStoreProductCards } from "@/lib/stores/products";
import { T } from "@/lib/stores/i18n";
import { ProductCard, FilterPills } from "@/components/stores/store-ui";
import { MtV3 } from "@/components/montreliya/v3";

export async function generateMetadata({ params }: { params: Promise<{ store: string }> }): Promise<Metadata> {
  const s = await getStore((await params).store);
  return { title: { absolute: `Collection — ${s?.name ?? ""}` } };
}

export default async function Catalogue({ params, searchParams }: { params: Promise<{ store: string }>; searchParams: Promise<{ c?: string }> }) {
  const s = await getStore((await params).store);
  if (!s) notFound();
  const c = (await searchParams).c;
  const b = base(s), t = T[s.lang];
  if (s.design !== "classic") return <MtV3 />;
  const all = await getStoreProductCards(s.products, s.collections);
  const col = s.collections.find((x) => x.slug === c);
  const items = col ? all.filter((p) => col.products.includes(p.slug)) : all;
  return (
    <section className="st-w st-sec">
      <span className="st-eye">{t.watches}</span>
      <h2>{col?.name ?? t.allWatches}</h2>
      <FilterPills s={s} b={b} current={col?.slug} items={all} />
      {items.length === 0 ? <div className="st-empty">{t.soon}</div> : (
        <div className="st-grid">{items.map((p, i) => <ProductCard key={p.slug} p={p} b={b} eager={i < 2} />)}</div>
      )}
    </section>
  );
}
