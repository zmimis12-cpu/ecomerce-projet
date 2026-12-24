import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Cormorant_Garamond, IBM_Plex_Sans_Arabic } from "next/font/google";
import { getStore, base } from "@/lib/stores/config";
import { StorePixel } from "@/components/stores/store-pixel";

export const revalidate = 300;
const serif = Cormorant_Garamond({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--st-serif", display: "swap" });
const sans = IBM_Plex_Sans_Arabic({ subsets: ["arabic", "latin"], weight: ["400", "500", "600"], variable: "--st-sans", display: "swap" });

export async function generateMetadata({ params }: { params: Promise<{ store: string }> }): Promise<Metadata> {
  const s = await getStore((await params).store);
  if (!s) return {};
  return { title: { default: `${s.name} — ${s.tagline}`, template: `%s — ${s.name}` }, description: `${s.name} — ${s.tagline}. ${s.paymentNote}.`,
    robots: s.live ? { index: true, follow: true } : { index: false, follow: false } };
}

export default async function StoreLayout({ children, params }: { children: ReactNode; params: Promise<{ store: string }> }) {
  const s = await getStore((await params).store);
  if (!s) notFound();
  const b = base(s);
  const wa = (s.whatsapp ?? "").replace(/[^\d]/g, "");
  const waHref = wa ? `https://wa.me/${wa.startsWith("0") ? `212${wa.slice(1)}` : wa}` : "";
  return (
    <div className={`st ${serif.variable} ${sans.variable}`} dir="rtl" lang="ar"
      style={{ ["--bg" as string]: s.theme.bg, ["--fg" as string]: s.theme.fg, ["--ac" as string]: s.theme.accent, ["--mu" as string]: s.theme.muted, ["--ln" as string]: s.theme.line }}>
      <style>{CSS}</style>
      <header className="st-h">
        <Link href={b || "/"} className="st-brand" aria-label={s.name}>{s.logo ? <img src={s.logo} alt={s.name} height={28} /> : s.name}</Link>
        <nav className="st-nav"><Link href={`${b}/montres`}>المنتجات</Link>{waHref && <a href={waHref} rel="noopener">واتساب</a>}</nav>
      </header>
      <main>{children}</main>
      <footer className="st-f">
        <div className="st-brand">{s.name}</div>
        <p>{s.paymentNote} · {s.deliveryNote}</p>
        {waHref && <p><a href={waHref} rel="noopener">تواصل عبر واتساب</a></p>}
        <p className="st-c">© {new Date().getFullYear()} {s.name}</p>
      </footer>
      <StorePixel pixelId={s.pixelId} tiktokPixelId={s.tiktokPixelId} />
    </div>
  );
}

const CSS = `
.st{--r:2px;background:var(--bg);color:var(--fg);font-family:var(--st-sans),system-ui,sans-serif;min-height:100vh;line-height:1.7;font-size:16px}
.st *{box-sizing:border-box}.st a{color:inherit;text-decoration:none}.st img{display:block;max-width:100%}
.st-h{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;border-bottom:1px solid var(--ln);position:sticky;top:0;background:var(--bg);z-index:20}
.st-brand{font-family:var(--st-serif),serif;font-size:22px;letter-spacing:.22em;text-transform:uppercase;font-weight:500}
.st-nav{display:flex;gap:18px;font-size:14px;color:var(--mu)}
.st-nav a:hover,.st-f a:hover{color:var(--fg);text-decoration:underline;text-underline-offset:4px}
.st-f{border-top:1px solid var(--ln);padding:40px 20px 48px;margin-top:72px;text-align:center;color:var(--mu);font-size:14px}
.st-f .st-brand{color:var(--fg);margin-bottom:12px}.st-c{margin-top:18px;font-size:12px}
.st-w{max-width:1120px;margin:0 auto;padding:0 20px}
.st-hero{position:relative}.st-hero img{width:100%;height:auto;aspect-ratio:4/5;object-fit:cover}
.st-hero-t{padding:40px 20px 8px;max-width:640px;margin:0 auto;text-align:center}
.st-h1{font-family:var(--st-serif),serif;font-weight:500;font-size:clamp(34px,8vw,64px);line-height:1.1;letter-spacing:.01em;margin:0 0 14px}
.st-lead{color:var(--mu);margin:0 0 24px}
.st-btn{display:inline-block;border:1px solid var(--fg);padding:13px 30px;font-size:15px;letter-spacing:.04em;border-radius:var(--r);background:var(--fg);color:var(--bg)!important;transition:opacity .2s}
.st-btn:hover{opacity:.85}.st-btn.o{background:transparent;color:var(--fg)!important}
.st-sec{padding-top:56px}.st-sec h2{font-family:var(--st-serif),serif;font-weight:500;font-size:28px;margin:0 0 24px}
.st-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:28px 14px}
@media(min-width:760px){.st-grid{grid-template-columns:repeat(3,1fr);gap:40px 24px}}
.st-card img{width:100%;aspect-ratio:4/5;object-fit:cover;background:var(--ln)}
.st-card h3{font-weight:500;font-size:15px;margin:12px 0 2px}.st-card p{margin:0;color:var(--mu);font-size:14px}
.st-empty{color:var(--mu);padding:40px 0;text-align:center;border-top:1px solid var(--ln);border-bottom:1px solid var(--ln)}
.st-pp{display:grid;gap:0}@media(min-width:900px){.st-pp{grid-template-columns:1.1fr 1fr;gap:56px;align-items:start;max-width:1120px;margin:0 auto;padding:32px 20px 0}}
.st-gal{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:2px;-webkit-overflow-scrolling:touch;scrollbar-width:none}.st-gal::-webkit-scrollbar{display:none}
.st-gal img{flex:0 0 100%;scroll-snap-align:start;width:100%;aspect-ratio:4/5;object-fit:cover;background:var(--ln)}
.st-info{padding:28px 20px 0}.st-info h1{font-family:var(--st-serif),serif;font-weight:500;font-size:clamp(28px,6vw,40px);line-height:1.15;margin:0 0 8px}
.st-price{font-size:22px;margin:0 0 6px;font-variant-numeric:lining-nums}.st-sub{color:var(--mu);margin:0 0 22px}
.st-spec{margin:28px 0 0;border-top:1px solid var(--ln)}.st-spec h3{font-size:13px;letter-spacing:.08em;color:var(--mu);font-weight:500;margin:20px 0 6px}
.st-spec ul{list-style:none;padding:0;margin:0}.st-spec li{padding:9px 0;border-bottom:1px solid var(--ln);font-size:15px}
.st-order{margin-top:36px;padding-top:28px;border-top:1px solid var(--fg)}.st-order h2{font-family:var(--st-serif),serif;font-weight:500;font-size:24px;margin:0 0 4px}
.st-faq details{border-bottom:1px solid var(--ln);padding:14px 0}.st-faq summary{cursor:pointer;font-weight:500}.st-faq p{margin:8px 0 0;color:var(--mu)}
/* Formulaire COD (composant GestionPro) habillé dans le style de la marque : angles droits, filets, bouton encre */
.st-order form{font-family:var(--st-sans),system-ui,sans-serif}
.st-order input,.st-order select{border-radius:var(--r)!important;border:1px solid var(--ln)!important;background:transparent!important;box-shadow:none!important;color:var(--fg)!important;font-family:inherit!important;min-height:50px}
.st-order input:focus,.st-order select:focus{border-color:var(--fg)!important;outline:none}
.st-order .sp-submit{background:var(--fg)!important;border:1px solid var(--fg)!important;border-radius:var(--r)!important;box-shadow:none!important;animation:none!important;font-family:inherit!important}
.st-order .sp-submit *{color:var(--bg)!important;text-shadow:none!important;font-family:inherit!important;letter-spacing:.02em}
.st-order p{font-family:inherit!important}
.st-num{direction:ltr;unicode-bidi:isolate;display:inline-block}
@media(prefers-reduced-motion:reduce){.st *{transition:none!important}}
`;
