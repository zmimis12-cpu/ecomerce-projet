import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore, base } from "@/lib/stores/config";
import { getStoreProductCards } from "@/lib/stores/products";

export const revalidate = 300;
export const metadata: Metadata = { title: "المجموعة" };

export default async function Catalogue({ params }: { params: Promise<{ store: string }> }) {
  const s = await getStore((await params).store);
  if (!s) notFound();
  const b = base(s);
  const items = await getStoreProductCards(s.products);
  return (
    <section className="st-w st-sec">
      <h2>المجموعة</h2>
      {items.length === 0 ? <div className="st-empty">المنتجات قريباً</div> : (
        <div className="st-grid">
          {items.map((p, i) => (
            <Link key={p.slug} href={`${b}/montres/${p.slug}`} className="st-card">
              {p.image && <img src={p.image} alt={p.name} width={480} height={600} loading={i < 2 ? "eager" : "lazy"} />}
              <h3>{p.name}</h3><p><span className="st-num">{p.price} DH</span></p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
