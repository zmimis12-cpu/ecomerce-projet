import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus_Jakarta_Sans, IBM_Plex_Sans_Arabic, Cormorant_Garamond } from "next/font/google";
import { getStore, base } from "@/lib/stores/config";
import { T } from "@/lib/stores/i18n";
import { StorePixel } from "@/components/stores/store-pixel";

export const revalidate = 300;
const dm = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--st-dm", display: "swap" });
const serif = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--st-serif", display: "swap" });
const ar = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600"], variable: "--st-ar", display: "swap" });

export async function generateMetadata({ params }: { params: Promise<{ store: string }> }): Promise<Metadata> {
  const s = await getStore((await params).store);
  if (!s) return {};
  const mt = s.design !== "classic";
  return {
    title: { absolute: `${s.name} — ${s.tagline}` }, description: `${s.name} — ${s.tagline}. ${s.paymentNote}.`,
    applicationName: s.name, openGraph: { siteName: s.name, title: `${s.name} — ${s.tagline}`, type: "website", ...(mt ? { images: [{ url: "https://www.montreliya.com/assets/brand/montreliya-og.jpg", width: 1200, height: 630 }] } : {}) },
    ...(mt ? { icons: { icon: [{ url: "/assets/brand/montreliya-favicon.svg", type: "image/svg+xml" }, { url: "/assets/brand/montreliya-icon-512.png", sizes: "512x512", type: "image/png" }], shortcut: "/assets/brand/montreliya-favicon.svg", apple: "/assets/brand/montreliya-apple-touch.png" } } : {}),
    robots: s.live ? { index: true, follow: true } : { index: false, follow: false } };
}

export default async function StoreLayout({ children, params }: { children: ReactNode; params: Promise<{ store: string }> }) {
  const s = await getStore((await params).store);
  if (!s) notFound();
  const b = base(s), t = T[s.lang];
  if (s.design !== "classic") {
    return (<div className={`${dm.variable} ${serif.variable}`}>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" precedence="default" />
      <link rel="stylesheet" href="/assets/montreliya/mt.css" precedence="default" />
      {children}<StorePixel pixelId={s.pixelId} tiktokPixelId={s.tiktokPixelId} /></div>);
  }
  const wa = (s.whatsapp ?? "").replace(/[^\d]/g, "");
  const waHref = wa ? `https://wa.me/${wa.startsWith("0") ? `212${wa.slice(1)}` : wa}` : "";
  const nav = [...s.collections.map((c) => [c.name, `${b}/montres?c=${c.slug}`]), [t.watches, `${b}/montres`], ...(s.story ? [[t.story, `${b}/#story`]] : [])] as [string, string][];
  return (
    <div className={`st ${s.lang === "fr" ? "st-fr" : ""} ${dm.variable} ${ar.variable} ${serif.variable}`} dir={s.lang === "ar" ? "rtl" : "ltr"} lang={s.lang}
      style={{ ["--bg" as string]: s.theme.bg, ["--fg" as string]: s.theme.fg, ["--ac" as string]: s.theme.accent, ["--mu" as string]: s.theme.muted, ["--ln" as string]: s.theme.line }}>
      <style>{CSS}</style>
      <div className="st-ann">{s.announcement || `${s.deliveryNote} · ${s.paymentNote}`}</div>
      <header className="st-h">
        <Link href={b || "/"} className="st-brand" aria-label={s.name}>{s.logo ? <img src={s.logo} alt={s.name} height={26} /> : <><svg viewBox="8 8 56 56" width="30" height="30" aria-hidden="true" style={{flex:"none"}}><circle cx="36" cy="36" r="24" fill="none" stroke="currentColor" strokeWidth="3.5"/><path d="M36 16v5M36 51v5M16 36h5M51 36h5" stroke="currentColor" strokeWidth="3" strokeLinecap="square"/><path d="M36 36L24 27M36 36L49 25" stroke="#B89B65" strokeWidth="3.6" strokeLinecap="round"/><circle cx="36" cy="36" r="3" fill="#B89B65"/></svg><span>{s.name}</span></>}</Link>
        <nav className="st-nav" aria-label="main">{nav.map(([l, h]) => <Link key={h} href={h}>{l}</Link>)}</nav>
        <Link href={`${b}/montres`} className="st-ic" aria-label={t.watches}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 016 0v2"/></svg></Link>
        <details className="st-menu"><summary aria-label="menu"><span /><span /></summary>
          <div>{nav.map(([l, h]) => <Link key={h} href={h}>{l}</Link>)}{waHref && <a href={waHref} rel="noopener">{t.contact}</a>}</div></details>
      </header>
      <main>{children}</main>
      <footer className="st-f">
        <div className="st-w st-fr2"><p className="st-fn">{s.name} · {s.domains[0]?.replace(/^www\./, "")}</p><p>{s.paymentNote} partout au Maroc · © {new Date().getFullYear()}</p></div>
        {(s.legal.length > 0 || waHref) && <div className="st-w st-fl">{s.legal.map((l) => <Link key={l.slug} href={`${b}/infos/${l.slug}`}>{l.title}</Link>)}{waHref && <a href={waHref} rel="noopener">{t.whatsapp}</a>}</div>}
      </footer>
      <StorePixel pixelId={s.pixelId} tiktokPixelId={s.tiktokPixelId} />
    </div>
  );
}

const CSS = `
.st{--r:14px;background:var(--bg);color:var(--fg);font-family:var(--st-dm),var(--st-ar),system-ui,sans-serif;min-height:100vh;line-height:1.6;font-size:16px;-webkit-text-size-adjust:100%}
.st *{box-sizing:border-box}.st a{color:inherit;text-decoration:none}.st img{display:block;max-width:100%}
.st-ann{background:#0F0F11;color:#CBB47B;text-align:center;font-size:13px;padding:8px 16px;font-weight:500}
.st-h{background:#000;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:20px;padding:18px max(20px,calc((100vw - 1240px)/2));position:sticky;top:0;z-index:30}
.st-brand{display:inline-flex;align-items:center;gap:10px;font-size:18px;letter-spacing:.32em;text-transform:uppercase;font-weight:500}
.st-nav{display:none;gap:34px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#d4d4d8}
.st-nav a:hover{color:#fff}
.st-menu{position:relative}.st-menu summary{list-style:none;cursor:pointer;width:40px;height:40px;display:flex;flex-direction:column;justify-content:center;gap:7px;align-items:flex-end}
.st-menu summary::-webkit-details-marker{display:none}.st-menu summary span{display:block;width:24px;height:1.5px;background:#fff}
.st-menu[open]>div{position:absolute;inset-inline-end:0;top:46px;background:#0b0b0d;border:1px solid #26262b;border-radius:var(--r);padding:10px;min-width:200px;display:flex;flex-direction:column}
.st-menu[open]>div a{padding:12px 14px;font-size:14px;color:#e4e4e7}
@media(min-width:900px){.st-nav{display:flex}.st-menu{display:none}}
.st-w{max-width:1240px;margin:0 auto;padding:0 20px}
.st-eye{display:block;font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--mu);font-weight:500}
.st-hero{background:radial-gradient(120% 90% at 85% 20%,#0c0c1c 0%,#000 60%);color:#fff;overflow:hidden}
.st-hero-g{display:grid;gap:28px;padding:44px 20px 56px;max-width:1240px;margin:0 auto}
@media(min-width:900px){.st-hero-g{grid-template-columns:1.1fr 1fr;align-items:center;padding:84px 20px 96px}}
.st-hero .st-eye{color:#a1a1aa;margin-bottom:18px}
.st-h1{font-family:var(--st-serif),var(--st-dm),var(--st-ar),serif;font-weight:500;font-size:clamp(54px,13vw,132px);line-height:.9;margin:0 0 22px}
.st-fr .st-h1{letter-spacing:-.05em}
.st-hero p.st-lead{color:#c4c4cc;max-width:460px;font-size:18px;margin:0 0 30px}
.st-btns{display:flex;flex-wrap:wrap;gap:12px}
.st-btn{display:inline-flex;align-items:center;gap:10px;background:var(--ac);color:#0F0F11!important;border-radius:999px;padding:15px 30px;font-size:13px;letter-spacing:.1em;text-transform:uppercase;font-weight:600;border:1px solid var(--ac);transition:filter .2s}
.st-btn:hover{filter:brightness(1.12)}.st-btn.o{background:transparent;border-color:#52525b}.st-btn.d{background:var(--fg);border-color:var(--fg)}
.st-fan{position:relative;height:360px;max-width:520px;width:100%;margin:0 auto}
@media(min-width:900px){.st-fan{height:520px}}
.st-fan>div{position:absolute;top:0;bottom:0;width:58%;background:#151517;border-radius:26px;padding:18px 16px 70px;display:flex;align-items:center;justify-content:center}
.st-fan>div img{max-height:100%;object-fit:contain;width:auto}
.st-fan>div:nth-child(1){inset-inline-start:0;transform:translateY(24px) rotate(-5deg) scale(.9);opacity:.75}
.st-fan>div:nth-child(2){inset-inline-start:21%;z-index:2}
.st-fan>div:nth-child(3){inset-inline-end:0;transform:translateY(24px) rotate(5deg) scale(.9);opacity:.75}
.st-fan b{position:absolute;bottom:16px;inset-inline:16px;background:#fff;color:#000;border-radius:999px;padding:9px 16px;font-size:13px;font-weight:500;display:flex;justify-content:space-between;gap:10px}
.st-specs{display:grid;grid-template-columns:repeat(2,1fr);border-bottom:1px solid var(--ln);max-width:1240px;margin:0 auto}
@media(min-width:900px){.st-specs{grid-template-columns:repeat(4,1fr)}}
.st-specs div{padding:26px 20px;border-inline-end:1px solid var(--ln)}.st-specs b{display:block;font-size:26px;font-weight:500;letter-spacing:-.02em}.st-specs span{font-size:13px;color:var(--mu)}
.st-mq{overflow:hidden;border-bottom:1px solid var(--ln);direction:ltr}
.st-mq-t{display:flex;gap:44px;align-items:center;width:max-content;padding:22px 0;animation:stmq 40s linear infinite}
.st-mq-t span{display:flex;align-items:center;gap:44px;font-size:clamp(34px,6vw,68px);font-weight:500;letter-spacing:-.04em;white-space:nowrap}
.st-mq-t img{width:76px;height:76px;border-radius:50%;object-fit:cover;background:#eef;flex:none}
@keyframes stmq{to{transform:translateX(-50%)}}
.st-sec{padding:72px 0 0}.st-sec h2{font-size:clamp(34px,6vw,58px);font-weight:500;line-height:1;margin:10px 0 28px}.st-fr .st-sec h2{letter-spacing:-.045em}
.st-car{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:6px;scrollbar-width:none}.st-car::-webkit-scrollbar{display:none}
.st .st-col{flex:0 0 min(78%,300px);scroll-snap-align:start;background:#17171a;color:#fff;border-radius:24px;aspect-ratio:3/4;position:relative;overflow:hidden;padding:22px}
.st-col h3{font-size:24px;font-weight:500;margin:0}.st-col small{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#a1a1aa}
.st-col img{position:absolute;inset-inline:0;bottom:0;width:100%;height:78%;object-fit:contain;object-position:bottom}
.st-pills{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 26px}
.st-pills a{border:1px solid var(--ln);border-radius:999px;padding:9px 18px;font-size:14px}.st-pills a.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}.st-pills i{font-style:normal;opacity:.55;margin-inline-start:4px}
.st-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:26px 14px}
@media(min-width:900px){.st-grid{grid-template-columns:repeat(4,1fr);gap:40px 20px}}
.st-card-i{background:#f3f3f5;border-radius:20px;aspect-ratio:4/5;display:flex;align-items:center;justify-content:center;overflow:hidden}
.st-card-i img{width:100%;height:100%;object-fit:cover}
.st-card .st-eye{margin-top:14px}.st-card h3{font-weight:500;font-size:16px;margin:2px 0 2px}.st-card p{margin:0;color:var(--mu);font-size:14px}
.st-num{direction:ltr;unicode-bidi:isolate;display:inline-block}
.st-empty{color:var(--mu);padding:44px 0;text-align:center;background:#f3f3f5;border-radius:20px}
.st-feat{background:#0a0a0c;color:#fff;border-radius:30px;display:grid;gap:20px;overflow:hidden}
@media(min-width:900px){.st-feat{grid-template-columns:1fr 1fr;align-items:center}}
.st-feat-i{aspect-ratio:1/1;background:#151517;display:flex;align-items:center;justify-content:center}.st-feat-i img{width:100%;height:100%;object-fit:cover}
.st-feat-t{padding:8px 26px 34px}@media(min-width:900px){.st-feat-t{padding:34px}}
.st-feat h3{font-size:clamp(28px,5vw,44px);font-weight:500;line-height:1.05;margin:8px 0 12px}.st-feat .pr{font-size:26px;margin:0 0 22px}
.st-com{display:grid;grid-template-columns:repeat(2,1fr);gap:0;border-top:1px solid var(--ln)}
@media(min-width:900px){.st-com{grid-template-columns:repeat(4,1fr)}}
.st-com div{padding:24px 18px 28px 0;border-bottom:1px solid var(--ln)}.st-com b{display:block;font-size:18px;font-weight:500;margin-bottom:6px}.st-com span{font-size:14px;color:var(--mu)}
.st-story{font-size:clamp(22px,3.6vw,34px);line-height:1.3;max-width:900px;font-weight:500}.st-fr .st-story{letter-spacing:-.02em}
.st-faq details{border-bottom:1px solid var(--ln);padding:18px 0}.st-faq summary{cursor:pointer;font-weight:500;font-size:18px}.st-faq p{margin:10px 0 0;color:var(--mu)}
.st-cta{background:#000;color:#fff;border-radius:30px;text-align:center;padding:56px 20px;margin-top:72px}.st-cta h2{margin:0 0 24px;font-size:clamp(30px,6vw,54px);font-weight:500;line-height:1.05}
.st-f{background:#000;color:#a1a1aa;margin-top:72px;padding:52px 0 32px;font-size:14px}.st-f .st-brand{color:#fff;margin-bottom:10px}.st-f h4{color:#fff;font-size:12px;letter-spacing:.14em;text-transform:uppercase;margin:0 0 14px;font-weight:500}
.st-fg{display:grid;gap:28px;grid-template-columns:repeat(2,1fr)}@media(min-width:900px){.st-fg{grid-template-columns:1.4fr 1fr 1fr 1fr}}
.st-f p{margin:0 0 8px}.st-f a:hover{color:#fff}.st-c{text-align:center;margin-top:36px!important;font-size:12px}
.st-pp{display:grid}@media(min-width:900px){.st-pp{grid-template-columns:1.1fr 1fr;gap:56px;align-items:start;max-width:1240px;margin:0 auto;padding:32px 20px 0}}
.st-gal{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:8px;scrollbar-width:none}.st-gal::-webkit-scrollbar{display:none}
.st-gal img{flex:0 0 100%;scroll-snap-align:start;width:100%;aspect-ratio:4/5;object-fit:cover;background:#f3f3f5}
@media(min-width:900px){.st-gal img{border-radius:24px}}
.st-info{padding:26px 20px 0}.st-info h1{font-size:clamp(28px,5vw,44px);font-weight:500;line-height:1.1;margin:0 0 10px}.st-fr .st-info h1{letter-spacing:-.03em}
.st-price{font-size:26px;margin:0 0 8px}.st-sub{color:var(--mu);margin:0 0 18px}
.st-spec{margin:28px 0 0;border-top:1px solid var(--ln)}.st-spec h3{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--mu);font-weight:500;margin:20px 0 6px}
.st-spec ul{list-style:none;padding:0;margin:0}.st-spec li{padding:10px 0;border-bottom:1px solid var(--ln);font-size:15px}
.st-order{margin-top:30px;padding:24px 18px;background:#f6f6f8;border-radius:24px}.st-order h2{font-size:24px;font-weight:500;margin:0 0 14px}
.st-order form{font-family:inherit}
.st-order input,.st-order select{border-radius:14px!important;border:1px solid var(--ln)!important;background:#fff!important;box-shadow:none!important;color:var(--fg)!important;font-family:inherit!important;min-height:52px}
.st-order input:focus,.st-order select:focus{border-color:var(--ac)!important;outline:none}
.st-order .sp-submit{background:#0F0F11!important;border:0!important;border-radius:999px!important;box-shadow:none!important;animation:none!important;font-family:inherit!important}
.st-order .sp-submit *{color:#fff!important;text-shadow:none!important;font-family:inherit!important}
.st-order p{font-family:inherit!important}
.st-leg{max-width:760px;margin:0 auto;padding:56px 20px 0}.st-leg h1{font-size:clamp(30px,5vw,44px);font-weight:500;margin:0 0 20px}.st-leg p{color:#3f3f46;white-space:pre-line}
/* charte MONTRELIYA : angles droits, fond ivoire, header clair */
.st *,.st *::before,.st *::after{border-radius:0!important}
.st-ann{background:#141414;color:#F5F3EE;letter-spacing:.12em;text-transform:uppercase;font-size:11px;padding:9px 16px}
.st-h{background:#fff;color:#141414;border-bottom:1px solid var(--ln)}
.st-brand{font-weight:700;letter-spacing:.2em;font-size:17px}
.st-nav{color:#141414;font-weight:500}.st-nav a:hover{color:#B89B65}
.st-menu summary span{background:#141414}
.st-menu[open]>div{background:#fff;border:1px solid var(--ln)}.st-menu[open]>div a{color:#141414}
.st-hero{background:#141414}
.st-hero .st-eye{color:#B89B65}
.st-h1{font-weight:600;font-size:clamp(40px,8vw,76px);line-height:1.05;letter-spacing:0}
.st-hero p.st-lead{color:#E4DFD5}
.st-btn{background:#B89B65;color:#141414!important;border-radius:0;font-weight:600;letter-spacing:.14em;font-size:12px}
.st-btn.o{border-color:#F5F3EE;color:#F5F3EE!important}.st-btn.d{background:#141414;color:#fff!important;border-color:#141414}
.st-fan>div{background:#1d1d1d;border:1px solid #2a2a2a}.st-fan b{background:#F5F3EE;color:#141414}
.st-card-i,.st-gal img,.st-empty,.st-feat-i{background:#fff;border:1px solid var(--ln)}
.st-card h3{font-weight:600}
.st-feat,.st-cta,.st-f,.st-col{background:#141414}
.st-pills a.on{background:#141414;border-color:#141414}
.st-order{background:#fff;border:1px solid #141414}
.st-order input,.st-order select{border-radius:0!important}
.st-order .sp-submit{background:#141414!important;border-radius:0!important;letter-spacing:.14em;text-transform:uppercase}
.st-order .sp-submit:hover{background:#B89B65!important}.st-order .sp-submit:hover *{color:#141414!important}
.st-f{color:#E4DFD5}
.st-h{height:64px;padding:0 max(16px,calc((100vw - 1280px)/2));gap:16px}
.st-brand{font-size:15px}
.st-nav{gap:28px;font-size:12px;letter-spacing:.14em;font-weight:500}
.st-ic{width:40px;height:40px;display:flex;align-items:center;justify-content:center}
@media(min-width:900px){.st-h{display:grid;grid-template-columns:1fr auto 1fr}.st-ic{justify-self:end}}
.st-menu{order:-1;margin-inline-start:-8px}.st-menu+*{}
.st-hero-g{max-width:1280px;padding:56px 16px}@media(min-width:900px){.st-hero-g{padding:80px 16px}}
.st-hero .st-eye{letter-spacing:.2em;margin-bottom:16px}
.st-hero-i{aspect-ratio:4/3;overflow:hidden;border:1px solid #2a2a2a}.st-hero-i img{width:100%;height:100%;object-fit:cover}
.st-hs{max-width:1280px;margin:0 auto;padding:48px 16px 0}
.st-hs-h{display:flex;align-items:flex-end;justify-content:space-between;border-bottom:1px solid var(--ln);padding-bottom:16px;margin-bottom:32px}
.st-hs-h h2{font-family:var(--st-serif),serif;font-size:30px;font-weight:600;margin:0}.st-hs-h a{font-size:12px;letter-spacing:.12em;text-transform:uppercase;text-decoration:underline}
.st-grid{grid-template-columns:1fr;gap:24px}@media(min-width:640px){.st-grid{grid-template-columns:repeat(2,1fr)}}@media(min-width:900px){.st-grid{grid-template-columns:repeat(3,1fr)}}
.st-card{background:#fff;border:1px solid var(--ln);display:flex;flex-direction:column}
.st-card-i{aspect-ratio:1/1;border:0;border-bottom:0}.st-card-i img{transition:transform .5s}.st-card:hover .st-card-i img{transform:scale(1.05)}
.st-cb{padding:16px;display:flex;flex-direction:column;flex:1;justify-content:space-between}
.st-cb .st-eye{margin:0 0 4px}.st-cb h3{font-size:16px;margin:0 0 12px}
.st-cf{display:flex;align-items:center;justify-content:space-between;border-top:1px solid var(--ln);padding-top:12px}.st-cf b{font-size:16px;font-weight:600}
.st-cf span.k{background:#141414;color:#fff;padding:8px 16px;font-size:11px;letter-spacing:.1em;text-transform:uppercase}
.st-f{margin-top:48px;padding:40px 0 28px}.st-fr2{display:flex;flex-direction:column;align-items:center;justify-content:space-between;gap:12px;font-size:12px}
@media(min-width:640px){.st-fr2{flex-direction:row}}
.st-fn{letter-spacing:.16em;text-transform:uppercase;font-weight:600;color:#fff}.st-fr2 p{margin:0}
.st-fl{display:flex;gap:20px;justify-content:center;margin-top:18px;font-size:12px;flex-wrap:wrap}
.st-pp{max-width:1280px;margin:0 auto;padding:32px 16px 96px;display:grid;gap:32px}@media(min-width:900px){.st-pp{grid-template-columns:1fr 1fr;gap:48px;padding-bottom:48px}}
.st-gal{display:grid;gap:12px;overflow:visible}.st-gal img{aspect-ratio:1/1;background:#fff;border:1px solid var(--ln);object-fit:cover}
.st-info{padding:0}.st-info h1{font-family:var(--st-serif),serif;font-weight:600;font-size:clamp(30px,5vw,40px)}
.st-price{font-size:24px;font-weight:700}
.st-trust{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:24px;text-align:center;font-size:11px}.st-trust div{background:#fff;border:1px solid var(--ln);padding:12px}.st-trust svg{display:block;margin:0 auto 6px;color:#B89B65}
.st-order{padding:20px}.st-order h2{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:600;border-bottom:1px solid var(--ln);padding-bottom:12px}
.st-sticky{position:fixed;bottom:0;inset-inline:0;background:#fff;border-top:1px solid var(--ln);padding:12px;z-index:30}@media(min-width:900px){.st-sticky{display:none}}
.st-sticky a{display:block;background:#141414;color:#fff!important;text-align:center;padding:14px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:600}
@media(prefers-reduced-motion:reduce){.st *{animation:none!important;transition:none!important}}
`;
