import { getStore } from "@/lib/stores/config";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ store: string }> }) {
  const { store } = await params;
  const s = await getStore(store);
  const host = new URL(req.url).host;
  const body = s?.live
    ? `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: https://${host}/sitemap.xml\n`
    : `User-agent: facebookexternalhit\nUser-agent: facebookcatalog\nUser-agent: Facebot\nUser-agent: WhatsApp\nUser-agent: Twitterbot\nUser-agent: TelegramBot\nUser-agent: Instagram\nAllow: /\nDisallow: /api/\n\nUser-agent: *\nDisallow: /\n`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
}
