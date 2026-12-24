"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatMad } from "./format";
import type { Product } from "./demo-catalog";

export function MtCollection({ products, b }: { products: Product[]; b: string }) {
  const sp = useSearchParams();
  const active = sp.get("c") || "all";
  const q = sp.get("q") || "";
  const [sortBy, setSortBy] = useState<"default" | "price_asc" | "price_desc">("default");
  const list = useMemo(() => {
    const l = products.filter((p) => {
      if (active !== "all" && !(p.categories ?? [p.category]).includes(active)) return false;
      if (q.trim() && !p.name.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
    if (sortBy === "price_asc") return [...l].sort((a, c) => a.priceMad - c.priceMad);
    if (sortBy === "price_desc") return [...l].sort((a, c) => c.priceMad - a.priceMad);
    return l;
  }, [products, active, q, sortBy]);
  return (
    <section className="max-w-7xl mx-auto px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="font-serif-display text-3xl font-semibold capitalize">{active === "all" ? "Toutes les montres" : active}</h1>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="border border-[#E4DFD5] bg-white px-3 py-2 text-xs">
          <option value="default">Tri par défaut</option>
          <option value="price_asc">Prix croissant</option>
          <option value="price_desc">Prix décroissant</option>
        </select>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-[#6B6860] py-12 text-center border border-[#E4DFD5] bg-white">Aucun produit trouvé pour cette recherche.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {list.map((p) => (
            <article key={p.id} className="bg-white border border-[#E4DFD5]">
              <Link href={`${b}/montres/${p.slug}`} className="block w-full aspect-square overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.images[0]} alt={p.name} className="w-full h-full object-cover" />
              </Link>
              <div className="p-4 flex items-center justify-between">
                <div>
                  <h2 className="font-medium text-sm">{p.name}</h2>
                  <p className="font-semibold text-sm mt-1">{formatMad(p.priceMad)}</p>
                </div>
                <Link href={`${b}/montres/${p.slug}`} className="bg-[#141414] text-white px-3 py-2 text-xs uppercase">Voir</Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
