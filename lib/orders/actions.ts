"use server";
/**
 * lib/orders/actions.ts — Server Actions for the Orders module
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { syncOrderToGoogleSheets } from "@/lib/automation/sync-engine";
import { checkOrderDuplicate } from "./duplicate";
import { findAvailableAgent } from "./auto-assign";
import type { OrderStatus } from "@/types/orders";
import { AGENT_ALLOWED_STATUSES } from "@/types/orders";
import { orderCost, type CostProduct } from "@/lib/orders/cost";

const MANAGER_ROLES = ["super_admin", "admin", "manager"] as const;
const ALL_ORDER_ROLES = ["super_admin", "admin", "manager", "call_center_agent"] as const;

// ─── Import Bon Retour Digylog ───────────────────────────────────────────────
// Colle le texte du PDF "Bon Retour" (Order / Traking / Ville / Store) —
// on extrait les numéros de tracking et on marque les commandes correspondantes
// comme "returned" automatiquement, au lieu de le faire une par une à la main.
export async function importBonRetour(rawText: string): Promise<{
  success: boolean; matched: number; notFound: string[]; error?: string;
}> {
  const session = await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();

  // Extrait les tracking codes: lignes du type "HC-01255  SF2CF10BT  Temara  HajtekZone"
  // — on capture le token qui ressemble à un tracking Digylog (lettres+chiffres, 6-14 car.)
  const lines = rawText.split("\n").map((l) => l.trim()).filter(Boolean);
  const trackingCodes: string[] = [];
  for (const line of lines) {
    const tokens = line.split(/\s+/);
    for (const t of tokens) {
      if (/^[A-Z0-9]{6,14}$/.test(t) && /[0-9]/.test(t) && /[A-Z]/.test(t) && !/^HC-/.test(t)) {
        trackingCodes.push(t);
      }
    }
  }

  if (trackingCodes.length === 0) {
    return { success: false, matched: 0, notFound: [], error: "Aucun code de tracking détecté dans le texte collé." };
  }

  const { data: orders } = await supabase
    .from("orders")
    .select("id, delivery_tracking_number, status")
    .in("delivery_tracking_number", trackingCodes);

  const found = (orders ?? []) as { id: string; delivery_tracking_number: string; status: string }[];
  const foundTrackingSet = new Set(found.map((o) => o.delivery_tracking_number));
  const notFound = trackingCodes.filter((t) => !foundTrackingSet.has(t));

  let matched = 0;
  for (const o of found) {
    if (o.status === "returned") { matched++; continue; } // déjà marqué, on skip proprement
    const { error } = await supabase
      .from("orders")
      .update({ status: "returned" } as never)
      .eq("id", o.id);
    if (!error) {
      await supabase.from("order_status_history").insert({
        order_id: o.id,
        from_status: o.status,
        to_status: "returned",
        changed_by: session.authId,
        notes: "Import automatique — Bon Retour Digylog.",
      } as never);
      matched++;
    }
  }

  revalidatePath("/admin/orders");
  return { success: true, matched, notFound };
}

// ─── Create order ──────────────────────────────────────────────────────────────
/** Vidéo choisie dans le formulaire (attribution éditeur) → { id, code } ou null. */
async function resolveCreative(formData: FormData): Promise<{ id: string; code: string } | null> {
  const id = String(formData.get("creative_id") ?? "").trim();
  if (!id) return null;
  const { supabaseAdmin } = await import("@/lib/supabase/admin");
  const { data } = await supabaseAdmin
    .from("creatives" as never)
    .select("id, code")
    .eq("id", id)
    .maybeSingle();
  return (data as { id: string; code: string } | null) ?? null;
}

export async function createOrder(formData: FormData) {
  const session = await requireRole([...MANAGER_ROLES, "call_center_agent"]);
  const isAgent = session.role === "call_center_agent";
  // Agent : écriture via le client admin (RLS), mais contrôles stricts ci-dessous
  const supabase = isAgent
    ? ((await import("@/lib/supabase/admin")).supabaseAdmin as unknown as Awaited<ReturnType<typeof createClient>>)
    : await createClient();

  // Validate
  const customerName  = String(formData.get("customer_name") ?? "").trim();
  const customerPhone = String(formData.get("customer_phone") ?? "").trim();
  const customerCity  = String(formData.get("customer_city") ?? "").trim();
  const customerAddr  = String(formData.get("customer_address") ?? "").trim();
  const productId     = String(formData.get("product_id") ?? "").trim();
  const qty           = parseInt(String(formData.get("quantity") ?? "1"));
  const source        = String(formData.get("source") ?? "manual").trim();
  const notes         = String(formData.get("notes") ?? "").trim() || null;
  const shippingCharge = parseFloat(String(formData.get("shipping_charge") ?? "0")) || 0;
  // Agent : la commande lui est assignée, pas de vidéo ni de prix modifié
  const assignedTo    = isAgent ? session.authId : String(formData.get("assigned_to") ?? "").trim() || null;
  const creativeSel   = isAgent ? null : await resolveCreative(formData);
  // Prix total produits saisi à la main (vide = prix catalogue × quantité)
  const customRaw     = isAgent ? "" : String(formData.get("custom_subtotal") ?? "").trim();
  const customSubtotal = customRaw === "" ? null : parseFloat(customRaw);

  const errors: Record<string, string> = {};
  if (customSubtotal !== null && (isNaN(customSubtotal) || customSubtotal < 0)) {
    errors.custom_subtotal = "Prix invalide.";
  }
  if (!customerName)  errors.customer_name  = "Nom requis.";
  if (!customerPhone) errors.customer_phone = "Téléphone requis.";
  if (!customerCity)  errors.customer_city  = "Ville requise.";
  if (!productId)     errors.product_id     = "Produit requis.";
  if (isNaN(qty) || qty < 1) errors.quantity = "Quantité invalide.";

  if (Object.keys(errors).length > 0) return { success: false, errors };

  // Agent : seulement les produits que l'admin lui a attribués
  if (isAgent) {
    const { agentProductList } = await import("@/lib/call-center/agent-products");
    if (!(await agentProductList(session.authId)).includes(productId))
      return { success: false, errors: { product_id: "Produit non attribué à votre compte." } };
  }

  // Fetch product for pricing snapshot
  const { data: product, error: pErr } = await supabase
    .from("products")
    .select("id, name, sku, sale_price_mad, total_cost_mad, ads_cost_mad, confirmation_cost_mad, shipping_cost_mad, purchase_price_mad, packaging_cost_mad")
    .eq("id", productId)
    .single();

  if (pErr || !product) {
    return { success: false, errors: { product_id: "Produit introuvable." } };
  }

  const p = product as unknown as {
    id: string; name: string; sku: string;
    sale_price_mad: number; total_cost_mad: number;
    ads_cost_mad: number | null; confirmation_cost_mad: number | null; shipping_cost_mad: number | null; purchase_price_mad: number | null; packaging_cost_mad: number | null;
  };

  const unitCost    = orderCost(p, qty).unitEffective;
  const subtotal    = customSubtotal !== null
    ? Math.round(customSubtotal * 100) / 100
    : (p.sale_price_mad ?? 0) * qty;
  const unitPrice   = Math.round((subtotal / qty) * 100) / 100;
  const cogs        = orderCost(p, qty).total; // livraison/pub/confirmation 1 fois par commande
  const estProfit   = subtotal + shippingCharge - cogs;

  // Check for duplicate (same phone + same product + last 24h)
  const dupCheck = await checkOrderDuplicate(customerPhone, productId);

  // Auto-assign to least-busy agent if none manually selected
  const finalAssignedTo = assignedTo ?? await findAvailableAgent({ id: productId });

  // Insert order (order_number auto-generated by trigger)
  const { data: order, error: oErr } = await supabase
    .from("orders")
    .insert({
      customer_name:    customerName,
      customer_phone:   customerPhone,
      customer_city:    customerCity,
      customer_address: customerAddr || customerCity,
      status:           "new",
      subtotal,
      shipping_charge:  shippingCharge,
      discount_amount:  0,
      cogs_total:       cogs,
      estimated_profit: estProfit,
      assigned_to:      finalAssignedTo,
      source,
      notes,
      import_source:    "manual",
      is_duplicate:     dupCheck.isDuplicate,
      duplicate_of:     dupCheck.existingOrderId,
      ...(creativeSel ? { creative_id: creativeSel.id, creative_code: creativeSel.code } : {}),
    } as never)
    .select("id, order_number")
    .single();

  if (oErr || !order) {
    return { success: false, errors: { _form: oErr?.message ?? "Erreur création commande." } };
  }

  const orderId = (order as { id: string }).id;

  // Insert order item
  const { error: iErr } = await supabase
    .from("order_items")
    .insert({
      order_id:     orderId,
      product_id:   p.id,
      product_name: p.name,
      product_sku:  p.sku,
      unit_price:   unitPrice,
      unit_cost_mad:unitCost,
      quantity:     qty,
      discount_pct: 0,
    } as never);

  if (iErr) {
    // Rollback order if items fail
    await supabase.from("orders").delete().eq("id", orderId);
    return { success: false, errors: { _form: iErr.message } };
  }

  // Log status history
  await supabase.from("order_status_history").insert({
    order_id:   orderId,
    from_status: null,
    to_status:  "new",
    changed_by: session.authId,
    notes:      "Commande créée manuellement.",
  } as never);

  revalidatePath("/admin/orders");

  // Best-effort — ne bloque jamais la création si WhatsApp échoue/pas configuré
  const { sendOrderConfirmationWhatsApp } = await import("@/lib/whatsapp/actions");
  await sendOrderConfirmationWhatsApp(orderId);

  return { success: true, orderId, orderNumber: (order as { order_number: string }).order_number, isDuplicate: dupCheck.isDuplicate, duplicateOfNumber: dupCheck.existingOrderNumber };
}

// ─── Update order status ───────────────────────────────────────────────────────
export async function updateOrderStatus(
  orderId: string,
  newStatus: OrderStatus,
  statusNote?: string
) {
  const session = await requireRole([...ALL_ORDER_ROLES]);
  const supabase = await createClient();

  // Agents can only set allowed statuses
  if (session.role === "call_center_agent") {
    if (!AGENT_ALLOWED_STATUSES.includes(newStatus)) {
      return { success: false, error: "Statut non autorisé pour votre rôle." };
    }
    // Agent can only update their assigned orders
    const { data: order } = await supabase
      .from("orders")
      .select("id, status, assigned_to")
      .eq("id", orderId)
      .single();
    const o = order as { id: string; status: string; assigned_to: string | null } | null;
    if (!o || o.assigned_to !== session.authId) {
      return { success: false, error: "Commande non assignée à vous." };
    }
    // ✅ 05/12 (Zack) : pas de retour en arrière sur une commande expédiée / livrée
    if (["sent_to_delivery", "in_transit", "delivered", "paid", "exchanged", "returned", "refused_delivery"].includes(o.status)) {
      return { success: false, error: "Commande déjà expédiée / livrée : seul un admin peut la modifier." };
    }
  }

  // Get current status for history
  const { data: current } = await supabase
    .from("orders")
    .select("status, fulfillment_type")
    .eq("id", orderId)
    .single();
  const currentStatus = (current as { status: string } | null)?.status ?? null;
  const currentFulfillment = (current as { fulfillment_type?: string } | null)?.fulfillment_type ?? null;

  // Update
  const updatePayload: Record<string, unknown> = { status: newStatus };
  if (newStatus === "confirmed") {
    updatePayload.confirmed_by = session.authId;
    updatePayload.confirmed_at = new Date().toISOString();
  }
  // Garder is_paid/payment_status synchronisés avec le statut — sinon un
  // retour manuel "Payé → Livré" ne fait rien sur les vrais montants collectés
  // et fausse le dashboard (Net Collecté, CA Réel Collecté, etc.).
  if (newStatus === "paid") {
    updatePayload.is_paid        = true;
    updatePayload.payment_status = "paid";
    updatePayload.paid_at        = new Date().toISOString();
  } else if (currentStatus === "paid" && newStatus !== "exchanged") {
    // On repasse une commande de "payé" à autre chose (correction manuelle,
    // ex: marquée payée à tort). "exchanged" est exclu car l'argent de la
    // 1ère commande reste acquis même après échange.
    updatePayload.is_paid        = false;
    updatePayload.payment_status = "unpaid";
    updatePayload.paid_at        = null;
    // Marquée "payée par notre livreur" par erreur puis renvoyée en livraison :
    // elle redevient une commande Digylog, sinon le dashboard la compte encore
    // dans "Livré par nous" avec un montant encaissé qui n'existe pas.
    if (currentFulfillment === "self_delivery") {
      updatePayload.fulfillment_type         = "digylog";
      updatePayload.actual_cod_collected_mad = null;
    }
  }

  // Commande chez notre livreur remise en « Confirmé » (ex: le livreur ne l'a pas
  // prise) → elle redevient une commande normale, envoyable au transporteur.
  if (newStatus === "confirmed" && currentFulfillment === "self_delivery") {
    updatePayload.fulfillment_type    = "digylog";
    updatePayload.delivery_company    = null;
    updatePayload.delivery_status     = null;
    updatePayload.sent_to_delivery_at = null;
  }

  const { error } = await supabase
    .from("orders")
    .update(updatePayload as never)
    .eq("id", orderId);

  if (error) return { success: false, error: error.message };

  import("@/lib/whatsapp/inbound").then((m) => m.closeEditRequest(orderId, session.authId)).catch(() => {});
  import("@/lib/whatsapp/delivery-notify").then((m) => m.closeDeliveryIssue(orderId, session.authId)).catch(() => {});
  // Log history
  await supabase.from("order_status_history").insert({
    order_id:    orderId,
    from_status: currentStatus,
    to_status:   newStatus,
    changed_by:  session.authId,
    notes:       statusNote ?? null,
  } as never);

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");

  // ── Meta Purchase (Conversions API) — envoyé au vrai moment de conversion ──
  // (commande payée), pas à la création. Ne bloque jamais la réponse admin,
  // et ne se déclenche qu'une fois (meta_purchase_sent).
  if (newStatus === "paid") {
    sendMetaPurchaseIfNeeded(orderId).catch((e) => console.error("[meta-purchase]", e));
    sendTikTokPurchaseIfNeeded(orderId).catch((e) => console.error("[tiktok-purchase]", e));
  }

  // Trigger Google Sheets sync — mark pending first, then sync in background
  if (newStatus === "confirmed") {
    // Meta apprend sur les commandes CONFIRMÉES (événement OrderConfirmed via Conversions API)
    import("@/lib/meta/confirmed-event").then((m) => m.sendMetaConfirmedIfNeeded(orderId)).catch(console.error);
  }
  if (newStatus === "confirmed" || newStatus === "returned") {
    // Mark as pending immediately so we can detect failures
    const supabaseAdmin = (await import("@/lib/supabase/admin")).supabaseAdmin;
    await supabaseAdmin.from("orders")
      .update({ sheet_sync_status: "pending" } as never)
      .eq("id", orderId);

    // Run sync — log result regardless of outcome
    const sheetType = newStatus === "confirmed" ? "confirmed" : "returned";
    syncOrderToGoogleSheets(orderId, sheetType)
      .then(async (res) => {
        const status = res?.success === false ? "failed" : "synced";
        const errMsg = res?.success === false ? (res as { error?: string }).error ?? "Unknown" : null;
        console.log("SHEET SYNC DEBUG", {
          orderId, orderNumber: orderId, status: newStatus,
          sheetSyncStatus: status, error: errMsg,
        });
        await supabaseAdmin.from("orders").update({
          sheet_sync_status: status,
          sheet_synced_at:   status === "synced" ? new Date().toISOString() : null,
          sheet_sync_error:  errMsg,
        } as never).eq("id", orderId);
      })
      .catch(async (err) => {
        const errMsg = err?.message ?? String(err);
        console.error("SHEET SYNC DEBUG", { orderId, error: errMsg, sheetSyncStatus: "failed" });
        await supabaseAdmin.from("orders").update({
          sheet_sync_status: "failed",
          sheet_sync_error:  errMsg,
        } as never).eq("id", orderId);
      });
  }

  return { success: true };
}

// ─── Assign agent ──────────────────────────────────────────────────────────────
export async function assignOrderAgent(orderId: string, agentId: string | null) {
  await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();

  const { error } = await supabase
    .from("orders")
    .update({ assigned_to: agentId } as never)
    .eq("id", orderId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { success: true };
}

// ─── Update tracking number ────────────────────────────────────────────────────
export async function updateTrackingNumber(orderId: string, tracking: string) {
  await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();

  const { error } = await supabase
    .from("orders")
    .update({ delivery_tracking_number: tracking || null } as never)
    .eq("id", orderId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/admin/orders/${orderId}`);
  return { success: true };
}

// ─── Update notes ──────────────────────────────────────────────────────────────
export async function updateOrderNotes(orderId: string, notes: string) {
  await requireRole([...ALL_ORDER_ROLES]);
  const supabase = await createClient();

  const { error } = await supabase
    .from("orders")
    .update({ notes: notes || null } as never)
    .eq("id", orderId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/admin/orders/${orderId}`);
  return { success: true };
}


// ─── Update order ──────────────────────────────────────────────────────────────
export async function updateOrder(orderId: string, formData: FormData) {
  const session = await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();

  const customerName  = String(formData.get("customer_name")  ?? "").trim();
  const customerPhone = String(formData.get("customer_phone") ?? "").trim();
  const customerCity  = String(formData.get("customer_city")  ?? "").trim();
  const customerAddr  = String(formData.get("customer_address") ?? "").trim();
  const notes         = String(formData.get("notes") ?? "").trim() || null;
  const productId     = String(formData.get("product_id") ?? "").trim();
  const qty           = parseInt(String(formData.get("quantity") ?? "1"));
  const shippingCharge = parseFloat(String(formData.get("shipping_charge") ?? "0")) || 0;
  const source        = String(formData.get("source") ?? "").trim() || null;
  const customRaw     = String(formData.get("custom_subtotal") ?? "").trim();
  const customSubtotal = customRaw === "" ? null : parseFloat(customRaw);

  const errors: Record<string, string> = {};
  if (!customerName)  errors.customer_name  = "Nom requis.";
  if (!customerPhone) errors.customer_phone = "Téléphone requis.";
  if (!customerCity)  errors.customer_city  = "Ville requise.";
  if (isNaN(qty) || qty < 1) errors.quantity = "Quantité invalide.";
  if (customSubtotal !== null && (isNaN(customSubtotal) || customSubtotal < 0)) {
    errors.custom_subtotal = "Prix invalide.";
  }
  if (Object.keys(errors).length > 0) return { success: false, errors };

  // Load current order (check status)
  const { data: current } = await supabase
    .from("orders").select("status, order_number").eq("id", orderId).single();
  const currentStatus = (current as { status: string; order_number: string } | null)?.status;

  if (!currentStatus) return { success: false, errors: { _form: "Commande introuvable." } };
  if (["sent_to_delivery","in_transit","delivered","paid","returned"].includes(currentStatus)) {
    return { success: false, errors: { _form: `Impossible de modifier une commande en statut "${currentStatus}".` } };
  }

  // Fetch product if provided
  let unitPrice = 0, unitCost = 0, productName = "", productSku = "";
  let costProduct: CostProduct | null = null;
  if (productId) {
    const { data: prod } = await supabase
      .from("products").select("id,name,sku,sale_price_mad,total_cost_mad,ads_cost_mad,confirmation_cost_mad,shipping_cost_mad,purchase_price_mad,packaging_cost_mad").eq("id", productId).single();
    if (!prod) return { success: false, errors: { product_id: "Produit introuvable." } };
    const p = prod as { id:string; name:string; sku:string; sale_price_mad:number; total_cost_mad:number; ads_cost_mad:number|null; confirmation_cost_mad:number|null; shipping_cost_mad:number|null; purchase_price_mad:number|null; packaging_cost_mad:number|null };
    unitPrice   = p.sale_price_mad ?? 0;
    costProduct = p;
    productName = p.name;
    productSku  = p.sku;
  }

  // Prix saisi à la main → prioritaire sur le prix catalogue
  const subtotal    = customSubtotal !== null ? Math.round(customSubtotal * 100) / 100 : unitPrice * qty;
  if (customSubtotal !== null) unitPrice = Math.round((subtotal / qty) * 100) / 100;
  if (costProduct) unitCost = orderCost(costProduct, qty).unitEffective;
  const cogs        = costProduct ? orderCost(costProduct, qty).total : unitCost * qty;
  const estProfit   = subtotal + shippingCharge - cogs;

  const updatePayload: Record<string, unknown> = {
    customer_name:    customerName,
    customer_phone:   customerPhone,
    customer_city:    customerCity,
    customer_address: customerAddr || customerCity,
    notes,
    shipping_charge:  shippingCharge,
    updated_at:       new Date().toISOString(),
  };
  if (source) updatePayload.source = source;
  if (formData.has("creative_id")) {
    const sel = await resolveCreative(formData);
    updatePayload.creative_id   = sel?.id ?? null;
    updatePayload.creative_code = sel?.code ?? null;
  }
  if (productId) {
    updatePayload.subtotal         = subtotal;
    updatePayload.cogs_total       = cogs;
    updatePayload.estimated_profit = estProfit;
  } else if (customSubtotal !== null) {
    // Produit gardé tel quel mais prix modifié
    const { data: cur } = await supabase.from("orders").select("cogs_total").eq("id", orderId).single();
    const curCogs = Number((cur as { cogs_total: number } | null)?.cogs_total ?? 0);
    updatePayload.subtotal         = subtotal;
    updatePayload.estimated_profit = subtotal + shippingCharge - curCogs;
    const { data: items } = await supabase.from("order_items").select("id, quantity").eq("order_id", orderId);
    const it = (items ?? []) as { id: string; quantity: number }[];
    if (it.length === 1) {
      await supabase.from("order_items")
        .update({ unit_price: Math.round((subtotal / (it[0].quantity || 1)) * 100) / 100 } as never)
        .eq("id", it[0].id);
    }
  }

  const { error } = await supabase.from("orders").update(updatePayload as never).eq("id", orderId);
  if (error) return { success: false, errors: { _form: error.message } };

  // Update order_items if product changed
  if (productId) {
    await supabase.from("order_items").delete().eq("order_id", orderId);
    await supabase.from("order_items").insert({
      order_id:     orderId,
      product_id:   productId,
      product_name: productName,
      product_sku:  productSku,
      unit_price:   unitPrice,
      unit_cost_mad: unitCost,
      quantity:     qty,
      discount_pct: 0,
    } as never);
  }

  await supabase.from("order_status_history").insert({
    order_id:    orderId,
    from_status: currentStatus,
    to_status:   currentStatus,
    changed_by:  session.authId,
    notes:       "Commande modifiée.",
  } as never);

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { success: true };
}

// ─── Delete order ──────────────────────────────────────────────────────────────
export async function deleteOrder(orderId: string) {
  await requireRole([...MANAGER_ROLES]);
  const supabase = await createClient();

  const { error } = await supabase.from("orders").delete().eq("id", orderId);
  if (error) return { success: false, error: error.message };

  revalidatePath("/admin/orders");
  redirect("/admin/orders");
}

// ─── Meta Purchase server-side (Conversions API) ────────────────────────────────
// ─── Marquer payée — livraison propre (espèce, pas Digylog) ─────────────────
// Aucun frais de transporteur à déduire ici (livraison gratuite annoncée au
// client) — le montant réellement collecté = le prix total de la commande.
export async function markSelfDeliveryPaid(orderId: string): Promise<{ success: boolean; error?: string }> {
  const session = await requireRole([...ALL_ORDER_ROLES]);
  const supabase = await createClient();

  const { data: currentOrder } = await supabase
    .from("orders").select("status, total_amount_mad").eq("id", orderId).single();
  if (!currentOrder) return { success: false, error: "Commande introuvable." };
  const current = currentOrder as { status: string; total_amount_mad: number };

  const { error } = await supabase
    .from("orders")
    .update({
      status:                    "paid",
      is_paid:                   true,
      payment_status:            "paid",
      paid_at:                   new Date().toISOString(),
      fulfillment_type:          "self_delivery",
      actual_cod_collected_mad:  current.total_amount_mad, // montant intégral, pas de frais Digylog
    } as never)
    .eq("id", orderId);
  if (error) return { success: false, error: error.message };

  await supabase.from("order_status_history").insert({
    order_id:    orderId,
    from_status: current.status,
    to_status:   "paid",
    changed_by:  session.authId,
    notes:       "Marquée payée en espèces — livraison avec livreur propre (pas Digylog).",
  } as never);

  // Purchase Meta/TikTok — même logique que pour les commandes Digylog
  sendMetaPurchaseIfNeeded(orderId).catch((e) => console.error("[meta-purchase]", e));
  sendTikTokPurchaseIfNeeded(orderId).catch((e) => console.error("[tiktok-purchase]", e));

  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  return { success: true };
}

export async function sendMetaPurchaseIfNeeded(orderId: string): Promise<void> {
  const supabaseAdmin = (await import("@/lib/supabase/admin")).supabaseAdmin;

  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("id, customer_name, customer_phone, customer_city, total_amount_mad, meta_pixel_id, meta_fbp, meta_fbc, meta_client_ip, meta_client_ua, meta_purchase_sent")
    .eq("id", orderId)
    .single();
  if (!order) return;
  const o = order as {
    id: string; customer_name: string; customer_phone: string; customer_city: string; total_amount_mad: number;
    meta_pixel_id: string | null; meta_fbp: string | null; meta_fbc: string | null;
    meta_client_ip: string | null; meta_client_ua: string | null; meta_purchase_sent: boolean;
  };

  if (o.meta_purchase_sent) return;       // déjà envoyé, jamais 2 fois
  if (!o.meta_pixel_id) return;           // commande créée avant l'ajout du tracking, ou pixel non configuré

  const { data: settings } = await supabaseAdmin
    .from("ad_platform_settings")
    .select("access_token, is_active")
    .eq("platform", "meta")
    .maybeSingle();
  const s = settings as { access_token: string; is_active: boolean } | null;
  if (!s?.access_token || !s.is_active) return;

  const { sendMetaPurchaseEvent } = await import("@/lib/meta/conversions-api");
  const res = await sendMetaPurchaseEvent({
    pixelId: o.meta_pixel_id,
    accessToken: s.access_token,
    value: o.total_amount_mad,
    currency: "MAD",
    phone: o.customer_phone,
    city: o.customer_city,
    fullName: o.customer_name,
    fbp: o.meta_fbp,
    fbc: o.meta_fbc,
    clientIp: o.meta_client_ip,
    clientUserAgent: o.meta_client_ua,
    eventId: o.id,
  });

  if (res.ok) {
    await supabaseAdmin.from("orders").update({ meta_purchase_sent: true } as never).eq("id", o.id);
  } else {
    console.error("[meta-purchase] failed:", res.error);
  }
}

// ─── TikTok CompletePayment server-side (Events API) ────────────────────────────
export async function sendTikTokPurchaseIfNeeded(orderId: string): Promise<void> {
  const supabaseAdmin = (await import("@/lib/supabase/admin")).supabaseAdmin;

  const { data: order } = await supabaseAdmin
    .from("orders")
    .select("id, customer_phone, total_amount_mad, tiktok_pixel_id, tiktok_ttp, tiktok_ttclid, tiktok_client_ip, tiktok_client_ua, tiktok_purchase_sent")
    .eq("id", orderId)
    .single();
  if (!order) return;
  const o = order as {
    id: string; customer_phone: string; total_amount_mad: number;
    tiktok_pixel_id: string | null; tiktok_ttp: string | null; tiktok_ttclid: string | null;
    tiktok_client_ip: string | null; tiktok_client_ua: string | null; tiktok_purchase_sent: boolean;
  };

  if (o.tiktok_purchase_sent) return;
  if (!o.tiktok_pixel_id) return;

  // Produit de la commande — requis par TikTok (sinon "Content ID is missing"
  // dans Diagnostics, un des 3 problèmes critiques signalés).
  const { data: item } = await supabaseAdmin
    .from("order_items")
    .select("product_id, product_name")
    .eq("order_id", orderId)
    .limit(1)
    .maybeSingle();
  const itemData = item as { product_id: string; product_name: string } | null;

  const { sendTikTokCompletePayment, getTikTokEventsToken } = await import("@/lib/tiktok/events-api");
  const ttToken = await getTikTokEventsToken();
  if (!ttToken) return;
  const res = await sendTikTokCompletePayment({
    pixelId: o.tiktok_pixel_id,
    accessToken: ttToken,
    value: o.total_amount_mad,
    currency: "MAD",
    phone: o.customer_phone,
    ttp: o.tiktok_ttp,
    ttclid: o.tiktok_ttclid,
    clientIp: o.tiktok_client_ip,
    clientUserAgent: o.tiktok_client_ua,
    eventId: o.id,
    productId: itemData?.product_id ?? o.id,
    productName: itemData?.product_name,
  });

  if (res.ok) {
    await supabaseAdmin.from("orders").update({ tiktok_purchase_sent: true } as never).eq("id", o.id);
  } else {
    console.error("[tiktok-purchase] failed:", res.error);
  }
}
