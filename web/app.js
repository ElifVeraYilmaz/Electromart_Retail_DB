'use strict';
/* UI layer: hash router, customer storefront and the staff-only admin panel. */

const SESSION_KEY = 'techretail_session';
const CART_KEY = 'techretail_cart';

const TRY = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fmt = n => TRY.format(n || 0);
const fdate = iso => iso ? new Date(iso).toLocaleDateString('tr-TR') : '—';
const fdt = iso => iso ? new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function lsGet(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }

let session = null;   // { kind: 'customer' | 'staff', id }, set by resolveSession() in supabase.js
let cart = lsGet(CART_KEY, []);           // [{ product_id, quantity }]
const pos = { store_id: null, lines: [], customer_id: null, redeem: false, last: null };

/* ---------------- session & roles ---------------- */
const me = () => !session ? null : session.kind === 'customer' ? getCustomer(session.id) : getEmployee(session.id);
const isStaff = () => session && session.kind === 'staff' && getEmployee(session.id)?.is_active;
const isCustomer = () => session && session.kind === 'customer' && getCustomer(session.id)?.is_active;

const ADMIN_PAGES = [
  ['dashboard', 'Dashboard', 'Overview'],
  ['pos', 'Create Sale (POS)', 'Operations'],
  ['returns', 'Returns', 'Operations'],
  ['online', 'Online Orders', 'Operations'],
  ['inventory', 'Store Inventory', 'Stock'],
  ['po', 'Purchase Orders', 'Stock'],
  ['products', 'Products & Categories', 'Catalog'],
  ['suppliers', 'Suppliers', 'Catalog'],
  ['customers', 'Customers & Loyalty', 'People'],
  ['employees', 'Employees', 'People'],
  ['reports', 'Sales Reports', 'Analysis'],
  ['db', 'Database Tables', 'Analysis'],
];
// Role-based access control (use case diagram: Store Manager inherits Employee).
// 1.4 / 1.6: store employees are restricted to their own branch, managers have network-wide oversight.
// 1.8: the database administrator can use every function; a cashier records sales and views basic product info.
function allowedPages() {
  const e = isStaff() ? getEmployee(session.id) : null;
  if (!e) return [];
  if (e.job_title === 'Admin') return ADMIN_PAGES.map(p => p[0]);
  if (e.job_title === 'Store Manager') return ADMIN_PAGES.map(p => p[0]).filter(p => p !== 'db');
  return ['dashboard', 'pos', 'returns', 'products']; // Cashier (products is read-only)
}
const isCashier = () => getEmployee(session.id).job_title === 'Cashier';
function scopeStores() {
  const e = getEmployee(session.id);
  return e.job_title === 'Cashier' ? db.store.filter(s => s.store_id === e.store_id) : db.store;
}
const scopeIds = () => scopeStores().map(s => s.store_id);
const physicalScope = () => scopeStores().filter(s => !s.web_store);

/* ---------------- helpers ---------------- */
function toast(msg, cls = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + cls; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
function openModal(html) {
  $('#modalRoot').innerHTML = `<div class="modal-bg" data-act="bgClose"><div class="modal">${html}</div></div>`;
  labelTableCells($('#modalRoot'));
}
// Copies each column header onto its cells so phones can show table rows as "label: value" cards.
function labelTableCells(root) {
  root.querySelectorAll('table').forEach(t => {
    const head = t.querySelector('tr');
    if (!head || !head.querySelector('th')) return;
    const labels = [...head.children].map(th => th.textContent.trim());
    head.classList.add('head');
    [...t.querySelectorAll('tr')].slice(1).forEach(tr => [...tr.children].forEach((td, i) => { td.dataset.label = td.colSpan > 1 ? '' : labels[i] || ''; }));
  });
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
const tag = (txt, cls = '') => `<span class="tag ${cls}">${esc(txt)}</span>`;
const statusTag = s => tag(s, { PENDING: 'warn', SHIPPED: 'blue', DELIVERED: 'ok', CANCELLED: 'bad' }[s]);
const tierTag = t => `<span class="tag tier-${t}">${t}</span>`;
const storeLabel = s => s.web_store ? `${s.store_name} (warehouse)` : s.store_name;
const storeOpts = (stores, sel) => stores.map(s => `<option value="${s.store_id}" ${s.store_id === sel ? 'selected' : ''}>${esc(storeLabel(s))}</option>`).join('');
const icon = p => `<span class="thumb" style="background:${artBg(p)}">${productArt(p)}</span>`;
function stockTag(inv) {
  if (!inv || !inv.is_available) return tag('Not sold here');
  if (inv.quantity_on_hand <= 0) return tag('Out of stock', 'bad');
  if (inv.quantity_on_hand <= 3) return tag(`Only ${inv.quantity_on_hand} left`, 'warn');
  return tag('In stock', 'ok');
}
function logHtml(log) {
  return `<div class="log">${log.map(l => `<div class="${l.cls}">${esc(l.msg)}</div>`).join('')}</div>`;
}
function saveCart() { lsSet(CART_KEY, cart); }
const cartCount = () => cart.reduce((s, l) => s + l.quantity, 0);
function inScopeSales() { const ids = scopeIds(); return activeSales().filter(s => ids.includes(s.store_id)); }
function daysAgoIso(n) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d.toISOString(); }

/* ---------------- nav ---------------- */
function renderNav() {
  const u = me();
  const h = location.hash || '#/';
  const on = cond => cond ? 'class="on"' : '';
  const shopOn = h === '#/' || h.startsWith('#/?') || h.startsWith('#/p/');
  let links = `<a href="#/" ${on(shopOn)}>Products</a>`;
  links += `<a href="#/loyalty" ${on(h.startsWith('#/loyalty'))}>Loyalty program</a>`;
  if (isCustomer()) links += `<a href="#/account" ${on(h.startsWith('#/account'))}>My account</a>`;
  if (isStaff()) links += `<a href="#/admin" ${on(h.startsWith('#/admin'))}>Admin panel</a>`; // only staff ever see this link
  const who = session
    ? `<div class="userpill"><span class="dot"></span><span class="name">${esc(fullName(u))}</span><button data-act="logout">Log out</button></div>`
    : `<a class="btn blue sm" href="#/login">Log in</a>`;
  $('#mainNav').innerHTML = `<div class="links">${links}</div><div class="acts"><div class="langsw" role="group" aria-label="Language" data-notr>${['tr', 'en'].map(l => `<button data-act="setLang" data-l="${l}" class="${lang === l ? 'on' : ''}" aria-pressed="${lang === l}">${l.toUpperCase()}</button>`).join('')}</div>${who}
    <a class="cartbtn" href="#/cart" aria-label="Cart, ${cartCount()} items">${CART_SVG}${cartCount() ? `<span class="badge-count">${cartCount()}</span>` : ''}</a></div>`;
}

/* ---------------- router ---------------- */
let lastPath = null;
function render() {
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(qs || '');
  const parts = (path || '/').split('/').filter(Boolean);
  renderNav();
  let html;
  switch (parts[0]) {
    case undefined: html = shopPage(params); break;
    case 'p': html = productPage(+parts[1]); break;
    case 'cart': html = cartPage(); break;
    case 'login': html = loginPage(); break;
    case 'register': html = registerPage(); break;
    case 'account': html = accountPage(); break;
    case 'loyalty': html = loyaltyPage(); break;
    case 'admin': html = adminPage(parts[1] || 'dashboard', params); break;
    default: html = '<div class="card">Page not found.</div>';
  }
  $('#app').innerHTML = html;
  $('#app').classList.toggle('wide', parts[0] === 'admin');
  labelTableCells($('#app'));
  updateCalc();
  if (path !== lastPath) window.scrollTo(0, 0); // filter changes keep the scroll position
  lastPath = path;
}

/* ================= STOREFRONT ================= */
const CART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2"/><circle cx="10" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/></svg>';
const SEARCH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

function stockLine(inv, store) {
  if (!inv || !inv.is_available) return `<div class="stock none">Not sold at ${esc(store.store_name)}</div>`;
  const q = inv.quantity_on_hand;
  if (q <= 0) return `<div class="stock bad">Out of stock at ${esc(store.store_name)}</div>`;
  if (q <= 3) return `<div class="stock warn">Only ${q} left at ${esc(store.store_name)}</div>`;
  return `<div class="stock">${q} in stock at ${esc(store.store_name)}</div>`;
}
function bestSellers(days = 30, n = 3) {
  const since = daysAgoIso(days), qty = {};
  activeSales().filter(s => s.sale_datetime >= since).forEach(s => saleItems(s.sale_id).forEach(i => { qty[i.product_id] = (qty[i.product_id] || 0) + i.quantity; }));
  return Object.entries(qty).sort((a, b) => b[1] - a[1]).slice(0, n).map(([pid]) => +pid);
}
function shopLink(params, changes) {
  const p = new URLSearchParams(params);
  Object.entries(changes).forEach(([k, v]) => { if (v === null || v === '') p.delete(k); else p.set(k, v); });
  const s = p.toString();
  return '#/' + (s ? '?' + s : '');
}

function liveStockCard(p) {
  const stores = db.store.filter(s => s.is_active);
  const rows = stores.map(s => ({ s, inv: getInv(s.store_id, p.product_id) }));
  const max = Math.max(1, ...rows.map(r => r.inv ? r.inv.quantity_on_hand : 0));
  return `<div class="live">
    <div class="head"><div class="art" style="background:${artBg(p)}">${productArt(p)}</div>
      <div><b>${esc(p.product_name)}</b><span>Best seller this month</span></div></div>
    ${rows.map(({ s, inv }) => `<div class="srow ${s.web_store ? 'web' : ''}">
      <span>${esc(s.web_store ? 'Warehouse' : s.store_name)}</span>
      <div class="t"><div class="f" style="width:${inv ? inv.quantity_on_hand / max * 100 : 0}%"></div></div>
      <span class="q">${inv ? inv.quantity_on_hand : '–'}</span>
      <span class="p">${inv ? fmt(inv.unit_price).replace(/,\d\d$/, '') : 'Not sold'}</span></div>`).join('')}
    <div class="foot-note">Same product, a different stock level and price in every store.</div>
  </div>`;
}

function shopPage(params) {
  const stores = db.store.filter(s => s.is_active);
  const store = getStore(+params.get('store')) || webStore();
  const cat = params.get('cat') ? +params.get('cat') : null;
  const q = (params.get('q') || '').toLowerCase();
  const catIds = cat ? categoryAndChildren(cat) : null;
  const root = cat ? rootCategory(cat) : null;
  const items = db.product.filter(p => p.is_active)
    .filter(p => !catIds || catIds.includes(p.category_id))
    .filter(p => !q || (p.product_name + ' ' + p.brand + ' ' + p.barcode).toLowerCase().includes(q));
  const rate = isCustomer() ? getDiscountRate(session.id) : 0;
  const top = bestSellers();
  const featured = getProduct(top[0]) || db.product[0];
  const roots = db.category.filter(c => !c.parent_category_id);
  const subs = root ? db.category.filter(c => c.parent_category_id === root) : [];
  const flag = (p, inv) => top.includes(p.product_id) ? 'Best seller'
    : inv && inv.quantity_on_hand > 0 && inv.quantity_on_hand <= 3 ? 'Low stock' : '';
  return `
  <section class="hero">
    <div>
      ${rate ? `<div class="tier-note">Your ${esc(getLoyalty(session.id).tier_level.toLowerCase())} membership takes ${Math.round(rate * 100)}% off every order</div>` : ''}
      <h1>Shop online. Check every store.</h1>
      <p>Prices and stock come straight from each store's own inventory. Online orders ship from our central warehouse, and in-store purchases come off that store's own shelves.</p>
      <div class="ctas">
        <button class="btn primary lg" data-act="scrollProducts">Browse products</button>
        <a class="btn ghost-light lg" href="#/p/${featured.product_id}">Compare store prices</a>
      </div>
    </div>
    ${liveStockCard(featured)}
    <div class="live-tag">Live stock</div>
  </section>

  <div class="shop-head" id="productsTop">
    <div><h2>Browse products</h2><p>Showing prices and stock for ${store.web_store ? 'the online store. Online orders ship from the central warehouse.' : `the ${esc(store.store_name)} store. Online orders always use web store prices.`}</p></div>
    <div class="storepick"><label for="storeSel">Show prices for</label><select id="storeSel" data-change="shopStore">${stores.map(s => `<option value="${s.store_id}" ${s.store_id === store.store_id ? 'selected' : ''}>${esc(s.web_store ? 'Online store (central warehouse)' : s.store_name + ', ' + s.city)}</option>`).join('')}</select></div>
  </div>
  <div class="filters">
    <div class="pills">
      <a href="${shopLink(params, { cat: null })}" class="${!cat ? 'on' : ''}">All</a>
      ${roots.map(r => `<a href="${shopLink(params, { cat: r.category_id })}" class="${root === r.category_id ? 'on' : ''}">${esc(r.category_name)}</a>`).join('')}
    </div>
    <form class="search" data-form="search">${SEARCH_SVG}<input name="q" placeholder="Search products" aria-label="Search products" value="${esc(params.get('q') || '')}"></form>
  </div>
  ${subs.length ? `<div class="subpills"><a href="${shopLink(params, { cat: root })}" class="${cat === root ? 'on' : ''}">All ${esc(getCategory(root).category_name.toLowerCase())}</a>${subs.map(c => `<a href="${shopLink(params, { cat: c.category_id })}" class="${cat === c.category_id ? 'on' : ''}">${esc(c.category_name)}</a>`).join('')}</div>` : '<div style="height:10px"></div>'}
  <div class="products">
    ${items.map(p => {
      const inv = getInv(store.store_id, p.product_id);
      const canBuy = store.web_store && inv && inv.is_available && inv.quantity_on_hand > 0;
      const f = flag(p, inv);
      return `<article class="pcard">
        <a href="#/p/${p.product_id}" class="pimg" style="background:${artBg(p)}" aria-label="${esc(p.product_name)}">${f ? `<span class="flag">${f}</span>` : ''}${productArt(p)}</a>
        <div class="pbody">
          <div class="pmeta"><span>${esc(getCategory(p.category_id).category_name)}</span><span>${esc(p.brand)}</span></div>
          <a class="name" href="#/p/${p.product_id}">${esc(p.product_name)}</a>
          ${stockLine(inv, store)}
          <div class="pfoot">
            <div class="price">${inv ? fmt(inv.unit_price) : '—'}${inv && inv.unit_price < p.base_price ? `<span class="strike">${fmt(p.base_price)}</span>` : ''}</div>
            <button class="iconbtn" data-act="addCart" data-id="${p.product_id}" ${canBuy ? '' : 'disabled'} title="${canBuy ? 'Add to cart' : store.web_store ? 'Out of stock online' : 'In-store price; switch to the online store to order'}" aria-label="Add ${esc(p.product_name)} to cart">+</button>
          </div>
        </div>
      </article>`;
    }).join('') || `<div class="empty card" style="grid-column:1/-1"><h2>No products match</h2><p>Try another category or clear the search.</p><a class="btn" href="#/">Show all products</a></div>`}
  </div>`;
}

function productPage(id) {
  const p = getProduct(id);
  if (!p || !p.is_active) return '<div class="card empty"><h2>Product not found</h2><a class="btn" href="#/">Back to products</a></div>';
  const ws = webStore(), inv = getInv(ws.store_id, id);
  const max = inv ? inv.quantity_on_hand : 0;
  const stores = db.store.filter(s => s.is_active);
  return `
  <div class="crumbs"><a href="#/">Products</a> / ${esc(categoryPath(p.category_id)).replace(/ › /g, ' / ')}</div>
  <div class="pdetail">
    <div class="pimg" style="background:${artBg(p)}">${productArt(p)}</div>
    <div>
      <div class="pmeta" style="justify-content:flex-start;gap:12px"><span>${esc(p.brand)}</span></div>
      <h1>${esc(p.product_name)}</h1>
      <p class="muted" style="font-size:16px">${esc(p.description)}</p>
      <dl class="specs"><dt>Brand</dt><dd>${esc(p.brand)}</dd><dt>Barcode</dt><dd class="mono">${esc(p.barcode)}</dd><dt>Category</dt><dd>${esc(categoryPath(p.category_id))}</dd><dt>List price</dt><dd>${fmt(p.base_price)}</dd></dl>
      <div class="price" style="font-size:34px">${inv ? fmt(inv.unit_price) : '—'}</div>
      <div class="small muted" style="margin:4px 0 10px">Online price</div>
      ${stockLine(inv, ws)}
      <form class="qty-row" data-form="addCartQty">
        <input type="hidden" name="id" value="${id}">
        <input type="number" name="qty" min="1" max="${max}" value="1" aria-label="Quantity" ${max ? '' : 'disabled'}>
        <button class="btn primary lg" ${max ? '' : 'disabled'}>Add to cart</button>
      </form>
    </div>
  </div>
  <div class="card">
    <h2>Price and stock by store</h2>
    <p class="muted small">Every store keeps its own stock and sets its own price. Some products aren't carried in every store.</p>
    <div class="tbl-wrap"><table>
      <tr><th>Store</th><th>Address</th><th class="num">Price</th><th>Stock</th></tr>
      ${stores.map(s => { const i = getInv(s.store_id, id); return `<tr>
        <td><b>${esc(s.web_store ? 'Online store' : s.store_name)}</b>${s.web_store ? '<div class="small muted">Central warehouse</div>' : ''}</td>
        <td class="muted">${s.web_store ? 'Ships to your address' : esc(`${s.street}, ${s.district}/${s.city}`)}</td>
        <td class="num"><b>${i ? fmt(i.unit_price) : '—'}</b></td><td>${stockLine(i, s)}</td></tr>`; }).join('')}
    </table></div>
  </div>`;
}

/* ================= LOYALTY PROGRAM (public) ================= */
// Tiers are upgraded on the next purchase, so spending can already be above the next threshold.
const nextTierText = (spend, next) => TIERS[next].min > spend
  ? `Spend ${fmt(TIERS[next].min - spend)} more to reach ${titleCase(next)}.`
  : `Your next purchase moves you up to ${titleCase(next)}.`;
const TIER_PERKS = {
  BRONZE: ['1 point for every 100 ₺', 'Spend points like cash, 1 point = 1 ₺', 'Purchase history in one place'],
  SILVER: ['Everything in Bronze', '3% off every order', 'Applies online and at the register'],
  GOLD: ['Everything in Silver', '5% off every order', 'Points and discount on the same order'],
  PLATINUM: ['Everything in Gold', '8% off every order', 'Our highest tier, kept for good'],
};
const titleCase = t => t[0] + t.slice(1).toLowerCase();

function memberCard({ name, tier, cardNo, points }) {
  return `<div class="mcard">
    <div class="mcard-top"><span class="mcard-brand"><span class="logo">EM</span>ElectroMart Rewards</span><span class="tag tier-${tier}">${titleCase(tier)}</span></div>
    <div class="chip"></div>
    <div class="mcard-no">${esc(cardNo)}</div>
    <div class="mcard-bottom"><div><small>Member</small>${esc(name)}</div><div class="right"><small>Points</small>${esc(points)}</div></div>
  </div>`;
}

function loyaltyPage() {
  const cust = isCustomer() ? getCustomer(session.id) : null;
  const la = cust ? getLoyalty(cust.customer_id) : null;
  const member = !!(la && la.is_active);
  const spend = cust ? customerSpend(cust.customer_id) : 0;
  const myTier = member ? la.tier_level : null;
  const nextTier = member ? TIER_ORDER[TIER_ORDER.indexOf(myTier) + 1] : null;
  const fmtCard = no => no.replace(/^(LC\d{2})(\d{4})(\d{4})$/, '$1 $2 $3');

  let head, cta, card;
  if (member) {
    head = `<h1>Welcome back, ${esc(cust.first_name)}.</h1><p>You're a ${titleCase(myTier)} member with ${la.points_balance} points to spend. ${nextTier ? nextTierText(spend, nextTier) : 'You are on our highest tier.'}</p>`;
    cta = `<a class="btn primary lg" href="#/account">See my points and orders</a><a class="btn ghost-light lg" href="#/">Start shopping</a>`;
    card = memberCard({ name: fullName(cust), tier: myTier, cardNo: fmtCard(la.loyalty_card_no), points: la.points_balance });
  } else if (cust) {
    head = `<h1>Every purchase pays you back.</h1><p>You have an account, so joining takes one click. Your past purchases count toward your first tier right away.</p>`;
    cta = `<button class="btn primary lg" data-act="joinLoyalty">Join ElectroMart Rewards</button>`;
    card = memberCard({ name: fullName(cust), tier: 'BRONZE', cardNo: 'LC•• •••• ••••', points: 0 });
  } else {
    head = `<h1>Every purchase pays you back.</h1><p>ElectroMart Rewards is free. Earn points online and in every store, spend them like cash, and get up to 8% off as your tier grows.</p>`;
    cta = isStaff() ? `<a class="btn ghost-light lg" href="#/admin/customers">View members in the admin panel</a>`
      : `<a class="btn primary lg" href="#/register">Create an account and join</a><a class="btn ghost-light lg" href="#/login">Log in</a>`;
    card = memberCard({ name: 'Your name here', tier: 'BRONZE', cardNo: 'LC•• •••• ••••', points: 0 });
  }

  const guestBanner = !session ? `<div class="notice"><div><b>Log in to use these benefits.</b> Discounts and points only apply to orders placed by a signed-in member, or at the register when you show your card.</div><a class="btn blue" href="#/login">Log in</a></div>` : '';

  return `
  <section class="hero loyalty-hero">
    <div>${head}<div class="ctas">${cta}</div></div>
    <div class="mcard-wrap">${card}</div>
  </section>
  ${guestBanner}

  <div class="shop-head"><div><h2>Four tiers, one card</h2><p>Your tier depends on your total spending. Tiers only go up, never down.</p></div></div>
  <div class="tiers">
    ${TIER_ORDER.map(t => `<div class="tier ${t === myTier ? 'on' : ''}">
      <div class="row between"><span class="tag tier-${t}">${titleCase(t)}</span>${t === myTier ? '<span class="you">Your tier</span>' : ''}</div>
      <div class="tier-rate">${TIERS[t].rate ? Math.round(TIERS[t].rate * 100) + '%' : '0%'}<small>off every order</small></div>
      <div class="tier-min">${TIERS[t].min ? `From ${fmt(TIERS[t].min)} total spending` : 'As soon as you join'}</div>
      <ul>${TIER_PERKS[t].map(x => `<li>${x}</li>`).join('')}</ul>
      ${t === nextTier ? `<div class="tier-progress"><div style="width:${Math.min(100, spend / TIERS[t].min * 100)}%"></div></div><div class="small muted">${TIERS[t].min > spend ? fmt(TIERS[t].min - spend) + ' to go' : 'Your next purchase moves you up to ' + titleCase(t)}</div>` : ''}
    </div>`).join('')}
  </div>

  <div class="grid g2" style="margin-top:44px;align-items:start">
    <div class="card">
      <h2>How it works</h2>
      <ol class="steps">
        <li><b>Join for free.</b> Create an account, or tick the loyalty box when you register.</li>
        <li><b>Identify yourself.</b> Log in when you order online, or give your card number or email at the register.</li>
        <li><b>Collect points.</b> You get 1 point for every 100 ₺ you pay, after discounts.</li>
        <li><b>Spend or climb.</b> Use points as cash on your next order, and move up a tier as your spending grows.</li>
      </ol>
      <p class="small muted">Purchases without a card stay anonymous and don't earn points. Points from returned or cancelled items are taken back.</p>
    </div>
    <div class="card calc">
      <h2>See what you'd get</h2>
      <div class="grid g2" style="gap:12px">
        <div class="field"><label for="calcAmt">Order total (₺)</label><input id="calcAmt" type="number" min="0" step="100" value="${50000}" data-input="calc"></div>
        <div class="field"><label for="calcTier">Tier</label><select id="calcTier" data-input="calc">${TIER_ORDER.map(t => `<option value="${t}" ${t === (myTier || 'GOLD') ? 'selected' : ''}>${titleCase(t)}</option>`).join('')}</select></div>
      </div>
      <div id="calcOut"></div>
    </div>
  </div>`;
}
function updateCalc() {
  const out = $('#calcOut');
  if (!out) return;
  const amt = Math.max(0, +$('#calcAmt').value || 0), t = $('#calcTier').value;
  const disc = r2(amt * TIERS[t].rate), pay = r2(amt - disc), pts = Math.floor(pay * POINT_PER_TL);
  out.innerHTML = `<div class="calc-rows">
    <div><span>Tier discount</span><b>− ${fmt(disc)}</b></div>
    <div><span>You pay</span><b>${fmt(pay)}</b></div>
    <div class="hl"><span>Points earned</span><b>+${pts} points (${fmt(pts)} to spend later)</b></div></div>`;
}

function cartPage() {
  const ws = webStore();
  if (!cart.length) return `<div class="card"><h1>Your cart</h1><p class="muted">Your cart is empty.</p><a class="btn primary" href="#/">Continue shopping</a></div>`;
  const rows = cart.map(l => ({ l, p: getProduct(l.product_id), inv: getInv(ws.store_id, l.product_id) }));
  const subtotal = rows.reduce((s, r) => s + (r.inv ? r.inv.unit_price * r.l.quantity : 0), 0);
  const problems = rows.filter(r => !r.inv || r.inv.quantity_on_hand < r.l.quantity);
  let checkout;
  if (isCustomer()) {
    const c = getCustomer(session.id), la = getLoyalty(c.customer_id);
    const rate = getDiscountRate(c.customer_id), disc = r2(subtotal * rate);
    checkout = `
      <form data-form="checkout" class="stack">
        <div class="row between"><span>Subtotal</span><b>${fmt(subtotal)}</b></div>
        ${la && la.is_active ? `
          <div class="row between"><span>${tierTag(la.tier_level)} discount (${Math.round(rate * 100)}%)</span><b>− ${fmt(disc)}</b></div>
          <label class="inline-check"><input type="checkbox" name="redeem"> Redeem my ${la.points_balance} points (1 point = 1 ₺)</label>`
        : `<p class="muted small">Join the loyalty program from <a href="#/account">My Account</a> to earn points and tier discounts.</p>`}
        <div class="field"><label>Shipping address</label><textarea name="addr" rows="2" required>${esc(`${c.street || ''}, ${c.district || ''}/${c.city || ''}`)}</textarea></div>
        <button class="btn primary" ${problems.length ? 'disabled' : ''}>Place order</button>
        ${problems.length ? '<p class="small" style="color:var(--bad)">Some items exceed available stock.</p>' : ''}
      </form>`;
  } else if (isStaff()) {
    checkout = `<p class="muted">You are logged in as staff. Use <a href="#/admin/pos">Create Sale (POS)</a> for in-store sales.</p>`;
  } else {
    checkout = `<p>Online orders need an account, so we know where to ship and can show you your order status.</p>
      <div class="row"><a class="btn primary" href="#/login">Log in</a><a class="btn" href="#/register">Register</a></div>`;
  }
  return `
  <h1>Your cart</h1>
  <div class="split">
    <div class="card cart-list">
      ${rows.map(({ l, p, inv }) => `<div class="cart-row">
        <a href="#/p/${p.product_id}" class="cart-art" style="background:${artBg(p)}">${productArt(p)}</a>
        <div class="cart-info">
          <a class="cart-name" href="#/p/${p.product_id}">${esc(p.product_name)}</a>
          <div class="small muted">${inv ? fmt(inv.unit_price) : '—'} each</div>
          ${inv && inv.quantity_on_hand < l.quantity ? tag(`Only ${inv.quantity_on_hand} available`, 'bad') : ''}
        </div>
        <div class="cart-qty">
          <button class="btn sm" data-act="cartQty" data-id="${p.product_id}" data-d="-1" aria-label="Decrease quantity">−</button>
          <span>${l.quantity}</span>
          <button class="btn sm" data-act="cartQty" data-id="${p.product_id}" data-d="1" aria-label="Increase quantity">+</button>
        </div>
        <div class="cart-total">${inv ? fmt(inv.unit_price * l.quantity) : '—'}</div>
        <button class="cart-remove" data-act="cartRemove" data-id="${p.product_id}" aria-label="Remove ${esc(p.product_name)}">Remove</button>
      </div>`).join('')}
    </div>
    <div class="card"><h2>Checkout</h2>${checkout}</div>
  </div>`;
}

function loginPage() {
  const demo = [
    ['customer', 'ali@example.com', CUSTOMER_DEMO_PASSWORD, 'Customer · Gold member'],
    ['customer', 'emre@example.com', CUSTOMER_DEMO_PASSWORD, 'Customer · not in loyalty program'],
    ['staff', 'admin@electromart.com', STAFF_DEMO_PASSWORD, 'Admin · all stores'],
    ['staff', 'ayse.yilmaz@electromart.com', STAFF_DEMO_PASSWORD, 'Store Manager · Kadıköy'],
    ['staff', 'deniz.aydin@electromart.com', STAFF_DEMO_PASSWORD, 'Store Manager · Web Store'],
    ['staff', 'mehmet.kaya@electromart.com', STAFF_DEMO_PASSWORD, 'Cashier · Kadıköy'],
  ];
  return `
  <div class="login-wrap">
    <div class="card">
      <img class="login-logo" src="electromart-logo.png" alt="ElectroMart, Technology &amp; Retail">
      <h1>Log in</h1>
      <p class="muted small">Customers and staff use the same form. Staff accounts open the admin panel.</p>
      <form data-form="login">
        <div class="field"><label for="loginEmail">Email</label><input id="loginEmail" name="email" type="email" required autocomplete="username"></div>
        <div class="field"><label for="loginPw">Password</label><input id="loginPw" name="password" type="password" required autocomplete="current-password"></div>
        <button class="btn primary" style="width:100%">Log in</button>
      </form>
      <p class="small">No account? <a href="#/register">Register</a></p>
    </div>
    <div class="card">
      <h2>Demo accounts</h2>
      <p class="muted small">Click to log in instantly.</p>
      ${demo.map(([k, e, pw, d]) => `<div class="demo-acc"><div><div class="mono">${e}</div><div class="small muted">${d} · pw: <span class="mono">${pw}</span></div></div>
        <button class="btn sm" data-act="demoLogin" data-e="${e}" data-p="${pw}">Use</button></div>`).join('')}
    </div>
  </div>`;
}

function registerPage() {
  return `
  <div class="card" style="max-width:640px;margin:0 auto">
    <h1>Create account</h1>
    <form data-form="register">
      <div class="grid g2">
        <div class="field"><label>First name</label><input name="first_name" required maxlength="50"></div>
        <div class="field"><label>Last name</label><input name="last_name" required maxlength="50"></div>
        <div class="field"><label>Email</label><input name="email" type="email" required maxlength="100"></div>
        <div class="field"><label>Password</label><input name="password" type="password" minlength="6" required></div>
        <div class="field"><label>Phone</label><input name="phone" maxlength="20"></div>
        <div class="field"><label>Birth date</label><input name="birth_date" type="date"></div>
        <div class="field"><label>City</label><input name="city" maxlength="50"></div>
        <div class="field"><label>District</label><input name="district" maxlength="50"></div>
      </div>
      <div class="field"><label>Street</label><input name="street" maxlength="150"></div>
      <label class="inline-check field"><input type="checkbox" name="loyalty" checked> Join the frequent-shopper (loyalty) program</label>
      <button class="btn primary">Register</button>
    </form>
  </div>`;
}

function accountPage() {
  if (!isCustomer()) return `<div class="card">Please <a href="#/login">log in</a> as a customer.</div>`;
  const c = getCustomer(session.id), la = getLoyalty(c.customer_id);
  const sales = db.sale.filter(s => s.customer_id === c.customer_id).sort((a, b) => b.sale_datetime.localeCompare(a.sale_datetime));
  const spend = customerSpend(c.customer_id);
  let loyalty;
  if (la && la.is_active) {
    const idx = TIER_ORDER.indexOf(la.tier_level), next = TIER_ORDER[idx + 1];
    const pct = next ? Math.min(100, Math.round(spend / TIERS[next].min * 100)) : 100;
    loyalty = `<div class="stack">
      <div class="row between"><span>Card no</span><span class="mono">${la.loyalty_card_no}</span></div>
      <div class="row between"><span>Tier</span>${tierTag(la.tier_level)}</div>
      <div class="row between"><span>Discount</span><b>${Math.round(TIERS[la.tier_level].rate * 100)}%</b></div>
      <div class="row between"><span>Points balance</span><b>${la.points_balance}</b></div>
      <div class="row between"><span>Tier since</span><span>${fdate(la.tier_joined_date)}</span></div>
      ${next ? `<div><div class="small muted">${nextTierText(spend, next)}</div><div class="bar" style="grid-template-columns:1fr"><div class="track"><div class="fill" style="width:${pct}%"></div></div></div></div>` : '<div class="small muted">Highest tier reached.</div>'}
      <p class="small muted">Earn 1 point per 100 ₺. Points can be used in stores and online.</p></div>`;
  } else {
    loyalty = `<p>You are not a member of the loyalty program. Members earn points on every purchase and Silver / Gold / Platinum tiers get extra discounts. <a href="#/loyalty">See all benefits</a></p>
      <button class="btn primary" data-act="joinLoyalty">Join loyalty program</button>`;
  }
  return `
  <h1>My account</h1>
  <div class="grid g3">
    <div class="card"><h2>Profile</h2>
      <form data-form="profile">
        <div class="field"><label>Name</label><input value="${esc(fullName(c))}" disabled></div>
        <div class="field"><label>Email</label><input value="${esc(c.email)}" disabled></div>
        <div class="field"><label>Phone</label><input name="phone" value="${esc(c.phone)}"></div>
        <div class="grid g2" style="gap:8px">
          <div class="field"><label>City</label><input name="city" value="${esc(c.city)}"></div>
          <div class="field"><label>District</label><input name="district" value="${esc(c.district)}"></div>
        </div>
        <div class="field"><label>Street</label><input name="street" value="${esc(c.street)}"></div>
        <button class="btn">Save contact info</button>
      </form>
    </div>
    <div class="card"><h2>Loyalty account</h2>${loyalty}</div>
    <div class="card"><h2>Change password</h2>
      <form data-form="password">
        <div class="field"><label>Current password</label><input type="password" name="old" required></div>
        <div class="field"><label>New password</label><input type="password" name="new" minlength="6" required></div>
        <button class="btn">Change password</button>
      </form>
      <p class="small muted">Passwords are kept by Supabase Auth, hashed, never as plain text.</p>
    </div>
  </div>
  <div class="card" style="margin-top:16px">
    <h2>Purchase history</h2>
    <p class="small muted">Both online orders and in-store purchases where you identified yourself with your loyalty card.</p>
    ${sales.length ? `<div class="tbl-wrap"><table>
      <tr><th>#</th><th>Date</th><th>Channel</th><th>Items</th><th class="num">Discount</th><th class="num">Total</th><th>Status</th><th></th></tr>
      ${sales.map(s => { const o = getOnlineOrder(s.sale_id); const st = getStore(s.store_id); return `<tr>
        <td>${s.sale_id}</td><td class="nowrap">${fdt(s.sale_datetime)}</td>
        <td>${st.web_store ? tag('Online', 'blue') : esc(st.store_name)}</td>
        <td>${saleItems(s.sale_id).map(i => `${i.quantity}× ${esc(getProduct(i.product_id).product_name)}${returnedQty(i.sale_item_id) ? ` ${tag(returnedQty(i.sale_item_id) + ' returned', 'warn')}` : ''}`).join('<br>')}</td>
        <td class="num">${fmt(s.discount_amount)}</td><td class="num"><b>${fmt(s.total_amount)}</b></td>
        <td>${o ? statusTag(o.order_status) + (o.tracking_number ? `<div class="small mono">${o.tracking_number}</div>` : '') : tag('Completed', 'ok')}</td>
        <td>${o && o.order_status === 'PENDING' ? `<button class="btn sm" data-act="custCancel" data-id="${s.sale_id}">Cancel</button>` : ''}</td></tr>`; }).join('')}
    </table></div>` : '<p class="muted">No purchases yet.</p>'}
  </div>`;
}

/* ================= ADMIN ================= */
function adminPage(sub, params) {
  if (!isStaff()) {
    return `<div class="card restricted"><div class="big">🔒</div><h1>Staff only</h1>
      <p class="muted">The admin panel is only available to employees. Customer accounts cannot see this page.</p>
      <a class="btn primary" href="#/login">Log in as staff</a></div>`;
  }
  const allowed = allowedPages();
  const e = getEmployee(session.id);
  let body;
  if (!allowed.includes(sub)) body = `<div class="card restricted"><div class="big">⛔</div><h1>No permission</h1><p class="muted">Your role (${esc(e.job_title)}) cannot access this page.</p></div>`;
  else body = ({
    dashboard: adminDashboard, pos: adminPos, returns: adminReturns, online: adminOnline, inventory: adminInventory,
    po: adminPo, products: adminProducts, suppliers: adminSuppliers, customers: adminCustomers,
    employees: adminEmployees, reports: adminReports, db: adminDb,
  })[sub](params);
  let lastGrp = '';
  const side = ADMIN_PAGES.filter(p => allowed.includes(p[0])).map(([k, label, grp]) => {
    const g = grp !== lastGrp ? `<div class="grp">${grp}</div>` : ''; lastGrp = grp;
    return `${g}<a href="#/admin/${k}" class="${k === sub ? 'active' : ''}">${label}</a>`;
  }).join('');
  return `<div class="admin">
    <aside class="side">
      <div class="who"><div class="avatar">${esc(e.first_name[0] + e.last_name[0])}</div><div><b>${esc(fullName(e))}</b><span>${esc(e.job_title)}, ${e.job_title === 'Admin' ? 'all stores' : esc(getStore(e.store_id).store_name)}</span></div></div>
      ${side}
    </aside>
    <section>${body}</section>
  </div>`;
}

function adminDashboard() {
  const ids = scopeIds();
  const sales = inScopeSales();
  const today = daysAgoIso(0), d30 = daysAgoIso(29);
  const s30 = sales.filter(s => s.sale_datetime >= d30);
  const rev = arr => arr.reduce((t, s) => t + s.total_amount, 0);
  const low = db.store_inventory.filter(i => ids.includes(i.store_id) && i.is_available && i.quantity_on_hand < i.reorder_level);
  const pending = db.online_order.filter(o => o.order_status === 'PENDING' && ids.includes(find('sale', s => s.sale_id === o.sale_id).store_id));
  const openPo = db.purchase_order.filter(p => ids.includes(p.store_id) && !poIsFullyReceived(p.po_id));
  const byStore = scopeStores().map(st => ({ st, v: rev(s30.filter(s => s.store_id === st.store_id)) }));
  const maxStore = Math.max(1, ...byStore.map(x => x.v));
  const days = [...Array(14)].map((_, i) => { const from = daysAgoIso(13 - i), to = daysAgoIso(12 - i); return { from, v: rev(sales.filter(s => s.sale_datetime >= from && s.sale_datetime < to)) }; });
  const maxDay = Math.max(1, ...days.map(d => d.v));
  const prodQty = {};
  s30.forEach(s => saleItems(s.sale_id).forEach(i => { prodQty[i.product_id] = (prodQty[i.product_id] || 0) + i.quantity; }));
  const top = Object.entries(prodQty).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const canCc = allowedPages().includes('inventory');
  return `
  <h1>Dashboard</h1>
  <div class="grid g4">
    <div class="card kpi dark"><div class="l">Revenue today</div><div class="v">${fmt(rev(sales.filter(s => s.sale_datetime >= today)))}</div></div>
    <div class="card kpi"><div class="l">Revenue · last 30 days</div><div class="v">${fmt(rev(s30))}</div><div class="small muted">${s30.length} sales</div></div>
    <div class="card kpi"><div class="l">Items below reorder level</div><div class="v" style="color:${low.length ? 'var(--warn)' : 'inherit'}">${low.length}</div><div class="small"><a href="#/admin/inventory?low=1">View</a></div></div>
    <div class="card kpi"><div class="l">Pending online orders / open POs</div><div class="v">${pending.length} / ${openPo.length}</div></div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>Sales by store · last 30 days</h2><div class="bars">
      ${byStore.map(x => `<div class="bar"><span>${esc(x.st.store_name)}</span><div class="track"><div class="fill" style="width:${x.v / maxStore * 100}%"></div></div><span class="right">${fmt(x.v)}</span></div>`).join('')}
    </div></div>
    <div class="card"><h2>Daily revenue · last 14 days</h2>
      <div class="cols">${days.map(d => `<div class="c" style="height:${d.v / maxDay * 100}%" title="${fdate(d.from)}: ${fmt(d.v)}"></div>`).join('')}</div>
      <div class="row between small muted"><span>${fdate(days[0].from)}</span><span>today</span></div>
    </div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>Top products · last 30 days</h2><div class="tbl-wrap"><table>
      <tr><th>Product</th><th class="num">Units</th></tr>
      ${top.map(([pid, q]) => `<tr><td>${icon(getProduct(+pid))} ${esc(getProduct(+pid).product_name)}</td><td class="num">${q}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">No sales</td></tr>'}
    </table></div></div>
    <div class="card"><h2>Low stock</h2><div class="tbl-wrap"><table>
      <tr><th>Store</th><th>Product</th><th class="num">On hand</th><th class="num">Reorder lvl</th></tr>
      ${low.slice(0, 8).map(i => `<tr class="low"><td>${esc(getStore(i.store_id).store_name)}</td><td>${esc(getProduct(i.product_id).product_name)}</td><td class="num">${i.quantity_on_hand}</td><td class="num">${i.reorder_level}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">All good</td></tr>'}
    </table></div></div>
  </div>
  ${canCc ? `<div class="card" style="margin-top:16px">
    <h2>Concurrency control demo</h2>
    <p class="muted small">Two customers try to buy the <b>last unit</b> of the same product at the same moment. With row locking (<span class="mono">SELECT … FOR UPDATE</span>) the second transaction waits, sees 0 and rolls back. Without locking both read 1, both commit, and one unit is sold twice (lost update / overselling). This is a simulation; no data is written.</p>
    <div class="row"><button class="btn blue" data-act="ccRun" data-lock="1">Run with locking</button><button class="btn" data-act="ccRun" data-lock="0">Run without locking</button></div>
    <div id="ccLog" style="margin-top:12px"></div>
  </div>` : ''}`;
}

function adminPos() {
  const stores = physicalScope();
  if (!stores.length) return `<div class="card"><h1>Create Sale</h1><p class="muted">Your store is the web store; online sales are created by customers on the website.</p></div>`;
  if (!stores.some(s => s.store_id === pos.store_id)) { pos.store_id = (stores.find(s => s.store_id === me().store_id) || stores[0]).store_id; pos.lines = []; }
  const invs = db.store_inventory.filter(i => i.store_id === pos.store_id && i.is_available && getProduct(i.product_id).is_active);
  const cust = pos.customer_id ? getCustomer(pos.customer_id) : null;
  const la = cust ? getLoyalty(cust.customer_id) : null;
  const rate = getDiscountRate(pos.customer_id);
  const subtotal = pos.lines.reduce((s, l) => s + getInv(pos.store_id, l.product_id).unit_price * l.quantity, 0);
  const disc = r2(subtotal * rate);
  const last = pos.last;
  return `
  <h1>Create Sale (POS)</h1>
  <div class="split wide-left">
    <div class="card stack">
      <div class="row">
        <div style="flex:1"><label>Store</label><select data-change="posStore">${storeOpts(stores, pos.store_id)}</select></div>
        <div style="flex:1"><label>Cashier</label><input value="${esc(fullName(me()))}" disabled></div>
      </div>
      <form data-form="posBarcode" class="row" style="align-items:flex-end">
        <div style="flex:3"><label>Scan or type barcode</label><input name="barcode" placeholder="e.g. ${esc((getProduct(invs[0]?.product_id) || {}).barcode || '')}" autocomplete="off"></div>
        <button class="btn">Add by barcode</button>
      </form>
      <form data-form="posAdd" class="row" style="align-items:flex-end">
        <div style="flex:3"><label>Product</label><select name="pid">${invs.map(i => { const p = getProduct(i.product_id); return `<option value="${p.product_id}">${esc(p.product_name)} — ${fmt(i.unit_price)} (stock ${i.quantity_on_hand})</option>`; }).join('')}</select></div>
        <div style="flex:1"><label>Qty</label><input type="number" name="qty" min="1" value="1"></div>
        <button class="btn blue">Add</button>
      </form>
      <div class="tbl-wrap"><table>
        <tr><th>Product</th><th class="num">Unit price</th><th class="num">Qty</th><th class="num">Line</th><th></th></tr>
        ${pos.lines.map((l, idx) => { const i = getInv(pos.store_id, l.product_id); return `<tr><td>${esc(getProduct(l.product_id).product_name)}</td><td class="num">${fmt(i.unit_price)}</td><td class="num">${l.quantity}</td><td class="num">${fmt(i.unit_price * l.quantity)}</td><td><button class="btn sm" data-act="posRemove" data-i="${idx}">✕</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">No items yet.</td></tr>'}
      </table></div>
    </div>
    <div class="card stack">
      <h2>Customer</h2>
      ${cust ? `<div class="row between"><div><b>${esc(fullName(cust))}</b><div class="small muted">${esc(cust.email)}</div></div>${la && la.is_active ? tierTag(la.tier_level) : tag('No loyalty')}</div>
        <button class="btn sm" data-act="posAnon">Switch to anonymous</button>`
      : `<p class="muted small">Anonymous sale (physical stores allow anonymous customers). Identify a loyalty member to apply tier discount and earn points:</p>
        <form data-form="posCust" class="row"><input name="key" placeholder="Loyalty card no or email" style="flex:1"><button class="btn">Find</button></form>`}
      <hr style="border:0;border-top:1px solid var(--border);width:100%">
      <div class="row between"><span>Subtotal</span><b>${fmt(subtotal)}</b></div>
      <div class="row between"><span>Tier discount (${Math.round(rate * 100)}%)</span><b>− ${fmt(disc)}</b></div>
      ${la && la.is_active ? `<label class="inline-check"><input type="checkbox" data-change="posRedeem" ${pos.redeem ? 'checked' : ''}> Redeem ${la.points_balance} points</label>` : ''}
      <div class="row between" style="font-size:18px"><span>Total</span><b>${fmt(subtotal - disc - (pos.redeem && la ? Math.min(la.points_balance, Math.floor(subtotal - disc)) : 0))}</b></div>
      <button class="btn primary" data-act="posComplete" ${pos.lines.length ? '' : 'disabled'}>Complete sale</button>
    </div>
  </div>
  ${last ? `<div class="card" style="margin-top:16px">
    <h2>✅ Sale #${last.sale.sale_id} completed</h2>
    <p>Total ${fmt(last.sale.total_amount)} (discount ${fmt(last.sale.discount_amount)})${last.earned ? ` · +${last.earned} points earned` : ''}${last.redeemed ? ` · ${last.redeemed} points redeemed` : ''}${last.upgraded ? ` · 🎉 tier upgraded to ${last.upgraded}` : ''}</p>
    ${last.replenishment.length ? `<p><b>Automatic replenishment:</b> stock fell below reorder level, purchase order(s) created:</p>${last.replenishment.map(r => logHtml(r.log)).join('<br>')}` : '<p class="muted small">Stock levels checked by the replenishment algorithm — no reorder needed.</p>'}
  </div>` : ''}`;
}

function adminReturns(params) {
  const sid = params.get('sale') ? +params.get('sale') : null;
  const sale = sid ? find('sale', s => s.sale_id === sid) : null;
  const e = me();
  const retStores = physicalScope().length ? physicalScope() : scopeStores();
  let detail = '';
  if (sid && !sale) detail = '<p style="color:var(--bad)">Sale not found.</p>';
  else if (sale) {
    const o = getOnlineOrder(sale.sale_id);
    detail = `<div class="card" style="margin-top:16px">
      <h2>Sale #${sale.sale_id} · ${esc(getStore(sale.store_id).store_name)} · ${fdt(sale.sale_datetime)}</h2>
      <p class="muted small">Customer: ${sale.customer_id ? esc(fullName(getCustomer(sale.customer_id))) : 'anonymous'} ${o ? '· Online order ' + statusTag(o.order_status) : ''}</p>
      <div class="tbl-wrap"><table>
        <tr><th>Item</th><th class="num">Sold</th><th class="num">Returned</th><th class="num">Unit price</th><th>Return</th></tr>
        ${saleItems(sale.sale_id).map(si => `<tr>
          <td>${esc(getProduct(si.product_id).product_name)}</td><td class="num">${si.quantity}</td><td class="num">${returnedQty(si.sale_item_id)}</td><td class="num">${fmt(si.unit_price)}</td>
          <td>${returnableQty(si) > 0 ? `<form data-form="doReturn" class="row">
            <input type="hidden" name="si" value="${si.sale_item_id}">
            <input type="number" name="qty" min="1" max="${returnableQty(si)}" value="1" style="width:70px">
            <input name="reason" placeholder="Reason" style="width:150px" maxlength="100">
            <select name="store" style="width:130px">${storeOpts(retStores, e.store_id)}</select>
            <label class="inline-check"><input type="checkbox" name="restock" checked> Restock</label>
            <button class="btn sm primary">Process</button></form>` : tag('Fully returned')}</td></tr>`).join('')}
      </table></div>
      <p class="small muted">validate(): returned quantity can never exceed the purchased quantity; online orders must be DELIVERED. calculateRefund() deducts the proportional line discount.</p>
    </div>`;
  }
  const ids = scopeIds();
  const rets = db.return_transaction.filter(r => ids.includes(r.store_id)).sort((a, b) => b.return_id - a.return_id);
  return `
  <h1>Returns</h1>
  <div class="card"><form data-form="findSale" class="row"><div style="flex:1"><label>Sale ID (receipt number)</label><input name="sid" type="number" min="1" value="${sid || ''}" required></div><button class="btn blue" style="align-self:flex-end">Look up sale</button></form></div>
  ${detail}
  <div class="card" style="margin-top:16px"><h2>Return history</h2><div class="tbl-wrap"><table>
    <tr><th>#</th><th>Date</th><th>Sale</th><th>Product</th><th class="num">Qty</th><th class="num">Refund</th><th>Reason</th><th>Store</th><th>Employee</th></tr>
    ${rets.map(r => { const si = find('sale_item', i => i.sale_item_id === r.sale_item_id); return `<tr><td>${r.return_id}</td><td class="nowrap">${fdt(r.return_date)}</td><td><a href="#/admin/returns?sale=${si.sale_id}">#${si.sale_id}</a></td><td>${esc(getProduct(si.product_id).product_name)}</td><td class="num">${r.quantity}</td><td class="num">${fmt(r.refund_amount)}</td><td>${esc(r.reason || '—')}</td><td>${esc(getStore(r.store_id).store_name)}</td><td>${esc(fullName(getEmployee(r.employee_id)) || '—')}</td></tr>`; }).join('') || '<tr><td colspan="9" class="muted">No returns</td></tr>'}
  </table></div></div>`;
}

function adminOnline(params) {
  const f = params.get('status') || 'ALL';
  const orders = db.online_order.filter(o => f === 'ALL' || o.order_status === f).map(o => ({ o, s: find('sale', s => s.sale_id === o.sale_id) }))
    .sort((a, b) => b.s.sale_datetime.localeCompare(a.s.sale_datetime));
  return `
  <h1>Online Orders</h1>
  <div class="row" style="margin-bottom:12px">${['ALL', ...ORDER_STATUS].map(s => `<a class="btn sm ${s === f ? 'blue' : ''}" href="#/admin/online?status=${s}">${s}</a>`).join('')}</div>
  <div class="card"><div class="tbl-wrap"><table>
    <tr><th>#</th><th>Date</th><th>Customer and address</th><th>Items</th><th class="num">Total</th><th>Status</th><th>Actions</th></tr>
    ${orders.map(({ o, s }) => `<tr>
      <td>${s.sale_id}</td><td class="nowrap">${fdt(s.sale_datetime)}</td><td>${esc(fullName(getCustomer(s.customer_id)))}<div class="small muted">${esc(o.shipping_address)}</div></td>
      <td class="small">${saleItems(s.sale_id).map(i => `${i.quantity}× ${esc(getProduct(i.product_id).product_name)}`).join('<br>')}</td>
      <td class="num">${fmt(s.total_amount)}</td>
      <td>${statusTag(o.order_status)}${o.tracking_number ? `<div class="mono">${o.tracking_number}</div>` : ''}${o.shipped_date ? `<div class="small muted">shipped ${fdate(o.shipped_date)}</div>` : ''}${o.delivered_date ? `<div class="small muted">delivered ${fdate(o.delivered_date)}</div>` : ''}</td>
      <td class="nowrap">${o.order_status === 'PENDING' ? `<button class="btn sm blue" data-act="ship" data-id="${s.sale_id}">Ship</button> <button class="btn sm" data-act="cancelOrder" data-id="${s.sale_id}">Cancel</button>` : ''}
        ${o.order_status === 'SHIPPED' ? `<button class="btn sm blue" data-act="deliver" data-id="${s.sale_id}">Mark delivered</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No orders</td></tr>'}
  </table></div></div>`;
}

function sold30(storeId, productId) {
  const since = daysAgoIso(29);
  return activeSales().filter(s => s.store_id === storeId && s.sale_datetime >= since)
    .reduce((t, s) => t + saleItems(s.sale_id).filter(i => i.product_id === productId).reduce((a, i) => a + i.quantity, 0), 0);
}
function adminInventory(params) {
  const stores = scopeStores();
  const sid = params.get('store') ? +params.get('store') : (stores.find(s => s.store_id === me().store_id) || stores[0]).store_id;
  const lowOnly = params.get('low') === '1';
  const rows = db.store_inventory.filter(i => i.store_id === sid && (!lowOnly || i.quantity_on_hand < i.reorder_level))
    .sort((a, b) => a.product_id - b.product_id);
  const lowCount = db.store_inventory.filter(i => i.store_id === sid && i.quantity_on_hand < i.reorder_level).length;
  return `
  <h1>Store Inventory</h1>
  <div class="card row" style="margin-bottom:16px">
    <div style="min-width:180px"><label>Store</label><select data-change="invStore">${storeOpts(stores, sid)}</select></div>
    <label class="inline-check" style="align-self:flex-end"><input type="checkbox" data-change="invLow" ${lowOnly ? 'checked' : ''}> Only below reorder level (${lowCount})</label>
    <span class="spacer"></span>
    <button class="btn" data-act="invAdd" data-store="${sid}" style="align-self:flex-end">+ Add product to store</button>
    <button class="btn primary" data-act="replenishAll" data-store="${sid}" style="align-self:flex-end">Run auto-replenishment</button>
  </div>
  <div class="card"><div class="tbl-wrap"><table>
    <tr><th>Product</th><th class="num">On hand</th><th class="num">Sold (30 days)</th><th class="num">Unit price</th><th class="num">Reorder level</th><th class="num">Reorder qty</th><th class="num">Incoming</th><th>Status</th><th>Actions</th></tr>
    ${rows.map(i => {
      const p = getProduct(i.product_id);
      const incoming = db.purchase_order_item.filter(x => x.product_id === i.product_id && x.quantity_received < x.quantity_ordered && find('purchase_order', o => o.po_id === x.po_id).store_id === sid).reduce((t, x) => t + x.quantity_ordered - x.quantity_received, 0);
      const low = i.quantity_on_hand < i.reorder_level;
      return `<tr class="${low ? 'low' : ''}">
        <td>${icon(p)} ${esc(p.product_name)} ${p.is_active ? '' : tag('inactive', 'bad')}</td>
        <td class="num"><b>${i.quantity_on_hand}</b></td><td class="num">${sold30(sid, i.product_id)}</td><td class="num">${fmt(i.unit_price)}</td><td class="num">${i.reorder_level}</td><td class="num">${i.reorder_quantity}</td>
        <td class="num">${incoming || '—'}</td>
        <td>${!i.is_available ? tag('Unavailable') : low ? tag('Reorder', 'warn') : tag('OK', 'ok')}</td>
        <td class="nowrap"><button class="btn sm" data-act="invEdit" data-s="${sid}" data-p="${i.product_id}">Edit</button> <button class="btn sm" data-act="replenishOne" data-s="${sid}" data-p="${i.product_id}">Check reorder</button></td></tr>`;
    }).join('') || '<tr><td colspan="9" class="muted">No rows</td></tr>'}
  </table></div>
  <p class="small muted">Rows highlighted are below <span class="mono">reorder_level</span>. "Run auto-replenishment" executes algorithm 3.5 for each of them: it skips products with enough incoming stock, picks the latest active supplier and creates a purchase order of <span class="mono">reorder_quantity</span>.</p></div>`;
}

function adminPo() {
  const ids = scopeIds();
  const pos_ = db.purchase_order.filter(p => ids.includes(p.store_id)).sort((a, b) => b.po_id - a.po_id);
  return `
  <div class="row between"><h1>Purchase Orders</h1><button class="btn primary" data-act="newPo">+ New purchase order</button></div>
  <div class="card"><div class="tbl-wrap"><table>
    <tr><th>PO #</th><th>Date</th><th>Store</th><th>Supplier</th><th>Products</th><th class="num">Total cost</th><th>Status</th><th></th></tr>
    ${pos_.map(p => { const items = poItems(p.po_id); const rec = items.reduce((t, i) => t + i.quantity_received, 0); const full = poIsFullyReceived(p.po_id);
      return `<tr><td>${p.po_id}</td><td>${fdate(p.order_date)}</td><td>${esc(getStore(p.store_id).store_name)}</td><td>${esc(getSupplier(p.supplier_id).company_name)}</td>
      <td class="small">${items.map(i => `${i.quantity_received}/${i.quantity_ordered} ${esc(getProduct(i.product_id).product_name)}`).join('<br>')}</td>
      <td class="num">${fmt(poTotalCost(p.po_id))}</td>
      <td>${full ? tag('Received', 'ok') : rec ? tag('Partial', 'warn') : tag('Open', 'blue')}</td>
      <td>${full ? '' : `<button class="btn sm blue" data-act="receivePo" data-id="${p.po_id}">Receive</button>`}</td></tr>`; }).join('')}
  </table></div></div>`;
}

function adminProducts(params) {
  const ro = isCashier();
  const q = (params.get('q') || '').toLowerCase();
  const prods = db.product.filter(p => !q || (p.product_name + ' ' + p.brand + ' ' + p.barcode).toLowerCase().includes(q));
  const totalStock = pid => db.store_inventory.filter(i => i.product_id === pid).reduce((t, i) => t + i.quantity_on_hand, 0);
  const tree = (parent, depth) => db.category.filter(c => c.parent_category_id === parent).map(c =>
    `<div style="padding:3px 0 3px ${depth * 18}px">${depth ? '└ ' : ''}<b>${esc(c.category_name)}</b> <span class="small muted">${esc(c.description || '')} · ${db.product.filter(p => p.category_id === c.category_id).length} products</span></div>${tree(c.category_id, depth + 1)}`).join('');
  return `
  <div class="row between"><h1>Products & Categories</h1>${ro ? '' : '<button class="btn primary" data-act="editProduct" data-id="0">+ New product</button>'}</div>
  <form class="card row" data-form="productSearch" style="margin-bottom:16px"><div style="flex:1"><label for="pq">Search by name, brand or barcode</label><input id="pq" name="q" value="${esc(params.get('q') || '')}"></div><button class="btn blue" style="align-self:flex-end">Search</button></form>
  <div class="card"><div class="tbl-wrap"><table>
    <tr><th>#</th><th>Product</th><th>Category</th><th class="num">Base price</th><th class="num">Total stock</th><th>Status</th><th></th></tr>
    ${prods.map(p => `<tr><td>${p.product_id}</td><td>${icon(p)} ${esc(p.product_name)}<div class="small muted">${esc(p.brand)}, barcode <span class="mono">${esc(p.barcode)}</span></div></td><td class="small">${esc(categoryPath(p.category_id))}</td>
      <td class="num">${fmt(p.base_price)}</td><td class="num">${totalStock(p.product_id)}</td><td>${p.is_active ? tag('Active', 'ok') : tag('Inactive', 'bad')}</td>
      <td class="nowrap">${ro ? `<a class="btn sm" href="#/p/${p.product_id}">Stock by store</a>` : `<button class="btn sm" data-act="editProduct" data-id="${p.product_id}">Edit</button> <button class="btn sm" data-act="toggleProduct" data-id="${p.product_id}">${p.is_active ? 'Deactivate' : 'Activate'}</button>`}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No product matches.</td></tr>'}
  </table></div></div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>Category tree</h2><p class="small muted">Self-referencing <span class="mono">parent_category_id</span> builds the hierarchy.</p>${tree(null, 0)}</div>
    ${ro ? '' : `<div class="card"><h2>Add category</h2>
      <form data-form="addCategory">
        <div class="field"><label>Name</label><input name="name" required maxlength="100"></div>
        <div class="field"><label>Description</label><input name="desc" maxlength="250"></div>
        <div class="field"><label>Parent category</label><select name="parent"><option value="">— none (root) —</option>${db.category.map(c => `<option value="${c.category_id}">${esc(categoryPath(c.category_id))}</option>`).join('')}</select></div>
        <button class="btn blue">Add category</button>
      </form>
    </div>`}
  </div>`;
}

function adminSuppliers() {
  return `
  <div class="row between"><h1>Suppliers</h1><button class="btn primary" data-act="addSupplier">+ New supplier</button></div>
  <div class="card"><div class="tbl-wrap"><table>
    <tr><th>#</th><th>Company</th><th>Contact</th><th>City</th><th class="num">POs</th><th>Status</th><th></th></tr>
    ${db.supplier.map(s => `<tr><td>${s.supplier_id}</td><td><b>${esc(s.company_name)}</b><div class="small muted">${esc(s.address)}</div></td><td>${esc(s.contact_person)}<div class="small muted">${esc(s.phone)}<br>${esc(s.email)}</div></td><td>${esc(s.city)}</td>
      <td class="num">${db.purchase_order.filter(p => p.supplier_id === s.supplier_id).length}</td><td>${s.is_active ? tag('Active', 'ok') : tag('Inactive', 'bad')}</td>
      <td><button class="btn sm" data-act="toggleSupplier" data-id="${s.supplier_id}">${s.is_active ? 'Deactivate' : 'Activate'}</button></td></tr>`).join('')}
  </table></div><p class="small muted">Inactive suppliers are skipped by the automatic replenishment algorithm.</p></div>`;
}

function adminCustomers() {
  return `
  <h1>Customers & Loyalty</h1>
  <div class="grid g4" style="margin-bottom:16px">${TIER_ORDER.map(t => `<div class="card kpi"><div class="l">${tierTag(t)} · ${Math.round(TIERS[t].rate * 100)}% discount · from ${fmt(TIERS[t].min)}</div><div class="v">${db.loyalty_account.filter(l => l.tier_level === t && l.is_active).length}</div></div>`).join('')}</div>
  <div class="card"><div class="tbl-wrap"><table>
    <tr><th>#</th><th>Customer</th><th>Loyalty</th><th class="num">Points</th><th class="num">Total spend</th><th>Status</th><th></th></tr>
    ${db.customer.map(c => { const la = getLoyalty(c.customer_id); return `<tr><td>${c.customer_id}</td><td>${esc(fullName(c))}<div class="small muted">${esc(c.email)}<br>${esc(c.phone)}, ${esc(c.city)}</div></td>
      <td>${la && la.is_active ? tierTag(la.tier_level) + `<div class="mono">${la.loyalty_card_no}</div>` : tag('—')}</td><td class="num">${la ? la.points_balance : '—'}</td><td class="num">${fmt(customerSpend(c.customer_id))}</td>
      <td>${c.is_active ? tag('Active', 'ok') : tag('Inactive', 'bad')}</td>
      <td class="nowrap"><button class="btn sm" data-act="custHistory" data-id="${c.customer_id}">History</button>${la && la.is_active ? ` <button class="btn sm" data-act="endLoyalty" data-id="${c.customer_id}">End membership</button>` : ''} <button class="btn sm" data-act="toggleCustomer" data-id="${c.customer_id}">${c.is_active ? 'Deactivate' : 'Activate'}</button></td></tr>`; }).join('')}
  </table></div></div>`;
}

function adminEmployees() {
  const isAdmin = me().job_title === 'Admin';
  const ids = scopeIds();
  return `
  <div class="row between"><h1>Employees</h1><button class="btn primary" data-act="hire">+ Hire employee</button></div>
  <div class="card"><div class="tbl-wrap"><table>
    <tr><th>#</th><th>Employee</th><th>Job title</th><th>Store</th><th class="num">Sales</th><th>Status</th><th></th></tr>
    ${db.employee.filter(e => ids.includes(e.store_id)).map(e => `<tr><td>${e.employee_id}</td><td>${esc(fullName(e))}<div class="small muted">${esc(e.email)}<br>Hired ${fdate(e.hire_date)}</div></td><td>${isAdmin && e.employee_id !== session.id ? `<select data-change="jobTitle" data-id="${e.employee_id}">${['Cashier', 'Store Manager', 'Admin'].map(t => `<option ${t === e.job_title ? 'selected' : ''}>${t}</option>`).join('')}</select>` : esc(e.job_title)}</td>
      <td>${isAdmin ? `<select data-change="transfer" data-id="${e.employee_id}">${storeOpts(db.store, e.store_id)}</select>` : esc(getStore(e.store_id).store_name)}</td>
      <td class="num">${db.sale.filter(s => s.employee_id === e.employee_id).length}</td>
      <td>${e.is_active ? tag('Active', 'ok') : tag('Inactive', 'bad')}</td>
      <td>${e.employee_id !== session.id ? `<button class="btn sm" data-act="toggleEmployee" data-id="${e.employee_id}">${e.is_active ? 'Deactivate' : 'Activate'}</button>` : ''}</td></tr>`).join('')}
  </table></div>${isAdmin ? '<p class="small muted">Admin can change job titles (Employee.changeJobTitle) and transfer employees between stores (Employee.transferTo).</p>' : ''}</div>`;
}

function adminReports(params) {
  const from = params.get('from') || daysAgoIso(29).slice(0, 10);
  const to = params.get('to') || todayIso();
  const toEnd = to + 'T23:59:59.999Z';
  const sales = inScopeSales().filter(s => s.sale_datetime >= from && s.sale_datetime <= toEnd);
  const ids = scopeIds();
  const rows = scopeStores().map(st => {
    const ss = sales.filter(s => s.store_id === st.store_id);
    const net = ss.reduce((t, s) => t + s.total_amount, 0), disc = ss.reduce((t, s) => t + s.discount_amount, 0);
    const refunds = db.return_transaction.filter(r => r.store_id === st.store_id && r.return_date >= from && r.return_date <= toEnd).reduce((t, r) => t + r.refund_amount, 0);
    return { st, n: ss.length, gross: net + disc, disc, net, refunds, anon: ss.filter(s => !s.customer_id).length };
  });
  const tot = k => rows.reduce((t, r) => t + r[k], 0);
  const prod = {};
  sales.forEach(s => saleItems(s.sale_id).forEach(i => { const x = prod[i.product_id] || (prod[i.product_id] = { q: 0, rev: 0 }); x.q += i.quantity; x.rev += i.unit_price * i.quantity - i.discount; }));
  const pairs = frequentlyBoughtTogether(8); // basket analysis over all channels
  const cid = params.get('customer') ? +params.get('customer') : null;
  const hist = cid ? db.sale.filter(s => s.customer_id === cid).sort((a, b) => b.sale_datetime.localeCompare(a.sale_datetime)) : [];
  const q = (k, v) => { const p = new URLSearchParams(params); p.set(k, v); return '#/admin/reports?' + p.toString(); };
  return `
  <h1>Sales Reports</h1>
  <form class="card row" data-form="reportRange" style="margin-bottom:16px">
    <div><label>From</label><input type="date" name="from" value="${from}"></div>
    <div><label>To</label><input type="date" name="to" value="${to}"></div>
    <button class="btn blue" style="align-self:flex-end">Apply</button>
  </form>
  <div class="card"><h2>Sales history by store</h2><div class="tbl-wrap"><table>
    <tr><th>Store</th><th class="num">Sales</th><th class="num">Anonymous</th><th class="num">Gross</th><th class="num">Discounts</th><th class="num">Net revenue</th><th class="num">Refunds</th><th class="num">Avg basket</th></tr>
    ${rows.map(r => `<tr><td>${esc(r.st.store_name)} ${r.st.web_store ? tag('online', 'blue') : ''}</td><td class="num">${r.n}</td><td class="num">${r.anon}</td><td class="num">${fmt(r.gross)}</td><td class="num">${fmt(r.disc)}</td><td class="num"><b>${fmt(r.net)}</b></td><td class="num">${fmt(r.refunds)}</td><td class="num">${fmt(r.n ? r.net / r.n : 0)}</td></tr>`).join('')}
    <tr><th>Total</th><th class="num">${tot('n')}</th><th class="num">${tot('anon')}</th><th class="num">${fmt(tot('gross'))}</th><th class="num">${fmt(tot('disc'))}</th><th class="num">${fmt(tot('net'))}</th><th class="num">${fmt(tot('refunds'))}</th><th></th></tr>
  </table></div></div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>Products by revenue</h2><div class="tbl-wrap"><table>
      <tr><th>Product</th><th class="num">Units</th><th class="num">Revenue</th></tr>
      ${Object.entries(prod).sort((a, b) => b[1].rev - a[1].rev).map(([pid, x]) => `<tr><td>${esc(getProduct(+pid).product_name)}</td><td class="num">${x.q}</td><td class="num">${fmt(x.rev)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No sales in range</td></tr>'}
    </table></div></div>
    <div class="card"><h2>Frequently bought together</h2><p class="small muted">Market basket analysis: pairs of products appearing in the same SALE.</p><div class="tbl-wrap"><table>
      <tr><th>Product A</th><th>Product B</th><th class="num">Baskets</th></tr>
      ${pairs.map(x => `<tr><td>${esc(getProduct(x.a).product_name)}</td><td>${esc(getProduct(x.b).product_name)}</td><td class="num">${x.n}</td></tr>`).join('')}
    </table></div></div>
  </div>
  <div class="card" style="margin-top:16px"><h2>Customer purchase history</h2>
    <div class="row" style="margin-bottom:12px">${db.customer.map(c => `<a class="btn sm ${c.customer_id === cid ? 'blue' : ''}" href="${q('customer', c.customer_id)}">${esc(fullName(c))}</a>`).join('')}</div>
    ${cid ? historyTable(hist) : '<p class="muted small">Select a registered customer.</p>'}
  </div>`;
}
function historyTable(hist) {
  return `<div class="tbl-wrap"><table><tr><th>#</th><th>Date</th><th>Store</th><th>Items</th><th class="num">Total</th><th>Status</th></tr>
    ${hist.map(s => { const o = getOnlineOrder(s.sale_id); return `<tr><td>${s.sale_id}</td><td class="nowrap">${fdt(s.sale_datetime)}</td><td>${esc(getStore(s.store_id).store_name)}</td><td class="small">${saleItems(s.sale_id).map(i => `${i.quantity}× ${esc(getProduct(i.product_id).product_name)}`).join('<br>')}</td><td class="num">${fmt(s.total_amount)}</td><td>${o ? statusTag(o.order_status) : tag('In store')}</td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">No purchases</td></tr>'}
  </table></div>`;
}

function adminDb(params) {
  const t = params.get('t') || 'store';
  const cols = TABLES[t];
  const rows = db[t];
  const show = (c, v) => {
    if (v === null || v === undefined) return '<span class="muted">NULL</span>';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return esc(v);
  };
  return `
  <h1>Database Tables</h1>
  <p class="muted">Live view of the 14 tables from the ER diagram. Every action in the demo (sales, returns, purchase orders, registrations…) changes these rows.</p>
  <div class="row" style="margin-bottom:12px">${Object.keys(TABLES).map(k => `<a class="btn sm ${k === t ? 'blue' : ''}" href="#/admin/db?t=${k}">${k.toUpperCase()} <span class="muted">(${db[k].length})</span></a>`).join('')}</div>
  <div class="card">
    <h2 class="mono" style="font-size:15px">${t.toUpperCase()}</h2>
    <div class="row small" style="margin-bottom:10px">${cols.map(c => `<span class="tag ${PK[t].includes(c) ? 'red' : FK[t + '.' + c] ? 'blue' : ''}">${c}${PK[t].includes(c) ? ' PK' : ''}${FK[t + '.' + c] ? ' → ' + FK[t + '.' + c] : ''}</span>`).join('')}</div>
    <div class="tbl-wrap"><table class="dbt">
      <tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr>
      ${rows.slice(-300).reverse().map(r => `<tr>${cols.map(c => `<td class="mono">${show(c, r[c])}</td>`).join('')}</tr>`).join('')}
    </table></div>
    ${rows.length > 300 ? '<p class="small muted">Showing the latest 300 rows.</p>' : ''}
  </div>`;
}

/* ================= ACTIONS ================= */
// One login form for everyone: the email decides whether it is a staff (EMPLOYEE) or customer (CUSTOMER) account.
async function login(email, password) {
  await authLogin(email, password);
  toast(`Welcome, ${me().first_name}!`);
  go(session.kind === 'staff' ? '#/admin' : '#/');
}

// Runs an action; database errors (constraint and rule violations) show up as a toast.
let busy = false;
async function withErr(fn) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  try { await fn(); } catch (err) { toast(err.message, 'bad'); render(); }
  finally { busy = false; document.body.classList.remove('busy'); }
}

const ACT = {
  bgClose(el, e) { if (e.target === el) closeModal(); },
  closeModal,
  scrollProducts() { document.getElementById('productsTop').scrollIntoView({ behavior: 'smooth' }); },
  setLang(el) { setLang(el.dataset.l); render(); },
  goPo() { closeModal(); go("#/admin/po"); },
  reloadData() { withErr(async () => { await loadDb(); toast('Data reloaded from the database.', 'info'); render(); }); },
  logout() { withErr(async () => { await authLogout(); pos.lines = []; pos.last = null; toast('Logged out.', 'info'); go('#/'); }); },
  demoLogin(el) { withErr(() => login(el.dataset.e, el.dataset.p)); },
  addCart(el) { addToCart(+el.dataset.id, 1); },
  cartQty(el) {
    const l = cart.find(x => x.product_id === +el.dataset.id); l.quantity += +el.dataset.d;
    if (l.quantity <= 0) cart = cart.filter(x => x !== l);
    saveCart(); render();
  },
  cartRemove(el) { cart = cart.filter(x => x.product_id !== +el.dataset.id); saveCart(); render(); },
  joinLoyalty() { withErr(async () => { const la = await enrollInLoyalty(); toast(`Welcome to the loyalty program! Card ${la.loyalty_card_no}`); render(); }); },
  custCancel(el) { if (confirm('Cancel this order?')) withErr(async () => { await cancelOrder(+el.dataset.id); toast('Order cancelled, stock restored.'); render(); }); },

  posRemove(el) { pos.lines.splice(+el.dataset.i, 1); render(); },
  posAnon() { pos.customer_id = null; pos.redeem = false; render(); },
  posComplete() {
    withErr(async () => {
      const res = await createSale({ store_id: pos.store_id, customer_id: pos.customer_id, items: pos.lines, redeemPoints: pos.redeem });
      pos.last = res; pos.lines = []; pos.customer_id = null; pos.redeem = false;
      toast(`Sale #${res.sale.sale_id} completed.`);
      if (res.replenishment.length) toast(`${res.replenishment.length} purchase order(s) created automatically.`, 'info');
      render();
    });
  },
  ship(el) {
    openModal(`<h2>Ship order #${el.dataset.id}</h2><form data-form="ship"><input type="hidden" name="id" value="${el.dataset.id}">
      <div class="field"><label>Tracking number</label><input name="trk" required maxlength="50" value="TRK${Math.floor(100000 + Math.random() * 900000)}"></div>
      <div class="row"><button class="btn blue">Ship</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  deliver(el) { withErr(async () => { await markDelivered(+el.dataset.id); toast('Marked as delivered.'); render(); }); },
  cancelOrder(el) { if (confirm('Cancel this order and restock items?')) withErr(async () => { await cancelOrder(+el.dataset.id); toast('Order cancelled.'); render(); }); },

  replenishOne(el) {
    withErr(async () => {
      const r = await automatedStockReplenishment(+el.dataset.s, +el.dataset.p);
      render();
      openModal(`<h2>automated_stock_replenishment</h2>${logHtml(r.log)}<div class="row" style="margin-top:12px"><button class="btn" data-act="closeModal">Close</button>${r.order_created ? '<button class="btn blue" data-act="goPo">View purchase orders</button>' : ''}</div>`);
    });
  },
  replenishAll(el) {
    const sid = +el.dataset.store;
    const low = db.store_inventory.filter(i => i.store_id === sid && i.quantity_on_hand < i.reorder_level);
    if (!low.length) { toast('No products below reorder level.', 'info'); return; }
    withErr(async () => {
      const results = [];
      for (const i of low) results.push(await automatedStockReplenishment(sid, i.product_id));
      const created = results.filter(r => r.order_created).length;
      render();
      openModal(`<h2>Auto-replenishment · ${esc(getStore(sid).store_name)}</h2><p>${low.length} product(s) checked, <b>${created}</b> purchase order(s) created.</p>
        ${results.map(r => logHtml(r.log)).join('<br>')}<div class="row" style="margin-top:12px"><button class="btn" data-act="closeModal">Close</button></div>`);
    });
  },
  invEdit(el) {
    const i = getInv(+el.dataset.s, +el.dataset.p), p = getProduct(i.product_id);
    openModal(`<h2>${esc(p.product_name)} @ ${esc(getStore(i.store_id).store_name)}</h2>
      <form data-form="invEdit"><input type="hidden" name="s" value="${i.store_id}"><input type="hidden" name="p" value="${i.product_id}">
      <div class="grid g2">
        <div class="field"><label>Quantity on hand</label><input type="number" name="q" min="0" value="${i.quantity_on_hand}" required></div>
        <div class="field"><label>Unit price (store specific)</label><input type="number" step="0.01" min="0" name="price" value="${i.unit_price}" required></div>
        <div class="field"><label>Reorder level</label><input type="number" name="lvl" min="0" value="${i.reorder_level}" required></div>
        <div class="field"><label>Reorder quantity</label><input type="number" name="rq" min="1" value="${i.reorder_quantity}" required></div>
      </div>
      <label class="inline-check field"><input type="checkbox" name="avail" ${i.is_available ? 'checked' : ''}> Available for sale</label>
      <p class="small muted">CHECK (quantity_on_hand >= 0) — stock can never be negative.</p>
      <div class="row"><button class="btn blue">Save</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  invAdd(el) {
    const sid = +el.dataset.store;
    const missing = db.product.filter(p => !getInv(sid, p.product_id));
    if (!missing.length) { toast('All products are already listed in this store.', 'info'); return; }
    openModal(`<h2>Add product to ${esc(getStore(sid).store_name)}</h2>
      <form data-form="invAdd"><input type="hidden" name="s" value="${sid}">
      <div class="field"><label>Product</label><select name="p">${missing.map(p => `<option value="${p.product_id}">${esc(p.product_name)} (base ${fmt(p.base_price)})</option>`).join('')}</select></div>
      <div class="grid g2">
        <div class="field"><label>Initial quantity</label><input type="number" name="q" min="0" value="0" required></div>
        <div class="field"><label>Unit price (blank = base price)</label><input type="number" step="0.01" min="0" name="price"></div>
        <div class="field"><label>Reorder level</label><input type="number" name="lvl" min="0" value="3" required></div>
        <div class="field"><label>Reorder quantity</label><input type="number" name="rq" min="1" value="10" required></div>
      </div>
      <div class="row"><button class="btn blue">Add</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  receivePo(el) {
    const id = +el.dataset.id, po = find('purchase_order', p => p.po_id === id);
    openModal(`<h2>Receive PO #${id}</h2><p class="muted small">${esc(getSupplier(po.supplier_id).company_name)} → ${esc(getStore(po.store_id).store_name)}. Received items are added to store inventory.</p>
      <form data-form="receivePo"><input type="hidden" name="id" value="${id}">
      <div class="tbl-wrap"><table><tr><th>Product</th><th class="num">Ordered</th><th class="num">Received</th><th>Receive now</th></tr>
      ${poItems(id).map(i => { const rem = i.quantity_ordered - i.quantity_received; return `<tr><td>${esc(getProduct(i.product_id).product_name)}</td><td class="num">${i.quantity_ordered}</td><td class="num">${i.quantity_received}</td>
        <td>${rem ? `<input type="number" name="r_${i.product_id}" min="0" max="${rem}" value="${rem}" style="width:80px">` : tag('Done', 'ok')}</td></tr>`; }).join('')}
      </table></div>
      <div class="row" style="margin-top:12px"><button class="btn blue">Receive</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  newPo() {
    const prodOpts = '<option value="">—</option>' + db.product.filter(p => p.is_active).map(p => `<option value="${p.product_id}">${esc(p.product_name)}</option>`).join('');
    openModal(`<h2>New purchase order</h2><form data-form="newPo">
      <div class="grid g2">
        <div class="field"><label>Store</label><select name="store">${storeOpts(scopeStores(), me().store_id)}</select></div>
        <div class="field"><label>Supplier</label><select name="sup">${db.supplier.filter(s => s.is_active).map(s => `<option value="${s.supplier_id}">${esc(s.company_name)}</option>`).join('')}</select></div>
      </div>
      ${[0, 1, 2].map(n => `<div class="row field"><select name="p${n}" style="flex:3">${prodOpts}</select><input type="number" name="q${n}" min="1" placeholder="Qty" style="flex:1"><input type="number" name="c${n}" min="0" step="0.01" placeholder="Unit cost" style="flex:1.4"></div>`).join('')}
      <div class="row"><button class="btn blue">Create PO</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  editProduct(el) {
    const id = +el.dataset.id, p = id ? getProduct(id) : { product_name: '', brand: '', barcode: '', description: '', category_id: 2, base_price: '' };
    openModal(`<h2>${id ? 'Edit product' : 'New product'}</h2><form data-form="saveProduct"><input type="hidden" name="id" value="${id}">
      <div class="field"><label>Product name</label><input name="name" required maxlength="150" value="${esc(p.product_name)}"></div>
      <div class="grid g2">
        <div class="field"><label>Brand</label><input name="brand" required maxlength="50" value="${esc(p.brand)}"></div>
        <div class="field"><label>Barcode (unique)</label><input name="barcode" required maxlength="20" value="${esc(p.barcode)}"></div>
        <div class="field"><label>Category</label><select name="cat">${db.category.map(c => `<option value="${c.category_id}" ${c.category_id === p.category_id ? 'selected' : ''}>${esc(categoryPath(c.category_id))}</option>`).join('')}</select></div>
        <div class="field"><label>Base price</label><input type="number" step="0.01" min="0" name="price" required value="${p.base_price}"></div>
      </div>
      <div class="field"><label>Description</label><textarea name="desc" rows="2" maxlength="500">${esc(p.description)}</textarea></div>
      <div class="row"><button class="btn blue">Save</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  toggleProduct(el) { withErr(async () => { const p = getProduct(+el.dataset.id); await dbUpdate('product', { product_id: p.product_id }, { is_active: !p.is_active }); render(); }); },
  addSupplier() {
    openModal(`<h2>New supplier</h2><form data-form="addSupplier">
      <div class="field"><label>Company name</label><input name="company_name" required maxlength="100"></div>
      <div class="grid g2">
        <div class="field"><label>Contact person</label><input name="contact_person" maxlength="100"></div>
        <div class="field"><label>Phone</label><input name="phone" maxlength="20"></div>
        <div class="field"><label>Email</label><input name="email" type="email" maxlength="100"></div>
        <div class="field"><label>City</label><input name="city" maxlength="50"></div>
      </div>
      <div class="field"><label>Address</label><input name="address" maxlength="250"></div>
      <div class="row"><button class="btn blue">Save</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  toggleSupplier(el) { withErr(async () => { const s = getSupplier(+el.dataset.id); await dbUpdate('supplier', { supplier_id: s.supplier_id }, { is_active: !s.is_active }); render(); }); },
  endLoyalty(el) { if (confirm('End this loyalty membership? Points stay on the record but can no longer be used.')) withErr(async () => { await dbUpdate('loyalty_account', { customer_id: +el.dataset.id }, { is_active: false }); toast('Loyalty membership ended.', 'info'); render(); }); },
  toggleCustomer(el) { withErr(async () => { const c = getCustomer(+el.dataset.id); await dbUpdate('customer', { customer_id: c.customer_id }, { is_active: !c.is_active }); render(); }); },
  custHistory(el) {
    const c = getCustomer(+el.dataset.id);
    openModal(`<h2>${esc(fullName(c))}</h2>${historyTable(db.sale.filter(s => s.customer_id === c.customer_id).sort((a, b) => b.sale_datetime.localeCompare(a.sale_datetime)))}<div class="row" style="margin-top:12px"><button class="btn" data-act="closeModal">Close</button></div>`);
  },
  hire() {
    const isAdmin = me().job_title === 'Admin';
    const titles = isAdmin ? ['Cashier', 'Store Manager', 'Admin'] : ['Cashier'];
    openModal(`<h2>Hire employee</h2><form data-form="hire">
      <div class="grid g2">
        <div class="field"><label>First name</label><input name="first_name" required maxlength="50"></div>
        <div class="field"><label>Last name</label><input name="last_name" required maxlength="50"></div>
        <div class="field"><label>Job title</label><select name="job_title">${titles.map(t => `<option>${t}</option>`).join('')}</select></div>
        <div class="field"><label>Store</label><select name="store">${storeOpts(scopeStores(), me().store_id)}</select></div>
        <div class="field"><label>Email</label><input name="email" type="email" required maxlength="100"></div>
        <div class="field"><label>Phone</label><input name="phone" maxlength="20"></div>
      </div>
      <p class="small muted">The new employee then creates a password on the Register page with this e-mail.</p>
      <div class="row"><button class="btn blue">Hire</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div></form>`);
  },
  toggleEmployee(el) { withErr(async () => { const e = getEmployee(+el.dataset.id); await dbUpdate('employee', { employee_id: e.employee_id }, { is_active: !e.is_active }); render(); }); },
  async ccRun(el) {
    const withLock = el.dataset.lock === '1';
    const box = $('#ccLog');
    box.innerHTML = '<div class="log"></div>';
    const out = box.firstChild;
    const L = (cls, msg) => { const d = document.createElement('div'); d.className = cls; d.textContent = msg; out.appendChild(d); out.scrollTop = out.scrollHeight; };
    const p = getProduct(5);
    let stock = 1, sold = 0;
    L('info', `Product: ${p.product_name} @ Web Store — quantity_on_hand = 1 (simulated)`);
    let chain = Promise.resolve();
    const lock = () => { let release; const next = new Promise(r => { release = r; }); const prev = chain; chain = prev.then(() => next); return prev.then(() => release); };
    const buyer = async (name, startDelay) => {
      await sleep(startDelay);
      L('dim', `${name}: BEGIN TRANSACTION`);
      let release = () => {};
      if (withLock) { L('dim', `${name}: SELECT quantity_on_hand … FOR UPDATE (waiting for row lock)`); release = await lock(); L('', `${name}: lock acquired`); }
      const read = stock;
      L('', `${name}: reads quantity_on_hand = ${read}`);
      await sleep(700);
      if (read >= 1) {
        stock = read - 1; sold++;
        L(sold > 1 ? 'bad' : 'ok', `${name}: UPDATE quantity_on_hand = ${stock}; INSERT SALE …; COMMIT`);
      } else {
        L('bad', `${name}: insufficient stock → ROLLBACK ("Sorry, this product just sold out")`);
      }
      release();
    };
    el.disabled = true;
    await Promise.all([buyer('Customer A', 0), buyer('Customer B', 120)]);
    L(sold > 1 ? 'bad' : 'info', `Final quantity_on_hand = ${stock}, units sold = ${sold} ${sold > 1 ? '→ OVERSOLD! 1 unit was sold twice (lost update without locking).' : '→ consistent, only one customer got the product.'}`);
    if (!withLock) L('dim', 'Fix: lock the row (SELECT … FOR UPDATE) or use an atomic UPDATE … SET quantity_on_hand = quantity_on_hand - 1 WHERE quantity_on_hand >= 1.');
    el.disabled = false;
  },
};

function addToCart(pid, qty) {
  const inv = getInv(webStore().store_id, pid);
  const l = cart.find(x => x.product_id === pid);
  const already = l ? l.quantity : 0;
  if (!inv || inv.quantity_on_hand < already + qty) { toast('Not enough stock in the web store.', 'bad'); return; }
  if (l) l.quantity += qty; else cart.push({ product_id: pid, quantity: qty });
  saveCart(); toast(`${getProduct(pid).product_name} added to cart.`); renderNav();
}

const FORM = {
  search(f, d) { const q = d.get('q').trim(); go(q ? '#/?q=' + encodeURIComponent(q) : '#/'); },
  addCartQty(f, d) { addToCart(+d.get('id'), Math.max(1, +d.get('qty'))); },
  login(f, d) { withErr(() => login(d.get('email'), d.get('password'))); },
  register(f, d) {
    withErr(async () => {
      await authRegister(d.get('email'), d.get('password'), {
        p_first_name: d.get('first_name').trim(), p_last_name: d.get('last_name').trim(),
        p_phone: d.get('phone') || null, p_city: d.get('city') || null, p_district: d.get('district') || null,
        p_street: d.get('street') || null, p_birth_date: d.get('birth_date') || null, p_join_loyalty: !!d.get('loyalty'),
      });
      if (!session) throw new Error('Account created but not linked; log in again.');
      toast(`Account created. Welcome, ${me().first_name}!`);
      go(session.kind === 'staff' ? '#/admin' : cart.length ? '#/cart' : '#/account');
    });
  },
  checkout(f, d) {
    withErr(async () => {
      const res = await createSale({ store_id: webStore().store_id, customer_id: session.id, items: cart.map(l => ({ ...l })), redeemPoints: !!d.get('redeem'), shipping_address: d.get('addr').trim() });
      cart = []; saveCart();
      toast(`Order #${res.sale.sale_id} placed! ${res.earned ? `+${res.earned} points.` : ''}`);
      if (res.upgraded) toast(`🎉 Your tier was upgraded to ${res.upgraded}!`, 'info');
      go('#/account');
    });
  },
  profile(f, d) {
    withErr(async () => {
      const vals = {};
      ['phone', 'city', 'district', 'street'].forEach(k => { vals[k] = d.get(k) || null; });
      await dbUpdate('customer', { customer_id: session.id }, vals);
      toast('Contact info updated.');
    });
  },
  password(f, d) {
    withErr(async () => { await authChangePassword(d.get('old'), d.get('new')); f.reset(); toast('Password changed.'); });
  },
  posAdd(f, d) {
    const pid = +d.get('pid'), qty = Math.max(1, +d.get('qty'));
    if (!pid) return;
    const inv = getInv(pos.store_id, pid);
    const l = pos.lines.find(x => x.product_id === pid);
    if (inv.quantity_on_hand < (l ? l.quantity : 0) + qty) { toast(`Only ${inv.quantity_on_hand} in stock.`, 'bad'); return; }
    if (l) l.quantity += qty; else pos.lines.push({ product_id: pid, quantity: qty });
    render();
  },
  posBarcode(f, d) {
    const code = d.get('barcode').trim();
    const p = find('product', x => x.barcode === code);
    if (!p) { toast('No product with this barcode.', 'bad'); return; }
    const inv = getInv(pos.store_id, p.product_id);
    if (!inv || !inv.is_available) { toast(`${p.product_name} is not sold at ${getStore(pos.store_id).store_name}.`, 'bad'); return; }
    const fd = new FormData(); fd.set('pid', p.product_id); fd.set('qty', 1);
    FORM.posAdd(f, fd);
  },
  posCust(f, d) {
    const key = d.get('key').trim().toLowerCase();
    const la = find('loyalty_account', l => l.loyalty_card_no.toLowerCase() === key);
    const c = la ? getCustomer(la.customer_id) : find('customer', x => x.email.toLowerCase() === key);
    if (!c || !c.is_active) { toast('Customer not found.', 'bad'); return; }
    pos.customer_id = c.customer_id; render();
  },
  findSale(f, d) { go('#/admin/returns?sale=' + d.get('sid')); },
  doReturn(f, d) {
    withErr(async () => {
      const r = await processReturn({ sale_item_id: +d.get('si'), quantity: +d.get('qty'), reason: d.get('reason'), restock: !!d.get('restock'), store_id: +d.get('store') });
      toast(`Return #${r.return_id} processed. Refund ${fmt(r.refund_amount)}.`); render();
    });
  },
  ship(f, d) { withErr(async () => { await shipOrder(+d.get('id'), d.get('trk').trim()); closeModal(); toast('Order shipped.'); render(); }); },
  invEdit(f, d) {
    withErr(async () => {
      await dbUpdate('store_inventory', { store_id: +d.get('s'), product_id: +d.get('p') },
        { quantity_on_hand: +d.get('q'), unit_price: r2(+d.get('price')), reorder_level: +d.get('lvl'), reorder_quantity: +d.get('rq'), is_available: !!d.get('avail') });
      closeModal(); toast('Inventory updated.'); render();
    });
  },
  invAdd(f, d) {
    withErr(async () => {
      const p = getProduct(+d.get('p'));
      await dbInsert('store_inventory', { store_id: +d.get('s'), product_id: p.product_id, quantity_on_hand: +d.get('q'), unit_price: d.get('price') ? r2(+d.get('price')) : p.base_price, reorder_level: +d.get('lvl'), reorder_quantity: +d.get('rq'), is_available: true });
      closeModal(); toast('Product added to store.'); render();
    });
  },
  receivePo(f, d) {
    withErr(async () => {
      const id = +d.get('id');
      let n = 0;
      try {
        for (const i of poItems(id)) { const v = +(d.get('r_' + i.product_id) || 0); if (v > 0) { await receiveItem(id, i.product_id, v); n += v; } }
      } finally { await loadDb(); }
      closeModal(); toast(n ? `${n} unit(s) received into inventory.` : 'Nothing received.', n ? 'ok' : 'info'); render();
    });
  },
  newPo(f, d) {
    withErr(async () => {
      const lines = [0, 1, 2].filter(n => d.get('p' + n)).map(n => {
        const q = +d.get('q' + n), c = +d.get('c' + n);
        if (!q || q < 1) throw new Error('Every line needs a quantity.');
        return { product_id: +d.get('p' + n), quantity: q, unit_cost: c || Math.round(getProduct(+d.get('p' + n)).base_price * 0.72) };
      });
      const id = await createPurchaseOrder(+d.get('store'), +d.get('sup'), lines);
      closeModal(); toast(`Purchase order #${id} created.`); render();
    });
  },
  saveProduct(f, d) {
    withErr(async () => {
      const id = +d.get('id'), barcode = d.get('barcode').trim();
      if (find('product', p => p.barcode === barcode && p.product_id !== id)) throw new Error('Barcode must be unique.');
      const vals = { product_name: d.get('name').trim(), brand: d.get('brand').trim(), barcode, category_id: +d.get('cat'), base_price: r2(+d.get('price')), description: d.get('desc') || null };
      if (id) await dbUpdate('product', { product_id: id }, vals);
      else await dbInsert('product', { ...vals, is_active: true });
      closeModal(); toast('Product saved.'); render();
    });
  },
  addCategory(f, d) {
    withErr(async () => {
      await dbInsert('category', { category_name: d.get('name').trim(), description: d.get('desc') || null, parent_category_id: d.get('parent') ? +d.get('parent') : null });
      toast('Category added.'); render();
    });
  },
  addSupplier(f, d) {
    withErr(async () => {
      const s = { is_active: true };
      ['company_name', 'contact_person', 'phone', 'email', 'city', 'address'].forEach(k => { s[k] = d.get(k) || null; });
      await dbInsert('supplier', s); closeModal(); toast('Supplier added.'); render();
    });
  },
  hire(f, d) {
    withErr(async () => {
      const email = d.get('email').trim().toLowerCase();
      if (find('employee', e => e.email.toLowerCase() === email)) throw new Error('Email already in use (UNIQUE).');
      await dbInsert('employee', { first_name: d.get('first_name').trim(), last_name: d.get('last_name').trim(), job_title: d.get('job_title'), email, phone: d.get('phone') || null, hire_date: todayIso(), store_id: +d.get('store'), is_active: true });
      closeModal(); toast('Employee hired.'); render();
    });
  },
  productSearch(f, d) { go('#/admin/products?q=' + encodeURIComponent(d.get('q').trim())); },
  reportRange(f, d) { go(`#/admin/reports?from=${d.get('from')}&to=${d.get('to')}`); },
};

const CHANGE = {
  jobTitle(el) { withErr(async () => { const e = getEmployee(+el.dataset.id); await dbUpdate('employee', { employee_id: e.employee_id }, { job_title: el.value }); toast(`${fullName(e)} is now ${el.value}.`); render(); }); },
  shopStore(el) { const p = new URLSearchParams(location.hash.split('?')[1] || ''); go(shopLink(p, { store: el.value === String(webStore().store_id) ? null : el.value })); },
  posStore(el) { pos.store_id = +el.value; pos.lines = []; render(); },
  posRedeem(el) { pos.redeem = el.checked; render(); },
  invStore(el) { go(`#/admin/inventory?store=${el.value}`); },
  invLow(el) { const p = new URLSearchParams(location.hash.split('?')[1] || ''); if (el.checked) p.set('low', '1'); else p.delete('low'); go('#/admin/inventory?' + p.toString()); },
  transfer(el) { withErr(async () => { const e = getEmployee(+el.dataset.id); await dbUpdate('employee', { employee_id: e.employee_id }, { store_id: +el.value }); toast(`${fullName(e)} transferred to ${getStore(+el.value).store_name}.`); render(); }); },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.dataset.act !== 'bgClose') e.preventDefault();
  ACT[el.dataset.act](el, e);
});
document.addEventListener('submit', e => {
  const f = e.target;
  if (!f.dataset.form) return;
  e.preventDefault();
  FORM[f.dataset.form](f, new FormData(f));
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el) CHANGE[el.dataset.change](el);
});
document.addEventListener('input', e => { if (e.target.dataset.input === 'calc') updateCalc(); });
window.addEventListener('hashchange', render);

$('#app').innerHTML = '<div class="card empty"><h2>Loading…</h2><p>Connecting to the database.</p></div>';
initData().then(render).catch(err => {
  $('#app').innerHTML = `<div class="card empty"><h2>The database is not reachable</h2><p>${esc(err.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
});
