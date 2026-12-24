import Link from "next/link";
import type { StoreProduct } from "@/lib/stores/products";
import type { StoreConfig } from "@/lib/stores/config";
import { T } from "@/lib/stores/i18n";

export function ProductCard({ p, b, eager }: { p: StoreProduct; b: string; eager?: boolean }) {
  return (
    <Link href={`${b}/montres/${p.slug}`} className="st-card">
      <div className="st-card-i">{p.image && <img src={p.image} alt={p.name} width={480} height={480} loading={eager ? "eager" : "lazy"} />}</div>
      <div className="st-cb">
        <div>{p.collection && <span className="st-eye">{p.collection}</span>}<h3>{p.name}</h3></div>
        <div className="st-cf"><b className="st-num">{p.price} MAD</b><span className="k">Commander</span></div>
      </div>
    </Link>
  );
}

export function FilterPills({ s, b, current, items }: { s: StoreConfig; b: string; current?: string; items: StoreProduct[] }) {
  if (!s.collections.length) return null;
  const t = T[s.lang];
  return (
    <div className="st-pills" role="navigation">
      <Link href={`${b}/montres`} className={!current ? "on" : ""}>{t.all} <i>{items.length}</i></Link>
      {s.collections.map((c) => <Link key={c.slug} href={`${b}/montres?c=${c.slug}`} className={current === c.slug ? "on" : ""}>{c.name} <i>{c.products.length}</i></Link>)}
    </div>
  );
}
