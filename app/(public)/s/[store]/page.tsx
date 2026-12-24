import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore, base } from "@/lib/stores/config";
import { getStoreProductCards } from "@/lib/stores/products";

export const revalidate = 300;

export default async function StoreHome({ params }: { params: Promise<{ store: string }> }) {
  const s = await getStore((await params).store);
  if (!s) notFound();
  const b = base(s);
  const items = await getStoreProductCards(s.products);
  return (
    <>
      <section className="st-hero">
        {s.heroImage && <img src={s.heroImage} alt={s.name} width={900} height={1125} fetchPriority="high" />}
        <div className="st-hero-t">
          <h1 className="st-h1" dir="auto">{s.heroTitle || s.name}</h1>
          {s.heroText && <p className="st-lead" dir="auto">{s.heroText}</p>}
          <Link href={`${b}/montres`} className="st-btn">اكتشف المجموعة</Link>
        </div>
      </section>
      <section className="st-w st-sec">
        <h2>المجموعة</h2>
        {items.length === 0 ? <div className="st-empty">المنتجات قريباً</div> : (
          <div className="st-grid">
            {items.map((p) => (
              <Link key={p.slug} href={`${b}/montres/${p.slug}`} className="st-card">
                {p.image && <img src={p.image} alt={p.name} width={480} height={600} loading="lazy" />}
                <h3>{p.name}</h3><p><span className="st-num">{p.price} DH</span></p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
