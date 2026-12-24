import Link from "next/link";
import { COLLECTION_BANNERS, HERO_IMAGE, type Product } from "./demo-catalog";
import { formatMad } from "./format";

export function MtHome({ products, b, demo, hero, heroText }: { products: Product[]; b: string; demo: boolean; hero?: string; heroText?: string }) {
  const col = (c: string) => (c === "all" ? `${b}/montres` : `${b}/montres?c=${c}`);
  const banner = (cat: "homme" | "femme" | "couple") => demo ? COLLECTION_BANNERS[cat] : products.find((p) => p.categories?.includes(cat))?.images[0] ?? COLLECTION_BANNERS[cat];
  return (
    <>
      <section className="bg-[#141414] text-[#F5F3EE]">
        <div className="max-w-7xl mx-auto px-4 py-12 lg:py-20 grid lg:grid-cols-2 gap-8 items-center">
          <div>
            <p className="text-[#B89B65] text-xs uppercase tracking-[0.2em] mb-3">Collection 2026 · Maroc</p>
            <h1 className="font-serif-display text-4xl sm:text-5xl lg:text-6xl font-semibold leading-tight mb-5">L&apos;élégance horlogère, accessible au quotidien.</h1>
            <p className="text-[#E4DFD5] text-sm sm:text-base max-w-md mb-7">{heroText || "Montres pour homme, femme et couple. Commande rapide sans compte, paiement à la livraison."}</p>
            <div className="flex flex-wrap gap-3">
              <Link href={col("homme")} className="bg-[#B89B65] text-[#141414] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.14em]">Montres Homme</Link>
              <Link href={col("femme")} className="border border-[#F5F3EE] text-[#F5F3EE] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.14em]">Montres Femme</Link>
            </div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={hero || (demo ? HERO_IMAGE : products[0]?.images[0] ?? HERO_IMAGE)} alt="MONTRELIYA Hero" fetchPriority="high" className="w-full aspect-[4/3] object-cover border border-[#2a2a2a]" />
        </div>
      </section>
      <section className="max-w-7xl mx-auto px-4 py-12">
        <div className="grid sm:grid-cols-3 gap-4 mb-12">
          {(["homme", "femme", "couple"] as const).map((cat) => (
            <Link key={cat} href={col(cat)} className="border border-[#E4DFD5] bg-white overflow-hidden text-left">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={banner(cat)} alt={`Collection ${cat}`} className="w-full aspect-square object-cover" />
              <div className="p-3 text-xs uppercase tracking-[0.14em] font-semibold">Collection {cat}</div>
            </Link>
          ))}
        </div>
        <div className="flex items-end justify-between border-b border-[#E4DFD5] pb-3 mb-6">
          <h2 className="font-serif-display text-3xl font-semibold">Catalogue</h2>
          <Link href={col("all")} className="text-xs uppercase underline">Voir tout</Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {products.map((p) => (
            <article key={p.id} className="bg-white border border-[#E4DFD5] flex flex-col">
              <Link href={`${b}/montres/${p.slug}`} className="aspect-square overflow-hidden block w-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.images[0]} alt={p.name} loading="lazy" className="w-full h-full object-cover" />
              </Link>
              <div className="p-4 flex-1 flex flex-col justify-between">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.12em] text-[#6B6860]">{p.category}</p>
                  <h3 className="font-medium text-base">{p.name}</h3>
                  <p className="text-xs text-[#6B6860] mb-3">{p.subtitle}</p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-[#E4DFD5]">
                  <span className="font-semibold">{formatMad(p.priceMad)}</span>
                  <Link href={`${b}/montres/${p.slug}`} className="bg-[#141414] text-white px-4 py-2 text-[11px] uppercase tracking-[0.1em]">Commander</Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
