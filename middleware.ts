import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// The public-facing domain for landing pages (set this in Vercel env vars).
// When a request arrives on this domain, the middleware:
//   1. Rewrites /slug → /lp/slug so the existing landing page route handles it
//   2. Blocks /admin entirely — visitors on hajtek.ma cannot access the backend
//   3. Blocks /login — no login page exposed on the public domain
// The admin stays accessible only on the Vercel deployment URL (ecomerce-projet.vercel.app)
const PUBLIC_DOMAIN = (process.env.NEXT_PUBLIC_LP_DOMAIN ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");

// ── Pages complètes par avatar : /lp/split?cr=V010 → /lp/split-karate (même lien de pub) ──
// Carte lue sur /api/public/lp-variants (cache CDN 5 min) + cache mémoire de l'instance → quasi aucun appel.
let variantsCache: { at: number; map: Record<string, Record<string, string>> } | null = null;
const abCookies = new WeakMap<NextRequest, { name: string; value: string }>(); // cookie A/B à poser sur la réponse (par requête)
async function variantFor(request: NextRequest, slug: string): Promise<string | null> {
  const sp = request.nextUrl.searchParams;
  const codes = [sp.get("cr"), sp.get("av")].filter(Boolean).map((x) => String(x).trim().toUpperCase());
  if (!slug) return null;
  if (!variantsCache || Date.now() - variantsCache.at > 300_000) {
    try {
      const r = await fetch(new URL("/api/public/lp-variants", request.nextUrl.origin), { signal: AbortSignal.timeout(1500) });
      variantsCache = { at: Date.now(), map: r.ok ? await r.json() : (variantsCache?.map ?? {}) };
    } catch { variantsCache = { at: Date.now(), map: variantsCache?.map ?? {} }; }
  }
  const m = variantsCache.map[slug];
  if (!m) return null;
  // 1) page dédiée à l'avatar selon le code vidéo (?cr=)
  let target: string | null = null;
  for (const c of codes) if (m[c]) { target = m[c]; break; }
  // 2) Test A/B de la page finale (même lien de pub, chaque visiteur garde toujours la même version)
  const finalSlug = target ?? slug;
  const ab = (target ? variantsCache.map[target]?.__AB : m.__AB) ?? null;
  if (ab) {
    const [pair, pctS] = ab.split(":");
    const [aTo, to] = pair.includes(">") ? pair.split(">") : ["", pair];
    // cookie propre à chaque test (nouvelle version B = nouveau tirage, l'ancien cookie ne biaise pas)
    const ck = (aTo ? `lpab_${finalSlug}_${to}` : `lpab_${finalSlug}`).slice(0, 60);
    const pct = Number(pctS || 0);
    // 100 % / 0 % : tout le monde, même les visiteurs qui avaient déjà un cookie de l'ancien test
    let v = pct >= 100 ? "b" : pct <= 0 ? "a" : request.cookies.get(ck)?.value;
    if (v !== "a" && v !== "b") { v = Math.random() * 100 < pct ? "b" : "a"; abCookies.set(request, { name: ck, value: v }); }
    if (v === "b" && to) return to;
    if (v === "a" && aTo) return aTo;
  }
  return target;
}
function withAb(res: NextResponse, request: NextRequest) {
  const abSet = abCookies.get(request);
  if (abSet) res.cookies.set(abSet.name, abSet.value, { maxAge: 60 * 60 * 24 * 30, path: "/", sameSite: "lax" });
  return res;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = request.headers.get("host") ?? "";

  // ── Boutiques indépendantes (marques) : STORE_HOSTS="domaine:slug,…" ───────────────────────────
  // /  → /s/<slug> ; /montres… → /s/<slug>/montres… ; admin / API privée / pages Hajtek = 404 sur ces domaines
  const storeSlug = (() => {
    const h = host.toLowerCase().replace(/:\d+$/, "");
    for (const pair of (process.env.STORE_HOSTS ?? "").split(",")) {
      const [d, s] = pair.split(":").map((x) => x.trim().toLowerCase());
      if (d && s && d === h) return s;
    }
    return null;
  })();
  if (storeSlug) {
    if (pathname === "/robots.txt" || pathname === "/sitemap.xml") {
      const u = request.nextUrl.clone(); u.pathname = `/s/${storeSlug}${pathname}`; return NextResponse.rewrite(u);
    }
    const asset = pathname.startsWith("/_next/") || pathname.startsWith("/media/") || pathname.startsWith("/api/public/") || /\.(ico|png|jpg|jpeg|gif|svg|webp|css|js|woff2?|txt|xml)$/.test(pathname);
    if (!asset && pathname !== "/" && !pathname.startsWith("/montres") && !pathname.startsWith("/infos")) return new NextResponse(null, { status: 404 });
    if (!asset) {
      const url = request.nextUrl.clone();
      url.pathname = `/s/${storeSlug}${pathname === "/" ? "" : pathname}`;
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set("x-pathname", url.pathname);
      requestHeaders.set("x-store", storeSlug);
      const res = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
      res.headers.set("X-Content-Type-Options", "nosniff");
      res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
      return res;
    }
    return NextResponse.next();
  }
  const isPublicDomain = PUBLIC_DOMAIN.length > 0 && (host === PUBLIC_DOMAIN || host === `www.${PUBLIC_DOMAIN}`);

  // ── Public domain (hajtek.ma) ───────────────────────────────────────────────
  if (isPublicDomain) {
    // Block ANY access to admin/login/api (except public order API) from the
    // public domain — client cannot reach the backend even if they type the URL
    if (
      pathname.startsWith("/admin") ||
      pathname === "/login" ||
      (pathname.startsWith("/api/") &&
        !pathname.startsWith("/api/public/") &&
        !pathname.startsWith("/api/webhooks/"))
    ) {
      // Return a plain 404, not a redirect — don't reveal that /admin exists
      return new NextResponse(null, { status: 404 });
    }

    // Rewrite /slug → /lp/slug so the existing page route handles it
    // hajtek.ma/foam-cleaner → /lp/foam-cleaner (internally)
    // Exclude Next.js internals and static assets
    if (
      pathname !== "/" &&
      !pathname.startsWith("/lp/") &&
      !pathname.startsWith("/p/") &&
      !pathname.startsWith("/lp-classic/") &&
      pathname !== "/confidentialite" && pathname !== "/suppression-donnees" &&
      !pathname.startsWith("/_next/") &&
      !pathname.startsWith("/api/") &&
      !pathname.match(/\.(ico|png|jpg|jpeg|gif|svg|webp|css|js|woff2?)$/)
    ) {
      const url = request.nextUrl.clone();
      url.pathname = `/lp${pathname}`;
      const v1 = await variantFor(request, pathname.slice(1));
      if (v1) url.pathname = `/lp/${v1}`;
      const requestHeaders = new Headers(request.headers);
      requestHeaders.set("x-pathname", url.pathname);
      requestHeaders.set("x-public-domain", "1");
      const res = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
      // Security headers — PAS de X-Frame-Options ici: ces pages sont des
      // landing pages publiques ouvertes depuis des pubs Facebook/Instagram/
      // TikTok, dont les navigateurs intégrés chargent parfois le lien dans
      // une iframe interne. DENY bloquait silencieusement l'affichage,
      // causant un chargement infini côté client sans erreur visible.
      res.headers.set("X-Content-Type-Options", "nosniff");
      res.headers.set("Referrer-Policy", "same-origin"); // rien n'est envoyé aux autres sites ; utile pour rester dans la boutique (app/page.tsx)
      res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
      return withAb(res, request);
    }

    // Root of public domain → show a neutral page (not admin redirect)
    if (pathname === "/") {
      const url = request.nextUrl.clone();
      url.pathname = "/lp";
      return NextResponse.rewrite(url);
    }
  }

  // ── Public routes on admin domain — bypass entirely, no Supabase call ───────
  if (
    pathname.startsWith("/lp/") || pathname === "/lp" || pathname.startsWith("/s/") || pathname.startsWith("/p/") || pathname.startsWith("/lp-classic/") ||
    pathname === "/confidentialite" || pathname === "/suppression-donnees" ||
    pathname.startsWith("/api/public/") ||
    pathname.startsWith("/api/webhooks/")
  ) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-pathname", pathname);
    const lpSlug = pathname.startsWith("/lp/") ? pathname.slice(4).split("/")[0] : "";
    const v2 = lpSlug ? await variantFor(request, decodeURIComponent(lpSlug)) : null;
    let res: NextResponse;
    if (v2) {
      const url = request.nextUrl.clone();
      url.pathname = `/lp/${v2}`;
      requestHeaders.set("x-pathname", url.pathname);
      res = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
    } else {
      res = NextResponse.next({ request: { headers: requestHeaders } });
    }

    if (pathname.startsWith("/lp/") || pathname.startsWith("/p/") || pathname.startsWith("/lp-classic/")) {
      // Même raison: pas de X-Frame-Options sur les landing pages publiques.
      res.headers.set("X-Content-Type-Options", "nosniff");
      res.headers.set("Referrer-Policy", "same-origin"); // rien n'est envoyé aux autres sites ; utile pour rester dans la boutique (app/page.tsx)
      res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    }

    return withAb(res, request);
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options));
        },
      },
    }
  );

  // getUser() VÉRIFIE la session auprès de Supabase. Avant, getSession() lisait
  // juste le cookie : avec un token expiré ou un compte supprimé, le middleware
  // croyait l'utilisateur connecté (/login → /admin) alors que la page le
  // renvoyait vers /login → boucle "trop de redirections".
  const { data: { user } } = await supabase.auth.getUser();
  const isAuthenticated = !!user;

  // ── Protect /admin ─────────────────────────────────────────────────────────
  if (pathname.startsWith("/admin") && !isAuthenticated) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(url);
  }

  // ── /login while authenticated ─────────────────────────────────────────────
  if (pathname === "/login" && isAuthenticated) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|media/|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|css|js|woff2?)$).*)",
  ],
};
