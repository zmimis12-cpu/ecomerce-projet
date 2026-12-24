import { getStore } from "@/lib/stores/config";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ store: string }> }) {
  const { store } = await params;
  const s = await getStore(store);
  const host = new URL(req.url).host;
  const urls = s?.live ? ["/", "/montres", ...s.products.map((p) => `/montres/${p}`), ...s.legal.map((l) => `/infos/${l.slug}`)] : [];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>https://${host}${u === "/" ? "" : u}</loc></url>`).join("\n")}\n</urlset>`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" } });
}
