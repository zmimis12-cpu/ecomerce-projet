/* eslint-disable */
// @ts-nocheck
/** Logique de la boutique MONTRELIYA (design validé v3) — exécutée côté client. */
export function initMt(PRODUCTS: any[]) {
  if ((window as any).__mtInit) return; (window as any).__mtInit = true;

    // =========================================================================
    // DATA: MONTRELIYA CATALOG
    // =========================================================================
    
    const FILTER_LABELS = [{ key: 'all', label: 'Toutes' },{ key: 'homme', label: 'Homme' },{ key: 'femme', label: 'Femme' }];

    // State
    let activeFilter = 'all';
    let sortBy = 'default';
    let searchTerm = '';
    let cart = [];
    let modalProduct = null;
    let modalVariantIdx = 0;
    let modalQty = 1;

    const formatMAD = (n) => `${n.toLocaleString('fr-FR')} MAD`;

    // =========================================================================
    // FILTER PILLS & PRODUCT GRID RENDERING
    // =========================================================================
    function getFilteredProducts() {
      let list = PRODUCTS.filter((p) => {
        if (activeFilter === 'homme' && p.category !== 'homme') return false;
        if (activeFilter === 'femme' && p.category !== 'femme') return false;
        if (activeFilter === 'couple' && p.category !== 'couple') return false;
        if (activeFilter === 'nouveautes' && !p.isNew) return false;
        if (activeFilter === 'promotions' && !p.isPromo) return false;
        if (searchTerm) {
          const q = searchTerm.toLowerCase();
          return p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q);
        }
        return true;
      });
      if (sortBy === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
      if (sortBy === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
      return list;
    }

    function countForFilter(key) {
      if (key === 'all') return PRODUCTS.length;
      if (key === 'nouveautes') return PRODUCTS.filter((p) => p.isNew).length;
      if (key === 'promotions') return PRODUCTS.filter((p) => p.isPromo).length;
      return PRODUCTS.filter((p) => p.category === key).length;
    }

    const packTotal = (raw, n) => { if (n < 2) return raw; const disc = n === 2 ? 40 : 100; const v = raw - disc; return v + ((9 - (v % 10) + 10) % 10); };
    function renderFilterPills() {
      const container = document.getElementById('filter-pills');
      container.innerHTML = FILTER_LABELS.map((f) => {
        const isActive = f.key === activeFilter;
        return `
          <button type="button" data-filter="${f.key}" class="h-10 px-4 rounded-full text-[12px] font-medium border shrink-0 transition-colors ${
            isActive
              ? 'bg-carbon text-offwhite border-carbon'
              : 'bg-white text-carbon border-borderline hover:border-carbon'
          }">
            ${f.label} <span class="opacity-65 ml-1">${countForFilter(f.key)}</span>
          </button>
        `;
      }).join('');
      container.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeFilter = btn.dataset.filter;
          renderFilterPills();
          renderProducts();
        });
      });
    }

    function renderProducts() {
      const grid = document.getElementById('products-grid');
      const list = getFilteredProducts();
      if (list.length === 0) {
        grid.innerHTML = `<div class="col-span-full py-12 text-center border border-borderline bg-surface text-muted text-[14px]">Aucune montre ne correspond à ta recherche.</div>`;
        return;
      }
      grid.innerHTML = list.map((p, idx) => {
        const mainImg = p.images[0];
        return `
          <article class="group reveal" style="transition-delay:${(idx % 4) * 90}ms">
            <a href="#/montre/${p.id}" class="relative block aspect-[4/5] w-full overflow-hidden rounded-2xl bg-black">
              <img src="${mainImg}" alt="${p.name}" decoding="async" ${idx < 8 ? '' : 'loading="lazy"'} class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.05]" />
              ${p.isPromo ? `<span class="absolute top-3 left-3 bg-carbon text-offwhite text-[10px] uppercase tracking-[0.12em] px-2.5 py-1 rounded-full font-semibold">Promo</span>` : ''}
              <button type="button" data-quick="${p.id}" aria-label="Ajouter au panier" class="absolute bottom-3 right-3 w-10 h-10 rounded-full bg-white text-carbon text-[20px] leading-none shadow-md hover:bg-gold transition-colors">+</button>
            </a>
            <div class="pt-3">
              <p class="text-[10px] uppercase tracking-[0.14em] text-muted">${p.category === 'couple' ? 'Coffret Couple' : p.category}</p>
              <a href="#/montre/${p.id}" class="block font-semibold text-[14px] text-carbon mt-0.5 hover:text-gold leading-snug">${p.name}</a>
              <p class="mt-0.5 text-[14px] text-carbon">${formatMAD(p.price)}${p.compareAt ? ` <span class="text-[12px] text-muted line-through">${formatMAD(p.compareAt)}</span>` : ''}</p>
            </div>
          </article>
        `;
      }).join('');
      if (window.__mtObserve) grid.querySelectorAll('.reveal').forEach((el) => window.__mtObserve.observe(el));
      grid.querySelectorAll('[data-quick]').forEach((el) => el.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); const p = PRODUCTS.find((x) => x.id === el.dataset.quick); addToCart(p, p.variants[0], 1, true); }));
    }

    // =========================================================================
    // CART LOGIC
    // =========================================================================
    function addToCart(product, variant, qty = 1, openDrawer = true) {
      const key = `${product.id}__${variant.id}`;
      const existing = cart.find((i) => i.key === key);
      if (existing) existing.qty += qty;
      else cart.push({ key, product, variant, qty });
      renderCart();
      if (openDrawer) openCartDrawer();
    }

    function renderCart() {
      const count = cart.reduce((s, i) => s + i.qty, 0);
      const total = packTotal(cart.reduce((s, i) => s + i.product.price * i.qty, 0), cart.reduce((s, i) => s + i.qty, 0));
      const badge = document.getElementById('cart-badge');
      badge.textContent = count;
      badge.classList.toggle('hidden', count === 0);
      badge.classList.toggle('flex', count > 0);
      document.getElementById('cart-count-title').textContent = count;
      document.getElementById('cart-total').textContent = formatMAD(total);
      document.getElementById('cart-checkout-btn').disabled = count === 0;

      const itemsEl = document.getElementById('cart-items');
      if (cart.length === 0) {
        itemsEl.innerHTML = `<p class="text-[13px] text-muted py-10 text-center">Ton panier est vide.</p>`;
        return;
      }
      itemsEl.innerHTML = cart.map((i, idx) => `
        <div class="py-4 flex gap-3">
          <img src="${i.variant.img}" alt="${i.product.name}" class="w-16 h-20 object-cover border border-borderline shrink-0" />
          <div class="flex-1 min-w-0">
            <div class="flex justify-between gap-2">
              <p class="text-[13px] font-medium truncate">${i.product.name}</p>
              <button type="button" data-remove="${idx}" class="text-[11px] text-muted hover:text-carbon">Retirer</button>
            </div>
            
            <div class="flex items-center justify-between mt-3">
              <div class="flex items-center border border-borderline h-8">
                <button type="button" data-dec="${idx}" class="w-7 h-full">-</button>
                <span class="w-7 text-center text-[12px] font-semibold">${i.qty}</span>
                <button type="button" data-inc="${idx}" class="w-7 h-full">+</button>
              </div>
              <span class="text-[13px] font-semibold">${formatMAD(i.product.price * i.qty)}</span>
            </div>
          </div>
        </div>
      `).join('');

      itemsEl.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
        cart.splice(Number(b.dataset.remove), 1); renderCart();
      }));
      itemsEl.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => {
        const item = cart[Number(b.dataset.dec)];
        item.qty -= 1;
        if (item.qty <= 0) cart.splice(Number(b.dataset.dec), 1);
        renderCart();
      }));
      itemsEl.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => {
        cart[Number(b.dataset.inc)].qty += 1;
        renderCart();
      }));
    }

    function openCartDrawer() {
      document.getElementById('cart-drawer').classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    }
    function closeCartDrawer() {
      document.getElementById('cart-drawer').classList.add('hidden');
      document.body.style.overflow = '';
    }

    // =========================================================================
    // PRODUCT PAGE (full LP) + COD CHECKOUT
    // =========================================================================
    const $ = (id) => document.getElementById(id);
    const mtOrder = (d, p, qty, done, failMsg) => window.__mtSubmit(d, p, qty, done, failMsg, packTotal(p.price * qty, qty));
    let curProduct = null, curImg = 0, curQty = 1, stickyObs = null;

    function showHome() {
      $('product-view').classList.add('hidden');
      $('top').classList.remove('hidden');
      $('sticky-buy').classList.add('hidden');
      document.querySelector('.lg\\:hidden.fixed.inset-x-0')?.classList.remove('hidden');
      if (stickyObs) { stickyObs.disconnect(); stickyObs = null; }
      document.title = 'MONTRELIYA — Le temps, à ta façon';
    }

    function route() {
      const h = location.hash;
      const m = h.match(/^#\/montre\/([\w-]+)/);
      if (m) { const p = PRODUCTS.find((x) => x.id === m[1]); if (p) return renderProductPage(p); }
      if (h === '#/panier') return renderCheckoutPage();
      showHome();
    }
    window.addEventListener('hashchange', route);

    function goHomeAnchor(anchor) {
      if (location.hash.startsWith('#/')) history.pushState(null, '', location.pathname);
      showHome();
      requestAnimationFrame(() => { const el = anchor ? $(anchor) : null; if (el) el.scrollIntoView({ behavior: 'smooth' }); else window.scrollTo(0, 0); });
    }
    // Anchor links from header/footer while on a product page
    document.querySelectorAll('a[href^="#"]:not([href^="#/"])').forEach((a) => a.addEventListener('click', (e) => {
      if (!$('product-view').classList.contains('hidden')) { e.preventDefault(); goHomeAnchor(a.getAttribute('href').slice(1)); }
    }));

    function codFormHTML(totalLabel) {
      return `
      <form id="cod-form" class="space-y-3" novalidate>
        <p class="text-[11px] uppercase tracking-[0.12em] font-semibold text-carbon">Commander — Paiement à la livraison</p>
        <input id="cod-name" type="text" placeholder="Nom complet *" class="w-full h-12 px-3 bg-white border border-borderline text-carbon text-[14px] placeholder:text-muted focus:outline-none focus:border-gold" />
        <input id="cod-phone" type="tel" placeholder="Téléphone (06 XX XX XX XX) *" class="w-full h-12 px-3 bg-white border border-borderline text-carbon text-[14px] placeholder:text-muted focus:outline-none focus:border-gold" />
        <input id="cod-city" type="text" placeholder="Ville *" class="w-full h-12 px-3 bg-white border border-borderline text-carbon text-[14px] placeholder:text-muted focus:outline-none focus:border-gold" />
        <input id="cod-address" type="text" placeholder="Adresse de livraison (quartier, rue, imm.) *" class="w-full h-12 px-3 bg-white border border-borderline text-carbon text-[14px] placeholder:text-muted focus:outline-none focus:border-gold" />
        <p id="cod-error" class="hidden text-[12px] text-[#7D2929] bg-[#FDF6F6] border border-[#C98A8A] p-2.5"></p>
        <div class="flex justify-between items-baseline pt-1"><span class="text-[13px] text-muted">Total à payer à la livraison</span><strong id="cod-total" class="text-[20px] text-carbon">${totalLabel}</strong></div>
        <p class="text-[11px] text-gold">Livraison gratuite · Tu paies à la réception, après vérification.</p>
        <button id="cod-submit" type="submit" class="w-full h-[54px] bg-gold text-carbon text-[12px] uppercase tracking-[0.14em] font-bold hover:bg-[#c8ac77] transition-colors">Confirmer la commande</button>
      </form>`;
    }

    function validateCOD() {
      const name = $('cod-name').value.trim(), phone = $('cod-phone').value.trim().replace(/[\s\-\.]/g, ''),
            city = $('cod-city').value.trim(), address = $('cod-address').value.trim(), err = $('cod-error');
      const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); return null; };
      if (name.length < 3) return fail('Indique ton nom complet.');
      if (!/^(\+212|0)(5|6|7)\d{8}$/.test(phone)) return fail('Saisis un numéro marocain valide (ex. 06 12 34 56 78).');
      if (city.length < 2) return fail('Indique ta ville.');
      if (address.length < 5) return fail('Précise ton adresse de livraison.');
      err.classList.add('hidden');
      return { name, phone: $('cod-phone').value.trim(), city, address };
    }

    function successHTML(d, totalLabel) {
      const ref = `MTR-${Math.floor(10000 + Math.random() * 89999)}`;
      return `<div class="py-8 text-center">
        <div class="w-12 h-12 bg-success text-white flex items-center justify-center mx-auto mb-4"><svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg></div>
        <h3 class="font-serif-editorial text-[32px] font-medium mb-2 text-carbon">Commande enregistrée</h3>
        <p class="text-[13px] text-muted mb-5">Merci <strong class="text-carbon">${d.name}</strong>. Référence : <strong class="text-carbon">${ref}</strong>.<br/>Notre équipe t’appellera au <strong class="text-carbon">${d.phone}</strong> pour confirmer ta commande.</p>
        <p class="text-[15px] font-semibold mb-6 text-carbon">Total COD : ${totalLabel}</p>
        <button type="button" id="conf-home" class="h-11 px-7 bg-offwhite text-carbon text-[11px] uppercase tracking-[0.12em] font-semibold">Continuer mes achats</button></div>`;
    }

    function setupSticky(p, formEl) {
      const bar = $('sticky-buy');
      $('sticky-img').src = p.images[0]; $('sticky-name').textContent = p.name; $('sticky-price').textContent = formatMAD(p.price) + ' · livraison gratuite';
      bar.classList.remove('hidden'); bar.classList.add('flex');
      document.querySelector('.lg\\:hidden.fixed.inset-x-0')?.classList.add('hidden');
      $('sticky-btn').onclick = () => formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      stickyObs = new IntersectionObserver((en) => { bar.classList.toggle('translate-y-full', en[0].isIntersecting || en[0].boundingClientRect.top < 0 ? en[0].isIntersecting : false); }, { threshold: 0.2 });
      stickyObs.observe(formEl);
      bar.classList.add('translate-y-full'); setTimeout(() => bar.classList.remove('translate-y-full'), 60);
    }

    function renderProductPage(p) {
      curProduct = p; curImg = 0; curQty = 1;
      $('top').classList.add('hidden');
      const v = $('product-view'); v.classList.remove('hidden');
      document.title = `${p.name} — MONTRELIYA`;
      p.images.forEach((u) => { const im = new Image(); im.decoding = 'async'; im.src = u; });
      const others = PRODUCTS.filter((x) => x.id !== p.id).slice(0, 4);
      const catLabel = p.category === 'femme' ? 'Montre femme' : 'Montre homme';
      v.innerHTML = `
      <div class="bg-white text-carbon">
       <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-10 lg:grid lg:grid-cols-12 lg:gap-12">
        <div class="lg:col-span-7">
          <p class="text-[11px] text-muted mb-3"><a href="#" id="bc-home" class="hover:text-gold">Accueil</a> / <a href="#catalogue" class="hover:text-gold bc-cat">Montres</a></p>
          <div class="relative bg-black border border-borderline" id="gal">
            <img id="gal-main" src="${p.images[0]}" alt="${p.name}" width="760" height="950" fetchpriority="high" decoding="async" class="w-full aspect-[4/5] object-cover" />
            <span id="gal-count" class="absolute top-3 left-3 text-[11px] bg-black/70 text-white px-2 py-1">1 / ${p.images.length}</span>
            <button type="button" id="gal-prev" aria-label="Précédent" class="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 bg-black/60 text-white hover:bg-gold hover:text-carbon">‹</button>
            <button type="button" id="gal-next" aria-label="Suivant" class="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 bg-black/60 text-white hover:bg-gold hover:text-carbon">›</button>
          </div>
          <div class="flex flex-wrap gap-2 mt-2.5">${p.images.map((u, i) => `<button type="button" data-th="${i}" class="th w-[calc(25%-6px)] aspect-[4/5] overflow-hidden bg-black border-2 ${i === 0 ? 'border-gold' : 'border-borderline opacity-70'}"><img src="${u}" decoding="async" class="w-full h-full object-cover" alt="" /></button>`).join('')}</div>
        </div>
        <div class="lg:col-span-5 mt-7 lg:mt-[34px]">
          <p class="text-[11px] uppercase tracking-[0.16em] text-gold font-semibold">${catLabel}</p>
          <h1 class="font-serif-editorial text-[34px] sm:text-[42px] leading-[1.05] font-medium mt-1.5">${p.name}</h1>
          <p class="mt-3 text-[26px] font-semibold">${formatMAD(p.price)}</p>
          <p class="text-[12px] text-muted mt-1">Livraison gratuite · Paiement à la livraison</p>
          <p class="mt-4 text-[14px] text-[#4a4741] leading-relaxed">${p.desc}</p>
          <div class="mt-5 grid grid-cols-3 gap-2">${[1, 2, 3].map((n) => { const t = packTotal(p.price * n, n); const sv = p.price * n - t; return `<button type="button" data-pk="${n}" class="pk border ${n === 1 ? 'border-carbon bg-offwhite' : 'border-borderline'} p-3 text-center transition-colors"><span class="block text-[11px] uppercase tracking-[0.1em] text-muted">${n} montre${n > 1 ? 's' : ''}</span><span class="block text-[16px] font-semibold mt-0.5">${formatMAD(t)}</span>${sv > 0 ? `<span class="block text-[11px] text-success mt-0.5">Tu économises ${formatMAD(sv)}</span>` : `<span class="block text-[11px] text-muted mt-0.5">&nbsp;</span>`}</button>`; }).join('')}</div>
          <div class="mt-5 flex items-center gap-4">
            <div class="flex items-center border border-borderline h-11"><button type="button" id="q-minus" class="w-10 h-full hover:bg-offwhite">−</button><span id="q-val" class="w-10 text-center text-[14px] font-semibold">1</span><button type="button" id="q-plus" class="w-10 h-full hover:bg-offwhite">+</button></div>
            <button type="button" id="add-cart-btn" class="h-11 px-5 border border-carbon text-carbon text-[11px] uppercase tracking-[0.12em] font-semibold hover:bg-carbon hover:text-offwhite transition-colors">Ajouter au panier</button>
          </div>
          <div id="form-wrap" class="mt-6 p-5 bg-offwhite border border-borderline">${codFormHTML(formatMAD(p.price))}</div>
          <ul class="mt-6 space-y-2 text-[13px] text-[#4a4741]">
            <li class="flex gap-2"><span class="text-gold">✓</span>Paiement à la livraison (COD)</li>
            <li class="flex gap-2"><span class="text-gold">✓</span>Livraison gratuite au Maroc</li>
            <li class="flex gap-2"><span class="text-gold">✓</span>Tu peux vérifier la montre avant de payer</li>
            <li class="flex gap-2"><span class="text-gold">✓</span>Confirmation par téléphone</li>
          </ul>
        </div>
       </div>
       <div class="max-w-3xl mx-auto px-4 sm:px-6 pb-12 divide-y divide-borderline border-y border-borderline">
         <div class="py-5"><h3 class="font-serif-editorial text-[22px] mb-1">Description</h3><p class="text-[13px] text-muted leading-relaxed">${p.desc} Les caractéristiques techniques détaillées seront confirmées par notre équipe lors de l’appel de confirmation.</p></div>
         <div class="py-5"><h3 class="font-serif-editorial text-[22px] mb-1">Livraison</h3><p class="text-[13px] text-muted leading-relaxed">Livraison gratuite partout au Maroc. Le délai exact t’est confirmé par téléphone après ta commande. Tu paies en espèces au livreur.</p></div>
         <div class="py-5"><h3 class="font-serif-editorial text-[22px] mb-1">Une question ?</h3><p class="text-[13px] text-muted leading-relaxed">Notre équipe t’appelle pour confirmer ta commande avant l’expédition.</p></div>
       </div>
       <div class="bg-white text-carbon border-t border-borderline"><div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
         <p class="text-[11px] uppercase tracking-[0.16em] text-gold font-semibold mb-1.5">Tu aimeras aussi</p>
         <h2 class="font-serif-editorial text-[34px] leading-none font-medium mb-8">Complète ta collection.</h2>
         <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">${others.map((o) => `<a href="#/montre/${o.id}" class="group flex flex-col bg-white border border-borderline"><div class="aspect-[4/5] overflow-hidden"><img src="${o.images[0]}" class="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500" loading="lazy" alt="${o.name}"/></div><div class="p-3 flex-1"><p class="text-[10px] uppercase tracking-[0.1em] text-muted">${o.category === 'femme' ? 'Femme' : 'Homme'}</p><p class="text-[13px] font-medium leading-snug">${o.name}</p><p class="text-[13px] font-semibold mt-1">${formatMAD(o.price)}</p></div></a>`).join('')}</div>
       </div></div>
      </div>`;
      window.scrollTo(0, 0);
      p.images.forEach((u) => { const im = new Image(); im.src = u; });
      const setImg = (i) => { curImg = (i + p.images.length) % p.images.length; $('gal-main').src = p.images[curImg]; $('gal-count').textContent = `${curImg + 1} / ${p.images.length}`; v.querySelectorAll('.th').forEach((t, k) => { t.classList.toggle('border-gold', k === curImg); t.classList.toggle('border-borderline', k !== curImg); t.classList.toggle('opacity-70', k !== curImg); }); };
      $('gal-prev').onclick = () => setImg(curImg - 1); $('gal-next').onclick = () => setImg(curImg + 1);
      v.querySelectorAll('.th').forEach((t) => t.onclick = () => setImg(Number(t.dataset.th)));
      let x0 = null; const gal = $('gal');
      gal.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
      gal.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) setImg(curImg + (dx < 0 ? 1 : -1)); x0 = null; });
      const upd = () => { $('q-val').textContent = curQty; $('cod-total').textContent = formatMAD(packTotal(p.price * curQty, curQty)); v.querySelectorAll('.pk').forEach((b) => { const on = Number(b.dataset.pk) === curQty; b.classList.toggle('border-carbon', on); b.classList.toggle('bg-offwhite', on); b.classList.toggle('border-borderline', !on); }); };
      v.querySelectorAll('.pk').forEach((b) => b.onclick = () => { curQty = Number(b.dataset.pk); upd(); });
      $('q-minus').onclick = () => { curQty = Math.max(1, curQty - 1); upd(); };
      $('q-plus').onclick = () => { curQty += 1; upd(); };
      $('add-cart-btn').onclick = () => addToCart(p, p.variants[0], curQty, true);
      $('bc-home').onclick = (e) => { e.preventDefault(); goHomeAnchor(null); };
      v.querySelector('.bc-cat').onclick = (e) => { e.preventDefault(); goHomeAnchor('catalogue'); };
      $('cod-form').addEventListener('submit', (e) => {
        e.preventDefault(); const d = validateCOD(); if (!d) return;
        mtOrder(d, p, curQty, () => { $('form-wrap').innerHTML = successHTML(d, formatMAD(packTotal(p.price * curQty, curQty))); $('conf-home').onclick = () => goHomeAnchor('catalogue'); });
      });
      setupSticky(p, $('form-wrap'));
    }

    function renderCheckoutPage() {
      if (cart.length === 0) { history.replaceState(null, '', location.pathname); return showHome(); }
      $('top').classList.add('hidden');
      const v = $('product-view'); v.classList.remove('hidden'); $('sticky-buy').classList.add('hidden');
      const total = packTotal(cart.reduce((s, i) => s + i.product.price * i.qty, 0), cart.reduce((s, i) => s + i.qty, 0));
      v.innerHTML = `<div class="bg-white text-carbon"><div class="max-w-xl mx-auto px-4 py-10">
        <h1 class="font-serif-editorial text-[38px] mb-5">Ta commande</h1>
        <div class="divide-y divide-borderline border-y border-borderline mb-6">${cart.map((i) => `<div class="py-3 flex gap-3 items-center"><img src="${i.variant.img}" class="w-14 h-[70px] object-cover border border-borderline" alt=""/><div class="flex-1 text-[13px]"><p class="font-medium">${i.product.name}</p><p class="text-muted">Qté ${i.qty}</p></div><span class="text-[13px] font-semibold">${formatMAD(i.product.price * i.qty)}</span></div>`).join('')}</div>
        <div id="form-wrap" class="p-5 bg-offwhite border border-borderline">${codFormHTML(formatMAD(total))}</div></div></div>`;
      window.scrollTo(0, 0);
      $('cod-form').addEventListener('submit', (e) => {
        e.preventDefault(); const d = validateCOD(); if (!d) return;
        mtOrder(d, cart[0].product, cart[0].qty, () => { $('form-wrap').innerHTML = successHTML(d, formatMAD(total)); cart = []; renderCart(); $('conf-home').onclick = () => { history.pushState(null, '', location.pathname); showHome(); window.scrollTo(0, 0); }; }, cart.length > 1 ? 'Panier multi-produits : commande par article bientôt disponible.' : '');
      });
    }

    // =========================================================================
    // EVENT LISTENERS
    // =========================================================================
    $('sort-select').addEventListener('change', (e) => { sortBy = e.target.value; renderProducts(); });
    document.querySelectorAll('[data-filter-jump]').forEach((btn) => btn.addEventListener('click', () => {
      if (!$('product-view').classList.contains('hidden')) { history.pushState(null, '', location.pathname); showHome(); }
      activeFilter = btn.dataset.filterJump; renderFilterPills(); renderProducts();
      $('catalogue').scrollIntoView({ behavior: 'smooth' });
    }));
    $('spotlight-order-btn').addEventListener('click', () => { location.hash = '#/montre/olevs-noir'; });
    $('spotlight-cart-btn').addEventListener('click', () => { const p = PRODUCTS.find((x) => x.id === 'olevs-noir'); addToCart(p, p.variants[0], 1, true); });
    $('cart-open-btn').addEventListener('click', openCartDrawer);
    $('cart-close-btn').addEventListener('click', closeCartDrawer);
    $('cart-overlay').addEventListener('click', closeCartDrawer);
    $('cart-checkout-btn').addEventListener('click', () => { if (cart.length > 0) { closeCartDrawer(); location.hash = '#/panier'; } });

    // Mobile Menu
    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      document.getElementById('mobile-drawer').classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    });
    const closeMobileMenu = () => {
      document.getElementById('mobile-drawer').classList.add('hidden');
      document.body.style.overflow = '';
    };
    document.getElementById('mobile-drawer-close').addEventListener('click', closeMobileMenu);
    document.getElementById('mobile-drawer-overlay').addEventListener('click', closeMobileMenu);
    document.querySelectorAll('.mobile-link').forEach((a) => a.addEventListener('click', closeMobileMenu));

    // Search
    document.getElementById('search-toggle-btn').addEventListener('click', () => {
      const bar = document.getElementById('search-bar');
      bar.classList.toggle('hidden');
      if (!bar.classList.contains('hidden')) document.getElementById('search-input').focus();
    });
    document.getElementById('search-close-btn').addEventListener('click', () => {
      searchTerm = '';
      document.getElementById('search-input').value = '';
      document.getElementById('search-bar').classList.add('hidden');
      renderProducts();
    });
    document.getElementById('search-input').addEventListener('input', (e) => {
      searchTerm = e.target.value.trim();
      renderProducts();
      if (searchTerm) document.getElementById('catalogue').scrollIntoView({ behavior: 'smooth' });
    });

    // FAQ Accordion
    document.querySelectorAll('.faq-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = btn.closest('.faq-item');
        item.classList.toggle('open');
      });
    });

    
    (function heroStack(){
      const feat=['olevs-noir','belbi','poedagar-chrono-bleu-or','curren-rose-gold','citizen-chrono-bleu'].map((id)=>PRODUCTS.find((x)=>x.id===id)).filter(Boolean);
      const st=document.getElementById('hero-stack'); if(!st||!feat.length) return;
      st.innerHTML=feat.map((p)=>`<a href="#/montre/${p.id}" class="hs-card"><img src="${p.images[0]}" alt="${p.name}"/><span class="hs-pill"><span>${p.name}</span><b>${formatMAD(p.price)}</b></span></a>`).join('');
      const cards=[...st.children]; let cur=0;
      function lay(){ const n=cards.length; cards.forEach((c,i)=>{ let d=(i-cur+n)%n; if(d>n/2) d-=n; c.dataset.pos=Math.abs(d)>1?'far':String(d); }); }
      st.classList.add('hs-intro'); lay(); setTimeout(()=>st.classList.remove('hs-intro'),2200); setInterval(()=>{cur=(cur+1)%cards.length;lay();},3600);
      const mq=document.getElementById('marquee-big');
      if(mq){ const words=['Montres homme','Montres femme','Paiement à la livraison','Livraison gratuite','Vérifie avant de payer']; const imgs=PRODUCTS.slice(0,12).map((p)=>p.images[0]);
        const row=()=>`<div class="flex items-center gap-8 px-4 shrink-0">${words.map((w,i)=>`<img src="${imgs[(i*2)%imgs.length]}" alt="" class="w-14 h-14 rounded-full object-cover bg-black border border-borderline"/><span class="text-[34px] sm:text-[48px] font-semibold tracking-[-0.03em] whitespace-nowrap">${w}</span>`).join('')}</div>`;
        mq.innerHTML=row()+row(); }
    })();
    // Reveal-on-scroll observer
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add('visible');
      });
    }, { threshold: 0.1 });
    window.__mtObserve = observer;
    document.querySelectorAll('.collection-card, #histoire > *, #faq .faq-item, section.bg-surface .grid > div, #footer .grid > div').forEach((el, i) => { el.classList.add('reveal'); el.style.transitionDelay = ((i % 4) * 100) + 'ms'; });
    document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));
    document.querySelectorAll('#products-grid .reveal').forEach((el) => observer.observe(el));

    document.getElementById('spot-img').src = PRODUCTS.find((x)=>x.id==='olevs-noir').images[0];
    window.addEventListener('scroll',()=>document.querySelector('header').classList.toggle('scrolled',scrollY>8),{passive:true});
    // Init
    route();
    renderFilterPills();
    renderProducts();
    renderCart();
  
}
