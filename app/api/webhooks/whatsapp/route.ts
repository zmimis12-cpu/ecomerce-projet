/**
 * Webhook WhatsApp Cloud API (Meta).
 *  GET  : vérification de l'abonnement (hub.verify_token).
 *  POST : messages entrants. Signature x-hub-signature-256 OBLIGATOIRE (secret de l'app Meta).
 * Secrets : variables Vercel WHATSAPP_APP_SECRET / WHATSAPP_VERIFY_TOKEN (recommandé) ; repli app_settings « whatsapp_webhook ». Jamais loggés.
 * Sans secret configuré, tout POST est refusé : rien n'est traité.
 */
import { NextResponse, type NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { extractButtonEvents, extractTextEvents, verifyMetaSignature } from "@/lib/whatsapp/inbound-core";
import { processButtonEvent } from "@/lib/whatsapp/inbound";

export const dynamic = "force-dynamic";

async function conf(): Promise<{ app_secret?: string; verify_token?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabaseAdmin as any).from("app_settings").select("value").eq("key", "whatsapp_webhook").maybeSingle();
  const v = (data?.value ?? {}) as { app_secret?: string; verify_token?: string };
  // Priorité aux variables d'environnement Vercel (chiffrées, hors base et hors Git) ; la base n'est qu'un repli.
  return { app_secret: process.env.WHATSAPP_APP_SECRET || v.app_secret, verify_token: process.env.WHATSAPP_VERIFY_TOKEN || v.verify_token };
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const { verify_token } = await conf();
  if (q.get("hub.mode") === "subscribe" && verify_token && q.get("hub.verify_token") === verify_token) {
    return new NextResponse(q.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const { app_secret } = await conf();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), app_secret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: true }, { status: 200 }); }
  const events = extractButtonEvents(body);
  try {
    const { processCartEvent, processCityText } = await import("@/lib/whatsapp/abandoned-wa");
    for (const ev of events) {
      if (ev.kind === "cart_yes" || ev.kind === "cart_no") await processCartEvent(ev);
      else await processButtonEvent(ev);
    }
    for (const t of extractTextEvents(body)) await processCityText(t); // réponse « ville » d'un panier abandonné
  } catch (e) {
    console.error("[whatsapp-webhook]", e);
    return NextResponse.json({ ok: false }, { status: 500 }); // Meta réessaiera (l'anti-doublon protège)
  }
  return NextResponse.json({ ok: true, events: events.length }, { status: 200 });
}
