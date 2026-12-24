import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore, base } from "@/lib/stores/config";
import { getStoreProductCards } from "@/lib/stores/products";
import { T } from "@/lib/stores/i18n";
import { ProductCard } from "@/components/stores/store-ui";
import { getMtCatalog } from "@/lib/stores/mt-catalog";
import { MtHome } from "@/components/montreliya/mt-home";

export const revalidate = 300;

export default async function StoreHome({ params }: { params: Promise<{ store: string }> }) {
  const s = await getStore((await params).store);
  if (!s) notFound();
  const b = base(s), t = T[s.lang];
  if (s.design !== "classic") { const cat = await getMtCatalog(s); return <MtHome products={cat.products} b={b} demo={cat.demo} hero={s.heroImage} heroText={s.heroText} />; }
  const items = await getStoreProductCards(s.products, s.collections);
  const fan = items.filter((p) => p.image).slice(0, 3);
  const featured = items.find((p) => p.slug === s.featured) ?? null;
  const thumbs = items.filter((p) => p.image);
  return (
    <>
      <section className="st-hero">
        <div className="st-hero-g">
          <div>
            {s.eyebrow && <span className="st-eye">{s.eyebrow}</span>}
            <h1 className="st-h1" dir="auto">{s.heroTitle || s.name}</h1>
            {s.heroText && <p className="st-lead" dir="auto">{s.heroText}</p>}
            <div className="st-btns">
              {s.collections.slice(0, 2).map((c, i) => <Link key={c.slug} href={`${b}/montres?c=${c.slug}`} className={i ? "st-btn o" : "st-btn"}>{s.lang === "fr" ? `Montres ${c.name}` : c.name}</Link>)}
              {s.collections.length === 0 && <Link href={`${b}/montres`} className="st-btn">{t.discover} →</Link>}
            </div>
          </div>
          {fan[0] && <div className="st-hero-i"><img src={fan[0].image!} alt={fan[0].name} width={720} height={540} fetchPriority="high" /></div>}
        </div>
      </section>

      {s.specs.length > 0 && <div className="st-specs">{s.specs.slice(0, 4).map((x, i) => <div key={i}><b>{x.v}</b><span>{x.l}</span></div>)}</div>}

      {s.marquee.length > 0 && (
        <div className="st-mq" aria-hidden="true"><div className="st-mq-t">
          {[0, 1].map((k) => <span key={k}>{s.marquee.map((w, i) => <span key={i}>{thumbs.length > 0 && <img src={thumbs[i % thumbs.length].image!} alt="" width={76} height={76} loading="lazy" />}{w}</span>)}</span>)}
        </div></div>
      )}

      <section className="st-hs">
        <div className="st-hs-h"><h2>{s.lang === "fr" ? "Sélection Populaire" : t.allWatches}</h2><Link href={`${b}/montres`}>{s.lang === "fr" ? "Voir tout" : t.all}</Link></div>
        {items.length === 0 ? <div className="st-empty">{t.soon}</div> : (
          <div className="st-grid">{items.slice(0, 6).map((p, i) => <ProductCard key={p.slug} p={p} b={b} eager={i < 2} />)}</div>
        )}
        
      </section>

      {featured && (
        <section className="st-w st-sec">
          <div className="st-feat">
            <div className="st-feat-i">{featured.image && <img src={featured.image} alt={featured.name} width={600} height={600} loading="lazy" />}</div>
            <div className="st-feat-t">
              <span className="st-eye" style={{ color: "#a1a1aa" }}>{t.featured}</span>
              <h3>{featured.name}</h3>
              <p className="pr"><span className="st-num">{featured.price} DH</span></p>
              <div className="st-btns"><Link href={`${b}/montres/${featured.slug}#order`} className="st-btn">{t.order}</Link><Link href={`${b}/montres/${featured.slug}`} className="st-btn o">{t.details}</Link></div>
            </div>
          </div>
        </section>
      )}

      {s.commitments.length > 0 && (
        <section className="st-w st-sec"><span className="st-eye">{t.commitments}</span><h2 style={{ marginBottom: 20 }}>{t.commitments}</h2>
          <div className="st-com">{s.commitments.slice(0, 4).map((c, i) => <div key={i}><b>{c.t}</b><span>{c.d}</span></div>)}</div></section>
      )}

      {s.story && <section className="st-w st-sec" id="story"><span className="st-eye">{t.story}</span><p className="st-story" dir="auto">{s.story}</p></section>}

      {s.faq.length > 0 && (
        <section className="st-w st-sec"><span className="st-eye">{t.faq}</span><h2>{t.faq}</h2>
          <div className="st-faq">{s.faq.map((f, i) => <details key={i}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div></section>
      )}

    </>
  );
}
