/**
 * POST /api/public/orders
 * Public order intake API — called from landing page form.
 * Security layers:
 *  1. Honeypot field check
 *  2. Input validation + phone normalization
 *  3. IP rate limiting (3 / 10 min)
 *  4. Duplicate detection (same phone + product + 24h)
 *  5. Service role never exposed to client
 */
import { type NextRequest, NextResponse, after } from "next/server";
import { orderCost } from "@/lib/orders/cost";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validateOrderInput, isHoneypotTriggered } from "@/lib/public/validation";
import { checkRateLimit, recordRequest, getClientIp, hashIp } from "@/lib/public/rate-limit";
import { findAvailableAgent } from "@/lib/orders/auto-assign";
import { getBumpConfig } from "@/lib/store/catalog";
import { codForCarrier } from "@/lib/delivery/cod-round";
import { storeSlugForHost } from "@/lib/stores/config";

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }

  const {
    customer_name    = "",
    customer_phone   = "",
    customer_city    = "",
    customer_address = "",
    quantity         = 1,
    notes            = "",
    website          = "",   // honeypot
    product_id       = "",
    product_slug     = "",
    bundle_price     = 0,    // total price for the bundle sent by the form
  } = body as Record<string, string | number>;

  // Choix de variantes (taille/couleur) — fusionnés dans "notes" pour qu'ils
  // apparaissent automatiquement à Digylog et dans les exports Google Sheets,
  // sans avoir besoin d'une colonne séparée partout.
  const rawVariants = (body as Record<string, unknown>).variants;
  let notesWithVariants = String(notes);
  const unitText = (sel: unknown) =>
    sel && typeof sel === "object"
      ? Object.values(sel as Record<string, string>).filter(v => v && String(v).trim()).join(" | ")
      : "";
  let variantText = "";
  if (Array.isArray(rawVariants)) {
    // Une sélection par pièce → regroupe les identiques : "2× Noir | M + 1× Rouge | L"
    const counts = new Map<string, number>();
    for (const sel of rawVariants) {
      const t = unitText(sel);
      if (t) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    variantText = rawVariants.length > 1
      ? [...counts].map(([t, n]) => `${n}× ${t}`).join(" + ")
      : [...counts.keys()].join("");
  } else {
    variantText = unitText(rawVariants); // ancien format (objet unique)
  }
  if (variantText) {
    notesWithVariants = notesWithVariants ? `${notesWithVariants} — ${variantText}` : variantText;
  }

  // ── 1. Honeypot ──────────────────────────────────────────────────────────────
  // Champ anti-robot rempli : on NE JETTE PLUS la commande (le remplissage automatique du navigateur
  // Facebook/Instagram peut le remplir chez de vrais clients → commandes perdues en silence).
  // On l'enregistre normalement avec une note pour le call center.
  const honeypotHit = isHoneypotTriggered(String(website));

  // ── 2. Validate ──────────────────────────────────────────────────────────────
  const validation = validateOrderInput({
    customer_name:    String(customer_name),
    customer_phone:   String(customer_phone),
    customer_city:    String(customer_city),
    customer_address: String(customer_address),
    quantity:         Number(quantity),
    notes:            String(notes),
    website:          String(website),
  });

  if (!validation.ok) {
    return NextResponse.json({ success: false, errors: validation.errors }, { status: 422 });
  }

  // Exemples / numéros bidon (ancien placeholder recopié, 0612345678…) → refusés poliment, pas de fausse commande
  // + 6 chiffres identiques à la suite (0600000001, 0611111112…) ou suite 12345678 / 98765432
  const phoneDigits = String(customer_phone).replace(/\D/g, "").replace(/^212/, "0");
  const fakePhone = /^0?6?12345678$|^0?(\d)\1{8}$/.test(phoneDigits)
    || /(\d)\1{5,}/.test(phoneDigits.slice(-8))
    || /12345678|23456789|98765432|87654321/.test(phoneDigits);
  const fakeCity = /كتب المدينة/.test(String(customer_city));
  const fakeName = /^مثال/.test(String(customer_name).trim());
  if (fakePhone || fakeCity || fakeName) {
    const errors: Record<string, string> = {};
    if (fakePhone) errors.customer_phone = "دخل رقم الهاتف ديالك الصحيح";
    if (fakeCity) errors.customer_city = "دخل المدينة ديالك";
    if (fakeName) errors.customer_name = "دخل الاسم ديالك";
    return NextResponse.json({ success: false, errors }, { status: 422 });
  }

  const normalizedPhone = validation.phone!;

  // ── Liste noire (fake orders) : réponse « succès » mais rien d'enregistré, aucun pixel ──
  {
    const { loadBlocklist, isBlocked } = await import("@/lib/orders/blocklist");
    if (isBlocked(await loadBlocklist(), normalizedPhone, hashIp(ip))) {
      return NextResponse.json({ success: true, blocked: true, isDuplicate: true, orderNumber: "",
        message: "تم استلام طلبك بنجاح. سيتصل بك فريقنا للتأكيد." }, { status: 201 });
    }
  }

  // ── 3+4. Rate limit, produit, LP, commandes récentes, agent — EN PARALLÈLE ──
  // Avant: ~8 requêtes Supabase l'une après l'autre → le client attendait
  // plusieurs secondes après "Valider". Ces requêtes sont indépendantes.
  const pid = String(product_id).trim();
  const pslug = String(product_slug).trim();
  if (!pid && !pslug) {
    return NextResponse.json({ success: false, error: "المنتج غير محدد." }, { status: 400 });
  }

  let query = supabaseAdmin
    .from("products")
    .select("id, name, sku, sale_price_mad, total_cost_mad, ads_cost_mad, confirmation_cost_mad, shipping_cost_mad, purchase_price_mad, packaging_cost_mad, estimated_profit_mad, slug")
    .eq("is_active", true);
  query = (pid ? query.eq("id", pid) : query.eq("slug", pslug)) as typeof query;

  const since24h = new Date(Date.now() - 86400_000).toISOString();

  // Code vidéo (créative) venant du lien pub ?cr=V001 → attribution éditeur
  const rawCr = (body as Record<string, unknown>).creative_code;
  const creativeCode =
    typeof rawCr === "string" && /^[A-Za-z0-9_-]{1,20}$/.test(rawCr) ? rawCr.toUpperCase() : null;

  const [rateCheck, productRes, lpRes, recentRes, agentId, creativeRes] = await Promise.all([
    checkRateLimit(ip),
    query.single(),
    pslug
      ? supabaseAdmin
          .from("landing_pages")
          .select("bundle_1_price, bundle_2_price, bundle_3_price, offers")
          .eq("slug", pslug.toLowerCase())
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabaseAdmin
      .from("orders")
      .select("id, order_number")
      .eq("customer_phone", normalizedPhone)
      .gte("created_at", since24h)
      .not("status", "in", '("cancelled","returned")'),
    findAvailableAgent({ id: pid || null, slug: pslug || null }),
    creativeCode
      ? supabaseAdmin.from("creatives" as never).select("id").eq("code", creativeCode).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const creativeId = (creativeRes.data as { id: string } | null)?.id ?? null;

  // Boutique d'origine : déduite côté serveur (host, ou chemin /s/<slug> du referer en prévisualisation) — jamais du client
  const storeForOrder = storeSlugForHost(request.headers.get("host")) ?? /\/s\/([a-z0-9-]{2,40})(?:\/|$|\?)/.exec(request.headers.get("referer") ?? "")?.[1] ?? null;

  // Leads du formulaire instantané Meta (synchro serveur) : même IP serveur → pas de limite
  const internalCall = !!process.env.CRON_SECRET && request.headers.get("x-hz-internal") === process.env.CRON_SECRET;
  if (!rateCheck.allowed && !internalCall) {
    return NextResponse.json(
      { success: false, error: "لقد تجاوزت الحد المسموح به من الطلبات. يرجى المحاولة لاحقاً." },
      { status: 429 }
    );
  }

  const product = productRes.data;
  if (!product) {
    return NextResponse.json({ success: false, error: "المنتج غير موجود." }, { status: 404 });
  }

  const p = product as unknown as {
    id: string; name: string; sku: string;
    sale_price_mad: number; total_cost_mad: number;
    ads_cost_mad: number | null; confirmation_cost_mad: number | null; shipping_cost_mad: number | null; purchase_price_mad: number | null; packaging_cost_mad: number | null;
    estimated_profit_mad: number; slug: string;
  };

  // Offre choisie : quantité + prix lus dans la config de la LP (jamais
  // ceux envoyés par le navigateur, qui pourraient être modifiés).
  const offerId = String((body as Record<string, unknown>).offer_id ?? "");
  const lpOffers = Array.isArray((lpRes.data as unknown as { offers?: unknown } | null)?.offers)
    ? ((lpRes.data as unknown as { offers: { id: string; qty: number; price: number }[] }).offers)
    : [];
  const chosenOffer = offerId ? lpOffers.find((o) => String(o.id) === offerId && Number(o.price) > 0) : undefined;
  const qty        = chosenOffer ? Math.min(10, Math.max(1, Math.round(Number(chosenOffer.qty)))) : Math.min(10, Math.max(1, Number(quantity) || 1));
  const unitPrice  = p.sale_price_mad;

  // ── Bundle pricing ─────────────────────────────────────────────────────────
  // On va chercher les VRAIS prix de bundle configurés par le vendeur sur la
  // landing page (bundle_1/2/3_price) — jamais une formule générique -10%/-20%
  // qui ne correspond pas forcément aux prix réellement affichés au client.
  let realBundlePrices: Record<number, number | null> = { 1: null, 2: null, 3: null };
  const lp = lpRes.data as { bundle_1_price: number | null; bundle_2_price: number | null; bundle_3_price: number | null } | null;
  if (lp) {
    realBundlePrices = { 1: lp.bundle_1_price, 2: lp.bundle_2_price, 3: lp.bundle_3_price };
  }

  const BUNDLE_DISCOUNT: Record<number, number> = { 1: 0, 2: 0.10, 3: 0.20 };
  const discount     = BUNDLE_DISCOUNT[qty] ?? 0;
  const genericFallback = Math.round(unitPrice * qty * (1 - discount));
  // Prix attendu = le vrai prix configuré par le vendeur pour cette quantité,
  // sinon (produit sans bundle configuré) on retombe sur la formule générique.
  const expectedTotal = realBundlePrices[qty] ?? genericFallback;

  // Validate client-submitted bundle_price (must be within 5% of expected and >= cost)
  const clientBundlePrice = Number(bundle_price);
  const minAcceptable     = orderCost(p, qty).total; // never sell below cost
  let subtotal: number;

  if (chosenOffer) {
    // Prix fixé par le vendeur dans l'offre (ex : 4 pièces au prix d'une)
    subtotal = Number(chosenOffer.price);
  } else if (
    clientBundlePrice > 0 &&
    clientBundlePrice >= minAcceptable &&
    Math.abs(clientBundlePrice - expectedTotal) / expectedTotal < 0.05
  ) {
    subtotal = clientBundlePrice;
  } else {
    // Recalculate server-side avec le vrai prix vendeur (ou la formule
    // générique en dernier recours si aucun bundle n'est configuré)
    subtotal = expectedTotal;
  }

  // Livraison / pub / confirmation comptées UNE fois par commande, pas par pièce
  let cogs        = orderCost(p, qty).total;

  // ── Upsells « en même temps » (order bumps) ───────────────────────────────
  // Prix et produits lus dans la config du vendeur (app_settings.store_bumps),
  // jamais ceux envoyés par le navigateur.
  type BumpItem = { id: string; name: string; sku: string; price: number; unitCost: number };
  const bumpItems: BumpItem[] = [];
  const wantedBumps = Array.isArray((body as Record<string, unknown>).bumps)
    ? ((body as Record<string, unknown>).bumps as unknown[]).map(String).slice(0, 5) : [];
  if (wantedBumps.length) {
    const cfg = ((await getBumpConfig())[p.id] ?? []).filter((c) => wantedBumps.includes(c.product_id) && Number(c.price) > 0);
    if (cfg.length) {
      const { data: bp } = await supabaseAdmin.from("products")
        .select("id, name, sku, sale_price_mad, total_cost_mad, ads_cost_mad, confirmation_cost_mad, shipping_cost_mad, purchase_price_mad, packaging_cost_mad, estimated_profit_mad, slug")
        .in("id", cfg.map((c) => c.product_id));
      for (const row of (bp ?? []) as unknown as (typeof p)[]) {
        const c = cfg.find((x) => x.product_id === row.id)!;
        // Coût de l'upsell = achat + emballage seulement (même colis, même livraison)
        const unitCost = row.purchase_price_mad != null
          ? Number(row.purchase_price_mad) + Number(row.packaging_cost_mad ?? 0)
          : orderCost(row, 1).unitEffective;
        bumpItems.push({ id: row.id, name: row.name, sku: row.sku, price: Number(c.price), unitCost });
      }
      subtotal += bumpItems.reduce((t, b) => t + b.price, 0);
      cogs     += bumpItems.reduce((t, b) => t + b.unitCost, 0);
    }
  }
  const estProfit = subtotal - cogs;

  // ── 5. Duplicate detection ────────────────────────────────────────────────────
  const recentOrders = recentRes.data;

  let isDuplicate    = false;
  let duplicateOfId: string | null = null;

  if (recentOrders && recentOrders.length > 0) {
    const recentIds = (recentOrders as { id: string }[]).map((o) => o.id);
    const { data: dupeItems } = await supabaseAdmin
      .from("order_items")
      .select("order_id")
      .eq("product_id", p.id)
      .in("order_id", recentIds)
      .limit(1);

    if (dupeItems && dupeItems.length > 0) {
      isDuplicate   = true;
      duplicateOfId = (dupeItems[0] as { order_id: string }).order_id;
    }
  }

  // ── 5b. Même client, même produit, autre numéro (FB ↔ Insta, panier abandonné…) ──
  // Signes : même appareil (cookie _fbp Meta), même IP + même navigateur, ou même nom + même ville.
  // La commande est créée quand même mais signalée « doublon probable » (pas de Purchase).
  let dupReason: string | null = isDuplicate ? "même téléphone" : null;
  let dupOfNumber: string | null = null;
  if (!isDuplicate) {
    try {
      const { loadDupRules, dupName, DUP_DEAD } = await import("@/lib/orders/dup-rules");
      const rules = await loadDupRules();
      if (rules.enabled) {
        const since = new Date(Date.now() - rules.days * 86400_000).toISOString();
        const ua = request.headers.get("user-agent")?.slice(0, 255) ?? "";
        const fbp = typeof body.meta_fbp === "string" && body.meta_fbp.startsWith("fb.") ? body.meta_fbp : null;
        const nm = dupName(String(customer_name));
        const base = () => supabaseAdmin.from("orders").select("id, order_number, created_at")
          .gte("created_at", since).not("status", "in", DUP_DEAD).limit(20);
        const [byFbp, byIp, byName] = await Promise.all([
          fbp ? base().eq("meta_fbp", fbp) : Promise.resolve({ data: [] }),
          ua && !ua.startsWith("GestionPro") ? base().eq("ip_hash", hashIp(ip)).eq("user_agent", ua) : Promise.resolve({ data: [] }),
          nm ? base().ilike("customer_name", nm).ilike("customer_city", String(customer_city).trim()) : Promise.resolve({ data: [] }),
        ]);
        const cand = new Map<string, { n: string; why: string[] }>();
        const add = (rows: unknown, why: string) => { for (const r of (rows ?? []) as { id: string; order_number: string }[]) {
          const c = cand.get(r.id) ?? { n: r.order_number, why: [] }; c.why.push(why); cand.set(r.id, c); } };
        add(byFbp.data, "même appareil"); add(byIp.data, "même IP + navigateur"); add(byName.data, "même nom + ville");
        if (cand.size) {
          const { data: hit } = await supabaseAdmin.from("order_items").select("order_id")
            .eq("product_id", p.id).in("order_id", [...cand.keys()]).limit(1);
          const oid = (hit?.[0] as { order_id: string } | undefined)?.order_id;
          if (oid) { isDuplicate = true; duplicateOfId = oid; dupOfNumber = cand.get(oid)!.n; dupReason = cand.get(oid)!.why.join(" · "); }
        }
      }
    } catch { /* ne bloque jamais la commande */ }
  }

  // ── 6. Auto-assign agent ──────────────────────────────────────────────────────
  // agentId déjà récupéré en parallèle plus haut

  // ── 7. Create order ───────────────────────────────────────────────────────────
  const { data: order, error: orderErr } = await supabaseAdmin
    .from("orders")
    .insert({
      customer_name:     String(customer_name).trim(),
      customer_phone:    normalizedPhone,
      customer_city:     String(customer_city).trim(),
      customer_address:  String(customer_address).trim(),
      status:            "new",
      subtotal,
      shipping_charge:   0,
      discount_amount:   0,
      cogs_total:        cogs,
      estimated_profit:  estProfit,
      total_amount_mad:  codForCarrier(subtotal), // prix finissant par 9 → +1 DH (montant réellement encaissé)
      source:            "landing_page",
      landing_page_slug: pslug || p.slug,
      notes:             ([notesWithVariants.trim(), honeypotHit ? "⚠️ champ anti-robot rempli (à vérifier)" : "",
                           dupOfNumber ? `🔁 Doublon probable de ${dupOfNumber} (${dupReason})` : ""].filter(Boolean).join(" — ")) || null,
      import_source:     "landing_page",
      assigned_to:       agentId,
      ip_hash:           hashIp(ip),
      user_agent:        request.headers.get("user-agent")?.slice(0, 255) ?? null,
      is_duplicate:      isDuplicate,
      duplicate_of:      duplicateOfId,
      meta_pixel_id:     typeof body.meta_pixel_id === "string" ? body.meta_pixel_id : null,
      meta_fbp:          typeof body.meta_fbp === "string" ? body.meta_fbp : null,
      meta_fbc:          typeof body.meta_fbc === "string" ? body.meta_fbc : null,
      meta_client_ip:    ip,
      meta_client_ua:    request.headers.get("user-agent")?.slice(0, 255) ?? null,
      tiktok_pixel_id:   typeof body.tiktok_pixel_id === "string" ? body.tiktok_pixel_id : null,
      tiktok_ttp:        typeof body.tiktok_ttp === "string" ? body.tiktok_ttp : null,
      tiktok_ttclid:     typeof body.tiktok_ttclid === "string" ? body.tiktok_ttclid : null,
      tiktok_client_ip:  ip,
      tiktok_client_ua:  request.headers.get("user-agent")?.slice(0, 255) ?? null,
      creative_id:       creativeId,
      creative_code:     creativeCode,
      metadata: {
        ...(body.tracking && typeof body.tracking === "object"
          ? Object.fromEntries(Object.entries(body.tracking as Record<string, unknown>)
              .filter(([k, v]) => ["gclid", "gbraid", "wbraid", "utm_source", "utm_campaign", "hz_adset", "hz_ad"].includes(k) && typeof v === "string")
              .map(([k, v]) => [k, String(v).slice(0, 200)]))
          : {}),
        ...(isDuplicate && dupReason ? { dup_reason: dupReason } : {}),
        ...(storeForOrder ? { store: storeForOrder } : {}),
        ...(body.wa_consent === true ? { wa_consent: { at: new Date().toISOString(), v: 1 } } : {}),
      },
    } as never)
    .select("id, order_number")
    .single();

  if (orderErr || !order) {
    console.error("[public/orders] create error:", orderErr?.message);
    return NextResponse.json({ success: false, error: "حدث خطأ. يرجى المحاولة مجدداً." }, { status: 500 });
  }

  const orderId     = (order as { id: string }).id;
  const orderNumber = (order as { order_number: string }).order_number;

  // ── 8. Create order item ──────────────────────────────────────────────────────
  // unit_price = prix EFFECTIF (prix bundle réel ÷ quantité), pas le prix
  // catalogue brut — sinon l'affichage (unit_price × qté) montre un total
  // différent du vrai total de la commande (ex: 298 affiché vs 249 réel).
  const bumpsTotal = bumpItems.reduce((t, b) => t + b.price, 0);
  const effectiveUnitPrice = Math.round(((subtotal - bumpsTotal) / qty) * 100) / 100;
  await supabaseAdmin.from("order_items").insert({
    order_id:      orderId,
    product_id:    p.id,
    product_name:  p.name,
    product_sku:   p.sku,
    unit_price:    effectiveUnitPrice,
    unit_cost_mad: orderCost(p, qty).unitEffective,
    quantity:      qty,
    discount_pct:  0,
  } as never);
  if (bumpItems.length) {
    await supabaseAdmin.from("order_items").insert(bumpItems.map((b) => ({
      order_id: orderId, product_id: b.id, product_name: `${b.name} (عرض إضافي)`, product_sku: b.sku,
      unit_price: b.price, unit_cost_mad: b.unitCost, quantity: 1, discount_pct: 0,
    })) as never);
  }

  // ── 9. Log rate limit entry ───────────────────────────────────────────────────
  after(() => recordRequest(ip)); // ne bloque plus la réponse
  // Panier abandonné du même client pour ce produit → marqué « commande créée »
  after(async () => {
    await supabaseAdmin.from("abandoned_carts" as never)
      .update({ status: "converted", order_id: orderId, updated_at: new Date().toISOString() } as never)
      .eq("customer_phone", normalizedPhone).eq("product_id", p.id).in("status", ["pending", "called"]);
    // Même appareil, autre numéro tapé avant → ce panier n'est pas à rappeler (sinon 2e commande en double)
    if (typeof body.meta_fbp === "string" && body.meta_fbp.startsWith("fb.")) {
      await supabaseAdmin.from("abandoned_carts" as never)
        .update({ status: "converted", order_id: orderId, updated_at: new Date().toISOString() } as never)
        .eq("payload->>meta_fbp" as never, body.meta_fbp as never).eq("product_id", p.id).in("status", ["pending", "called"]);
    }
  });

  // ── 9a. "Lead" envoyé à Meta CÔTÉ SERVEUR (Conversions API) pour chaque
  // commande, vers chaque pixel de la LP. Fiable même si le navigateur bloque
  // le pixel (iPhone, bloqueurs, navigateur Instagram/Facebook). Même event_id
  // que le pixel navigateur → Meta déduplique, pas de double comptage.
  const pixelList = typeof body.meta_pixel_id === "string" ? body.meta_pixel_id.split(/[,\s]+/).filter(Boolean) : [];
  if (pixelList.length) {
    after(async () => {
      try {
        const { getMetaAccounts } = await import("@/lib/ads/meta-accounts");
        const { sendMetaPurchaseEvent } = await import("@/lib/meta/conversions-api");
        const accs = (await getMetaAccounts()).filter((a) => a.isActive && a.token);
        // Token CAPI propre à une marque (ex. Montreliya) : app_settings.store_capi_tokens { pixelId: token }
        const { data: stRow } = await supabaseAdmin.from("app_settings").select("value").eq("key", "store_capi_tokens").maybeSingle();
        const storeTokens = ((stRow as { value?: unknown } | null)?.value ?? {}) as Record<string, string>;
        for (const pixelId of pixelList) {
          // Pixel d'une autre marque sans token dédié → on n'envoie RIEN (jamais le token Hajtek)
          const token = storeTokens[pixelId] ?? accs.find((a) => a.pixelId === pixelId)?.token ?? (storeForOrder ? undefined : accs.find((a) => a.isPrimary)?.token);
          if (!token) continue;
          await sendMetaPurchaseEvent({
            pixelId, accessToken: token, value: subtotal, currency: "MAD",
            phone: normalizedPhone, city: String(customer_city ?? ""), fullName: String(customer_name ?? ""),
            fbp: typeof body.meta_fbp === "string" ? body.meta_fbp : null,
            fbc: typeof body.meta_fbc === "string" ? body.meta_fbc : null,
            clientIp: ip, clientUserAgent: request.headers.get("user-agent"),
            eventId: `lead_${orderNumber}`, eventName: "Lead", actionSource: "website", contentIds: [p.id],
          }).catch(() => {});
          // Purchase (comme Shopify COD) : commande passée — même event_id que le navigateur → dédupliqué
          if (!isDuplicate) await sendMetaPurchaseEvent({
            pixelId, accessToken: token, value: subtotal, currency: "MAD",
            phone: normalizedPhone, city: String(customer_city ?? ""), fullName: String(customer_name ?? ""),
            fbp: typeof body.meta_fbp === "string" ? body.meta_fbp : null,
            fbc: typeof body.meta_fbc === "string" ? body.meta_fbc : null,
            clientIp: ip, clientUserAgent: request.headers.get("user-agent"),
            eventId: `purchase_${orderNumber}`, eventName: "Purchase", actionSource: "website", contentIds: [p.id],
          }).catch(() => {});
        }
      } catch { /* ne bloque jamais la commande */ }
    });
  }

  // ── 9a-bis. TikTok côté SERVEUR (Events API) : SubmitForm + PlaceAnOrder,
  // dédupliqué avec le pixel navigateur (même event_id) → TikTok optimise sur les vraies commandes.
  const ttPixel = typeof body.tiktok_pixel_id === "string" ? body.tiktok_pixel_id.trim() : "";
  if (ttPixel) {
    after(async () => {
      try {
        const { getTikTokEventsToken, sendTikTokLead } = await import("@/lib/tiktok/events-api");
        const token = await getTikTokEventsToken();
        if (!token) return;
        const r = await sendTikTokLead({
          pixelId: ttPixel, accessToken: token, value: subtotal, phone: normalizedPhone, orderNumber: String(orderNumber),
          ttp: typeof body.tiktok_ttp === "string" ? body.tiktok_ttp : null,
          ttclid: typeof body.tiktok_ttclid === "string" ? body.tiktok_ttclid : null,
          clientIp: ip, clientUserAgent: request.headers.get("user-agent"),
          productId: p.id, productName: p.name, pageUrl: request.headers.get("referer"),
        });
        if (!r.ok) console.error("[tiktok-lead]", r.error);
      } catch { /* ne bloque jamais la commande */ }
    });
  }

  // ── 9b. Envoi WhatsApp de confirmation — EN ARRIÈRE-PLAN, ne bloque plus
  // jamais la réponse au client. Avant: `await` ici faisait attendre le
  // client 5-7s (parfois plus, en cas de lenteur/échec Meta API) avant de
  // voir le message de remerciement.
  after(async () => {
    const { sendOrderConfirmationWhatsApp } = await import("@/lib/whatsapp/actions");
    await sendOrderConfirmationWhatsApp(orderId);
  });

  // ── 10. Increment landing page order counter (non-blocking) ───────────────────
  if (pslug) {
    supabaseAdmin.rpc("increment_lp_orders" as never, { p_slug: pslug } as never).then(() => {}, () => {});
  }

  return NextResponse.json({
    success:     true,
    orderNumber,
    orderId,
    message:     "تم استلام طلبك بنجاح. سيتصل بك فريقنا للتأكيد.",
    isDuplicate,
  }, { status: 201 });
}
