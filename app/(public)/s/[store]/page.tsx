import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore, base } from "@/lib/stores/config";
import { getStoreProductCards } from "@/lib/stores/products";
import { T } from "@/lib/stores/i18n";
import { ProductCard } from "@/components/stores/store-ui";

export const revalidate = 300;

export default async function StoreHome({ params }: { params: Promise<{ store: string }> }) {
  const s = await getStore((await params).store);
  if (!s) notFound();
  const b = base(s), t = T[s.lang];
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
              <Link href={`${b}/montres`} className="st-btn">{t.discover} →</Link>
              {s.story && <Link href={`${b}/#story`} className="st-btn o">{s.heroCta2 || t.ourStory}</Link>}
            </div>
          </div>
          {fan.length > 0 && (
            <div className="st-fan" aria-hidden="true">
              {fan.map((p, i) => (
                <div key={p.slug}><img src={p.image!} alt="" width={420} height={520} {...(i === 1 ? { fetchPriority: "high" as const } : { loading: "eager" as const })} />
                  {i === 1 && <b><span>{p.name}</span><span className="st-num">{p.price} DH</span></b>}</div>
              ))}
            </div>
          )}
        </div>
      </section>

      {s.specs.length > 0 && <div className="st-specs">{s.specs.slice(0, 4).map((x, i) => <div key={i}><b>{x.v}</b><span>{x.l}</span></div>)}</div>}

      {s.marquee.length > 0 && (
        <div className="st-mq" aria-hidden="true"><div className="st-mq-t">
          {[0, 1].map((k) => <span key={k}>{s.marquee.map((w, i) => <span key={i}>{thumbs.length > 0 && <img src={thumbs[i % thumbs.length].image!} alt="" width={76} height={76} loading="lazy" />}{w}</span>)}</span>)}
        </div></div>
      )}

      {s.collections.length > 0 && (
        <section className="st-w st-sec" id="collections">
          <span className="st-eye">{t.collections}</span>
          <h2>{s.collections.length > 0 ? (s.lang === "fr" ? "Un style pour chaque poignet." : "أسلوب لكل معصم.") : ""}</h2>
          <div className="st-car">
            {s.collections.map((c) => {
              const img = c.image || items.find((p) => c.products.includes(p.slug))?.image;
              return (
                <Link key={c.slug} href={`${b}/montres?c=${c.slug}`} className="st-col">
                  <h3>{c.name}</h3><small>{c.products.length} {t.models}</small>
                  {img && <img src={img} alt={c.name} width={300} height={300} loading="lazy" />}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section className="st-w st-sec">
        <span className="st-eye">{t.watches}</span>
        <h2>{t.allWatches}</h2>
        {items.length === 0 ? <div className="st-empty">{t.soon}</div> : (
          <div className="st-grid">{items.slice(0, 8).map((p, i) => <ProductCard key={p.slug} p={p} b={b} eager={i < 2} />)}</div>
        )}
        {items.length > 8 && <p style={{ marginTop: 28 }}><Link href={`${b}/montres`} className="st-btn d">{t.allWatches} →</Link></p>}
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

      <section className="st-w"><div className="st-cta"><h2>{t.cta}</h2><Link href={`${b}/montres`} className="st-btn">{t.discover} →</Link></div></section>
    </>
  );
}
