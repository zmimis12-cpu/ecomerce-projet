// Pixels PROPRES à la marque, chargés APRÈS l'image principale (window.__stLater) → n'alourdit pas le LCP.
export function StorePixel({ pixelId, tiktokPixelId, content }: { pixelId?: string; tiktokPixelId?: string; content?: { id: string; name: string; value: number } }) {
  const later = "(function(){var q=[],d=0;function r(){if(d)return;d=1;q.forEach(function(f){try{f()}catch(e){}});q=[]}window.__stLater=function(f){d?f():q.push(f)};setTimeout(r,2500);['touchstart','scroll','keydown'].forEach(function(e){addEventListener(e,r,{once:true,passive:true})})})();";
  const ids = (pixelId ?? "").split(/[,\s]+/).filter((x) => /^\d{8,20}$/.test(x));
  const c = content ? JSON.stringify({ content_name: content.name, content_ids: [content.id], content_type: "product", value: content.value, currency: "MAD" }) : "null";
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: later }} />
      {ids.length > 0 && (
        <script dangerouslySetInnerHTML={{ __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];(window.__stLater||function(f){f()})(function(){t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)})}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');${ids.map((i) => `fbq('init','${i}',{autoConfig:true});`).join("")}window.__stPixelIds='${ids.join(",")}';fbq('track','PageView');${content ? `fbq('track','ViewContent',${c});` : ""}` }} />
      )}
      {tiktokPixelId && /^[A-Z0-9]{10,30}$/.test(tiktokPixelId) && (
        <script dangerouslySetInnerHTML={{ __html: `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i;var a=document.createElement("script");a.async=!0,a.src=i+"?sdkid="+e+"&lib="+t;var s=document.getElementsByTagName("script")[0];s.parentNode.insertBefore(a,s)};(window.__stLater||function(f){f()})(function(){ttq.load('${tiktokPixelId}')});ttq.page();}(window,document,'ttq');` }} />
      )}
    </>
  );
}
