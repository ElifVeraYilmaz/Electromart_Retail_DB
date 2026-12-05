'use strict';
/*
 * Data layer of the demo.
 * The in-browser "database" mirrors the ER diagram exactly: 14 tables with the same
 * column names. Business methods follow the UML class diagram (createSale, earnPoints,
 * upgradeTierIfEligible, receiveItem, process, ship, markDelivered, cancel ...).
 */

const DB_KEY = 'techretail_db_v1';

const TABLES = {
  category: ['category_id', 'category_name', 'description', 'parent_category_id'],
  product: ['product_id', 'product_name', 'brand', 'barcode', 'description', 'category_id', 'is_active', 'base_price'],
  store: ['store_id', 'store_name', 'web_store', 'city', 'district', 'street', 'phone', 'is_active'],
  store_inventory: ['store_id', 'product_id', 'quantity_on_hand', 'unit_price', 'reorder_level', 'reorder_quantity', 'is_available'],
  supplier: ['supplier_id', 'company_name', 'contact_person', 'phone', 'email', 'city', 'address', 'is_active'],
  purchase_order: ['po_id', 'order_date', 'store_id', 'supplier_id'],
  purchase_order_item: ['po_id', 'product_id', 'quantity_ordered', 'unit_cost', 'quantity_received'],
  customer: ['customer_id', 'first_name', 'last_name', 'email', 'password_hash', 'phone', 'city', 'district', 'street', 'birth_date', 'is_active'],
  loyalty_account: ['customer_id', 'loyalty_card_no', 'tier_level', 'points_balance', 'tier_joined_date', 'is_active'],
  employee: ['employee_id', 'first_name', 'last_name', 'job_title', 'email', 'phone', 'hire_date', 'store_id', 'is_active'],
  sale: ['sale_id', 'store_id', 'employee_id', 'customer_id', 'sale_datetime', 'total_amount', 'discount_amount'],
  sale_item: ['sale_item_id', 'sale_id', 'product_id', 'quantity', 'unit_price', 'discount'],
  online_order: ['sale_id', 'shipping_address', 'order_status', 'shipped_date', 'delivered_date', 'tracking_number'],
  return_transaction: ['return_id', 'sale_item_id', 'return_date', 'quantity', 'refund_amount', 'reason', 'store_id', 'employee_id'],
};
const PK = {
  category: ['category_id'], product: ['product_id'], store: ['store_id'],
  store_inventory: ['store_id', 'product_id'], supplier: ['supplier_id'], purchase_order: ['po_id'],
  purchase_order_item: ['po_id', 'product_id'], customer: ['customer_id'], loyalty_account: ['customer_id'],
  employee: ['employee_id'], sale: ['sale_id'], sale_item: ['sale_item_id'], online_order: ['sale_id'],
  return_transaction: ['return_id'],
};
const FK = {
  'category.parent_category_id': 'category', 'product.category_id': 'category',
  'store_inventory.store_id': 'store', 'store_inventory.product_id': 'product',
  'purchase_order.store_id': 'store', 'purchase_order.supplier_id': 'supplier',
  'purchase_order_item.po_id': 'purchase_order', 'purchase_order_item.product_id': 'product',
  'loyalty_account.customer_id': 'customer', 'employee.store_id': 'store',
  'sale.store_id': 'store', 'sale.employee_id': 'employee', 'sale.customer_id': 'customer',
  'sale_item.sale_id': 'sale', 'sale_item.product_id': 'product', 'online_order.sale_id': 'sale',
  'return_transaction.sale_item_id': 'sale_item', 'return_transaction.store_id': 'store',
  'return_transaction.employee_id': 'employee',
};

// enum TierLevel + business rules from the notes ("Gold / Silver üyelere x% indirim")
const TIERS = {
  BRONZE: { rate: 0, min: 0 },
  SILVER: { rate: 0.03, min: 25000 },
  GOLD: { rate: 0.05, min: 75000 },
  PLATINUM: { rate: 0.08, min: 150000 },
};
const TIER_ORDER = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'];
const POINT_PER_TL = 1 / 100; // 1 point per 100 TL spent, 1 point = 1 TL when redeemed
const ORDER_STATUS = ['PENDING', 'SHIPPED', 'DELIVERED', 'CANCELLED']; // enum OrderStatus

// Employees are not in the ER with a password column; for the demo every staff account uses this password.
const STAFF_DEMO_PASSWORD = 'staff123';

let db = null;

const r2 = n => Math.round(n * 100) / 100;
const nowIso = () => new Date().toISOString();
const todayIso = () => new Date().toISOString().slice(0, 10);

// Demo-only hash (FNV-1a). A real system would use bcrypt/argon2 on the server.
function hashPassword(s) {
  let h = 0x811c9dc5;
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return 'fnv1a$' + h.toString(16).padStart(8, '0');
}

function saveDb() {
  try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) { /* storage unavailable: keep in memory */ }
}
function loadDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) { db = JSON.parse(raw); return; }
  } catch (e) { /* fall through to seed */ }
  db = seedDb();
  saveDb();
}
function resetDb() { db = seedDb(); saveDb(); }

const find = (t, pred) => db[t].find(pred);
const nextId = (t, k) => db[t].reduce((m, r) => Math.max(m, r[k]), 0) + 1;
const getStore = id => find('store', s => s.store_id === id);
const getProduct = id => find('product', p => p.product_id === id);
const getCustomer = id => find('customer', c => c.customer_id === id);
const getEmployee = id => find('employee', e => e.employee_id === id);
const getSupplier = id => find('supplier', s => s.supplier_id === id);
const getCategory = id => find('category', c => c.category_id === id);
const getInv = (sid, pid) => find('store_inventory', i => i.store_id === sid && i.product_id === pid);
const getLoyalty = cid => find('loyalty_account', l => l.customer_id === cid);
const getOnlineOrder = sid => find('online_order', o => o.sale_id === sid);
const webStore = () => find('store', s => s.web_store);
const saleItems = sid => db.sale_item.filter(i => i.sale_id === sid);
const fullName = p => p ? `${p.first_name} ${p.last_name}` : '';

function isCancelled(sale) {
  const o = getOnlineOrder(sale.sale_id);
  return !!o && o.order_status === 'CANCELLED';
}
function returnedQty(saleItemId) {
  return db.return_transaction.filter(r => r.sale_item_id === saleItemId).reduce((s, r) => s + r.quantity, 0);
}
function returnableQty(si) { return si.quantity - returnedQty(si.sale_item_id); }

function categoryPath(id) {
  const out = [];
  let c = getCategory(id);
  while (c) { out.unshift(c.category_name); c = c.parent_category_id ? getCategory(c.parent_category_id) : null; }
  return out.join(' › ');
}
function categoryAndChildren(id) {
  const ids = [id];
  db.category.filter(c => c.parent_category_id === id).forEach(c => ids.push(...categoryAndChildren(c.category_id)));
  return ids;
}

/* ---------------- Loyalty (LoyaltyAccount class) ---------------- */
function customerSpend(cid) {
  return db.sale.filter(s => s.customer_id === cid && !isCancelled(s)).reduce((t, s) => t + s.total_amount, 0);
}
function getDiscountRate(cid) {
  const la = cid ? getLoyalty(cid) : null;
  return la && la.is_active ? TIERS[la.tier_level].rate : 0;
}
function upgradeTierIfEligible(cid) {
  const la = getLoyalty(cid);
  if (!la || !la.is_active) return null;
  const spend = customerSpend(cid);
  let target = la.tier_level;
  for (const t of TIER_ORDER) if (spend >= TIERS[t].min && TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(target)) target = t;
  if (target !== la.tier_level) { la.tier_level = target; la.tier_joined_date = todayIso(); return target; }
  return null;
}
function enrollInLoyalty(cid) {
  if (getLoyalty(cid)) { const la = getLoyalty(cid); la.is_active = true; return la; }
  let no;
  do { no = 'LC' + String(Math.floor(1e9 + Math.random() * 9e9)); } while (find('loyalty_account', l => l.loyalty_card_no === no));
  const la = { customer_id: cid, loyalty_card_no: no, tier_level: 'BRONZE', points_balance: 0, tier_joined_date: todayIso(), is_active: true };
  db.loyalty_account.push(la);
  upgradeTierIfEligible(cid);
  return la;
}

/* ---------------- Sale (Store.createSale / Sale.addItem / complete) ---------------- */
function createSale({ store_id, employee_id = null, customer_id = null, items, redeemPoints = false, shipping_address = null }) {
  const store = getStore(store_id);
  if (!store || !store.is_active) throw new Error('Store is not active.');
  if (store.web_store && !customer_id) throw new Error('Web store has no anonymous customers: customer must be registered.');
  if (store.web_store && !shipping_address) throw new Error('Shipping address is required for online orders.');
  if (!items.length) throw new Error('Sale has no items.');

  // "BEGIN TRANSACTION ... SELECT ... FOR UPDATE": validate every line before writing anything.
  const merged = {};
  items.forEach(i => { merged[i.product_id] = (merged[i.product_id] || 0) + i.quantity; });
  const rate = getDiscountRate(customer_id);
  const lines = Object.entries(merged).map(([pid, qty]) => {
    pid = +pid;
    const p = getProduct(pid), inv = getInv(store_id, pid);
    if (!p || !p.is_active) throw new Error(`Product #${pid} is not active.`);
    if (!inv || !inv.is_available) throw new Error(`${p.product_name} is not sold at ${store.store_name}.`);
    if (qty <= 0) throw new Error('Quantity must be positive.');
    if (inv.quantity_on_hand < qty) throw new Error(`Insufficient stock for ${p.product_name} (on hand: ${inv.quantity_on_hand}, requested: ${qty}). Transaction rolled back.`);
    return { inv, product_id: pid, quantity: qty, unit_price: inv.unit_price, discount: r2(inv.unit_price * qty * rate) };
  });

  const subtotal = r2(lines.reduce((s, l) => s + l.unit_price * l.quantity, 0));
  const lineDisc = r2(lines.reduce((s, l) => s + l.discount, 0));
  const la = customer_id ? getLoyalty(customer_id) : null;
  let redeemed = 0;
  if (redeemPoints && la && la.is_active) redeemed = Math.min(la.points_balance, Math.floor(subtotal - lineDisc));
  const discount_amount = r2(lineDisc + redeemed);
  const total_amount = r2(subtotal - discount_amount);

  // Write phase (COMMIT)
  lines.forEach(l => { l.inv.quantity_on_hand -= l.quantity; });
  const sale = {
    sale_id: nextId('sale', 'sale_id'), store_id, employee_id, customer_id,
    sale_datetime: nowIso(), total_amount, discount_amount,
  };
  db.sale.push(sale);
  let siId = nextId('sale_item', 'sale_item_id');
  lines.forEach(l => db.sale_item.push({
    sale_item_id: siId++, sale_id: sale.sale_id, product_id: l.product_id,
    quantity: l.quantity, unit_price: l.unit_price, discount: l.discount,
  }));
  if (store.web_store) {
    db.online_order.push({ sale_id: sale.sale_id, shipping_address, order_status: 'PENDING', shipped_date: null, delivered_date: null, tracking_number: null });
  }
  let earned = 0, upgraded = null;
  if (la && la.is_active) {
    la.points_balance -= redeemed;
    earned = Math.floor(total_amount * POINT_PER_TL);
    la.points_balance += earned;
    upgraded = upgradeTierIfEligible(customer_id);
  }
  // Automatic reorder check for every product that was sold (algorithm 3.5)
  const replenishment = lines.map(l => automatedStockReplenishment(store_id, l.product_id)).filter(r => r.order_created);
  saveDb();
  return { sale, earned, redeemed, upgraded, replenishment };
}

/* ---------------- Algorithm 3.5: Automated Stock Replenishment ---------------- */
function automatedStockReplenishment(store_id, product_id) {
  const log = [];
  const L = (cls, msg) => log.push({ cls, msg });
  const p = getProduct(product_id), s = getStore(store_id);
  L('info', `1. START TRANSACTION  (store_id=${store_id} ${s ? s.store_name : ''}, product_id=${product_id} ${p ? p.product_name : ''})`);
  const inv = getInv(store_id, product_id);
  L('dim', '2. SELECT quantity_on_hand, reorder_level, reorder_quantity FROM STORE_INVENTORY JOIN PRODUCT ... FOR UPDATE');
  if (!inv || !p || !p.is_active) {
    L('bad', '3. No row found (or product inactive) → ROLLBACK, RETURN (false, null)');
    return { order_created: false, new_po_id: null, log };
  }
  L('', `   quantity_on_hand=${inv.quantity_on_hand}, reorder_level=${inv.reorder_level}, reorder_quantity=${inv.reorder_quantity}`);
  if (inv.quantity_on_hand >= inv.reorder_level) {
    L('ok', '3. quantity_on_hand >= reorder_level → stock is sufficient. ROLLBACK, RETURN (false, null)');
    return { order_created: false, new_po_id: null, log };
  }
  const incoming = db.purchase_order_item
    .filter(i => i.product_id === product_id && i.quantity_received < i.quantity_ordered)
    .filter(i => { const po = find('purchase_order', o => o.po_id === i.po_id); return po && po.store_id === store_id; })
    .reduce((t, i) => t + (i.quantity_ordered - i.quantity_received), 0);
  L('dim', '6. SELECT COALESCE(SUM(quantity_ordered - quantity_received),0) INTO incoming FROM open PO lines');
  L('', `   incoming=${incoming}`);
  if (inv.quantity_on_hand + incoming >= inv.reorder_level) {
    L('ok', `7. on_hand + incoming = ${inv.quantity_on_hand + incoming} >= reorder_level → an open order already covers it. ROLLBACK, RETURN (false, null)`);
    return { order_created: false, new_po_id: null, log };
  }
  L('dim', '10. SELECT latest active supplier and unit_cost for this product ORDER BY order_date DESC LIMIT 1');
  const candidates = db.purchase_order_item
    .filter(i => i.product_id === product_id)
    .map(i => ({ i, po: find('purchase_order', o => o.po_id === i.po_id) }))
    .filter(x => x.po && getSupplier(x.po.supplier_id) && getSupplier(x.po.supplier_id).is_active)
    .sort((a, b) => b.po.order_date.localeCompare(a.po.order_date) || b.po.po_id - a.po.po_id);
  if (!candidates.length) {
    L('bad', '11. No active supplier found → notify store manager, ROLLBACK, RETURN (false, null)');
    return { order_created: false, new_po_id: null, log, notify: true };
  }
  const { po: lastPo, i: lastItem } = candidates[0];
  const sup = getSupplier(lastPo.supplier_id);
  L('', `   target_supplier=${sup.supplier_id} (${sup.company_name}), item_cost=${lastItem.unit_cost}`);
  const new_po_id = nextId('purchase_order', 'po_id');
  db.purchase_order.push({ po_id: new_po_id, order_date: todayIso(), store_id, supplier_id: sup.supplier_id });
  L('info', `14. INSERT INTO PURCHASE_ORDER → po_id=${new_po_id}`);
  db.purchase_order_item.push({ po_id: new_po_id, product_id, quantity_ordered: inv.reorder_quantity, unit_cost: lastItem.unit_cost, quantity_received: 0 });
  L('info', `15. INSERT INTO PURCHASE_ORDER_ITEM (quantity_ordered=${inv.reorder_quantity}, quantity_received=0)`);
  L('ok', `16. COMMIT  → RETURN (true, ${new_po_id})`);
  saveDb();
  return { order_created: true, new_po_id, log };
}

/* ---------------- PurchaseOrder / PurchaseOrderItem ---------------- */
function poItems(poId) { return db.purchase_order_item.filter(i => i.po_id === poId); }
function poIsFullyReceived(poId) { return poItems(poId).every(i => i.quantity_received >= i.quantity_ordered); }
function poTotalCost(poId) { return r2(poItems(poId).reduce((t, i) => t + i.unit_cost * i.quantity_ordered, 0)); }
function receiveItem(poId, productId, qty) {
  const po = find('purchase_order', o => o.po_id === poId);
  const it = find('purchase_order_item', i => i.po_id === poId && i.product_id === productId);
  if (!po || !it) throw new Error('Order line not found.');
  const remaining = it.quantity_ordered - it.quantity_received;
  if (qty <= 0 || qty > remaining) throw new Error(`You can receive between 1 and ${remaining} units.`);
  it.quantity_received += qty;
  let inv = getInv(po.store_id, productId);
  if (!inv) {
    const p = getProduct(productId);
    inv = { store_id: po.store_id, product_id: productId, quantity_on_hand: 0, unit_price: p.base_price, reorder_level: 5, reorder_quantity: 10, is_available: true };
    db.store_inventory.push(inv);
  }
  inv.quantity_on_hand += qty; // StoreInventory.increaseStock
  saveDb();
}
function createPurchaseOrder(store_id, supplier_id, lines) {
  if (!lines.length) throw new Error('Add at least one product.');
  const sup = getSupplier(supplier_id);
  if (!sup || !sup.is_active) throw new Error('Supplier is not active.');
  const ids = new Set();
  lines.forEach(l => { if (ids.has(l.product_id)) throw new Error('Same product cannot appear twice in one PO (composite PK).'); ids.add(l.product_id); });
  const po_id = nextId('purchase_order', 'po_id');
  db.purchase_order.push({ po_id, order_date: todayIso(), store_id, supplier_id });
  lines.forEach(l => db.purchase_order_item.push({ po_id, product_id: l.product_id, quantity_ordered: l.quantity, unit_cost: l.unit_cost, quantity_received: 0 }));
  saveDb();
  return po_id;
}

/* ---------------- OnlineOrder ---------------- */
function shipOrder(saleId, trackingNo) {
  const o = getOnlineOrder(saleId);
  if (o.order_status !== 'PENDING') throw new Error('Only PENDING orders can be shipped.');
  if (!trackingNo) throw new Error('Tracking number is required.');
  Object.assign(o, { order_status: 'SHIPPED', shipped_date: todayIso(), tracking_number: trackingNo });
  saveDb();
}
function markDelivered(saleId) {
  const o = getOnlineOrder(saleId);
  if (o.order_status !== 'SHIPPED') throw new Error('Only SHIPPED orders can be delivered.');
  Object.assign(o, { order_status: 'DELIVERED', delivered_date: todayIso() });
  saveDb();
}
function cancelOrder(saleId) {
  const o = getOnlineOrder(saleId);
  if (o.order_status !== 'PENDING') throw new Error('Only PENDING orders can be cancelled.');
  const sale = find('sale', s => s.sale_id === saleId);
  o.order_status = 'CANCELLED';
  saleItems(saleId).forEach(si => { const inv = getInv(sale.store_id, si.product_id); if (inv) inv.quantity_on_hand += si.quantity; });
  const la = sale.customer_id ? getLoyalty(sale.customer_id) : null;
  if (la) la.points_balance = Math.max(0, la.points_balance - Math.floor(sale.total_amount * POINT_PER_TL));
  saveDb();
}

/* ---------------- ReturnTransaction ---------------- */
// Line discount plus this line's share of the points redeemed on the whole sale, so refund never exceeds what was paid.
function calculateRefund(si, qty) {
  const sale = find('sale', s => s.sale_id === si.sale_id);
  const lines = saleItems(sale.sale_id);
  const lineNet = l => l.unit_price * l.quantity - l.discount;
  const pointsPart = sale.discount_amount - lines.reduce((t, l) => t + l.discount, 0);
  const allNet = lines.reduce((t, l) => t + lineNet(l), 0);
  const paid = lineNet(si) - (allNet ? pointsPart * lineNet(si) / allNet : 0);
  return r2(paid * qty / si.quantity);
}
function processReturn({ sale_item_id, quantity, reason, restock, store_id, employee_id }) {
  const si = find('sale_item', i => i.sale_item_id === sale_item_id);
  if (!si) throw new Error('Sale item not found.');
  const sale = find('sale', s => s.sale_id === si.sale_id);
  const oo = getOnlineOrder(sale.sale_id);
  // validate()
  if (oo && oo.order_status !== 'DELIVERED') throw new Error(`Online order is ${oo.order_status}; only delivered orders can be returned.`);
  const max = returnableQty(si);
  if (quantity <= 0 || quantity > max) throw new Error(`Returnable quantity is ${max}.`);
  const refund_amount = calculateRefund(si, quantity);
  const ret = {
    return_id: nextId('return_transaction', 'return_id'), sale_item_id, return_date: nowIso(),
    quantity, refund_amount, reason: reason || null, store_id, employee_id,
  };
  db.return_transaction.push(ret);
  if (restock) { // restock()
    let inv = getInv(store_id, si.product_id);
    if (!inv) {
      inv = { store_id, product_id: si.product_id, quantity_on_hand: 0, unit_price: si.unit_price, reorder_level: 3, reorder_quantity: 5, is_available: true };
      db.store_inventory.push(inv);
    }
    inv.quantity_on_hand += quantity;
  }
  const la = sale.customer_id ? getLoyalty(sale.customer_id) : null;
  if (la) la.points_balance = Math.max(0, la.points_balance - Math.floor(refund_amount * POINT_PER_TL));
  saveDb();
  return ret;
}

/* ---------------- Reporting helpers ---------------- */
function activeSales() { return db.sale.filter(s => !isCancelled(s)); }
function frequentlyBoughtTogether(limit = 8) {
  const pairs = {};
  activeSales().forEach(s => {
    const ps = [...new Set(saleItems(s.sale_id).map(i => i.product_id))].sort((a, b) => a - b);
    for (let a = 0; a < ps.length; a++) for (let b = a + 1; b < ps.length; b++) {
      const k = ps[a] + '-' + ps[b]; pairs[k] = (pairs[k] || 0) + 1;
    }
  });
  return Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([k, n]) => { const [a, b] = k.split('-').map(Number); return { a, b, n }; });
}

/* ---------------- Seed data ---------------- */
function seedDb() {
  let seed = 20261021;
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const d = {}; Object.keys(TABLES).forEach(t => { d[t] = []; });

  d.category = [
    [1, 'Phones & Tablets', 'Mobile devices', null], [2, 'Smartphones', 'iOS and Android phones', 1], [3, 'Tablets', 'Tablets and e-readers', 1],
    [4, 'TV & Audio', 'Home entertainment', null], [5, 'Televisions', 'LED, QLED and OLED TVs', 4], [6, 'Headphones', 'Wired and wireless headphones', 4],
    [7, 'Computers', 'Laptops and desktops', null], [8, 'Laptops', 'Notebooks and ultrabooks', 7],
    [9, 'Gaming', 'Consoles and accessories', null], [10, 'Consoles', 'Home and handheld consoles', 9],
    [11, 'Home Appliances', 'Small and large appliances', null], [12, 'Vacuum Cleaners', 'Cordless and robot vacuums', 11], [13, 'Kitchen', 'Kitchen appliances', 11],
  ].map(([category_id, category_name, description, parent_category_id]) => ({ category_id, category_name, description, parent_category_id }));

  const prods = [
    ['iPhone 15 128GB', 'Apple', 2, 52999, 'A16 Bionic, 48MP camera, USB-C', '📱', 1],
    ['Galaxy S24 256GB', 'Samsung', 2, 44999, '6.2" Dynamic AMOLED, Galaxy AI', '📱', 2],
    ['Redmi Note 13 Pro', 'Xiaomi', 2, 12999, '200MP camera, 120Hz AMOLED', '📱', 3],
    ['iPad Air 11" M2', 'Apple', 3, 27999, 'M2 chip, Liquid Retina display', '📲', 1],
    ['OLED55C3 55" OLED TV', 'LG', 5, 54999, '4K OLED evo, webOS, 120Hz', '📺', 3],
    ['QE65Q80C 65" QLED TV', 'Samsung', 5, 47999, '4K QLED, Direct Full Array', '📺', 2],
    ['WH-1000XM5', 'Sony', 6, 12499, 'Industry leading noise cancelling', '🎧', 3],
    ['AirPods Pro (2nd gen)', 'Apple', 6, 8999, 'Active noise cancellation, USB-C', '🎧', 1],
    ['MacBook Air 13" M3', 'Apple', 8, 49999, '8GB RAM, 256GB SSD', '💻', 1],
    ['IdeaPad Slim 5', 'Lenovo', 8, 28999, 'Ryzen 7, 16GB RAM, 512GB SSD', '💻', 3],
    ['PlayStation 5 Slim', 'Sony', 10, 23999, '1TB SSD, DualSense controller', '🎮', 3],
    ['Switch OLED', 'Nintendo', 10, 12999, '7" OLED screen, 64GB', '🎮', 3],
    ['V15 Detect Absolute', 'Dyson', 12, 27999, 'Laser dust detection, cordless', '🧹', null],
    ['Airfryer XXL HD9650', 'Philips', 13, 6499, '7.3L, Fat removal technology', '🍟', 3],
  ];
  const productSupplier = {};
  d.product = prods.map(([product_name, brand, category_id, base_price, description, icon, sup], i) => {
    productSupplier[i + 1] = sup;
    return { product_id: i + 1, product_name, brand, barcode: '86900' + String(1000000 + i * 7919).slice(-7) + String(i % 10), description, category_id, is_active: true, base_price, icon };
  });

  d.store = [
    [1, 'Web Store', true, null, null, null, '0850 000 00 00'],
    [2, 'Kadıköy', false, 'İstanbul', 'Kadıköy', 'Bağdat Cd. No:120', '0216 111 22 33'],
    [3, 'Çankaya', false, 'Ankara', 'Çankaya', 'Tunalı Hilmi Cd. No:45', '0312 222 33 44'],
    [4, 'Karşıyaka', false, 'İzmir', 'Karşıyaka', 'Cemal Gürsel Cd. No:300', '0232 333 44 55'],
  ].map(([store_id, store_name, web_store, city, district, street, phone]) => ({ store_id, store_name, web_store, city, district, street, phone, is_active: true }));

  // Not every product is in every store; each store has its own price.
  const notIn = { 2: [13], 3: [5, 12], 4: [4, 9, 13, 14] };
  d.store.forEach(s => {
    d.product.forEach(p => {
      if ((notIn[s.store_id] || []).includes(p.product_id)) return;
      const factor = s.web_store ? 0.97 : 0.97 + rnd() * 0.08;
      const reorder_level = p.base_price > 30000 ? 3 : 5;
      d.store_inventory.push({
        store_id: s.store_id, product_id: p.product_id,
        quantity_on_hand: ri(0, 6) === 0 ? ri(0, 2) : ri(4, 22),
        unit_price: Math.round(p.base_price * factor / 10) * 10 - 1,
        reorder_level, reorder_quantity: reorder_level * 4, is_available: true,
      });
    });
  });
  // a few guaranteed low-stock rows for the demo
  [[2, 1, 2], [2, 7, 1], [3, 11, 1], [4, 2, 0], [1, 12, 1], [1, 13, 1]].forEach(([s, p, q]) => {
    const inv = d.store_inventory.find(i => i.store_id === s && i.product_id === p); if (inv) inv.quantity_on_hand = q;
  });

  d.supplier = [
    [1, 'Apple Türkiye Distribution', 'Murat Ersoy', '0212 444 10 10', 'orders@apple-dist.example', 'İstanbul', 'Maslak Mah. No:1', true],
    [2, 'Samsung Electronics TR', 'Gizem Koç', '0216 444 20 20', 'b2b@samsung-tr.example', 'İstanbul', 'Ataşehir Bulvarı No:8', true],
    [3, 'Tekno Dağıtım A.Ş.', 'Hakan Uçar', '0312 444 30 30', 'satis@teknodagitim.example', 'Ankara', 'OSTİM OSB 12. Cd.', true],
    [4, 'Eski Elektronik Ltd.', 'Serkan Tan', '0232 444 40 40', 'info@eskielektronik.example', 'İzmir', 'Bornova 4. Sk.', false],
  ].map(([supplier_id, company_name, contact_person, phone, email, city, address, is_active]) => ({ supplier_id, company_name, contact_person, phone, email, city, address, is_active }));

  // Historical purchase orders (needed so the algorithm can find the latest supplier & unit cost)
  const day = n => { const x = new Date(); x.setDate(x.getDate() - n); return x; };
  const iso = x => x.toISOString().slice(0, 10);
  let poId = 1;
  [60, 30].forEach(ago => {
    d.store.forEach(s => {
      [1, 2, 3].forEach(supId => {
        const lines = d.product.filter(p => productSupplier[p.product_id] === supId && d.store_inventory.some(i => i.store_id === s.store_id && i.product_id === p.product_id));
        if (!lines.length) return;
        d.purchase_order.push({ po_id: poId, order_date: iso(day(ago + s.store_id)), store_id: s.store_id, supplier_id: supId });
        lines.forEach(p => { const q = ri(5, 20); d.purchase_order_item.push({ po_id: poId, product_id: p.product_id, quantity_ordered: q, unit_cost: Math.round(p.base_price * 0.72), quantity_received: q }); });
        poId++;
      });
    });
  });
  // an open (partially received) order
  d.purchase_order.push({ po_id: poId, order_date: iso(day(2)), store_id: 3, supplier_id: 2 });
  d.purchase_order_item.push({ po_id: poId, product_id: 6, quantity_ordered: 8, unit_cost: Math.round(47999 * 0.72), quantity_received: 3 });
  d.purchase_order_item.push({ po_id: poId, product_id: 2, quantity_ordered: 10, unit_cost: Math.round(44999 * 0.72), quantity_received: 0 });

  d.customer = [
    ['Ali', 'Yıldız', 'ali@example.com', '0532 100 00 01', 'İstanbul', 'Kadıköy', 'Moda Cd. 12/4', '1995-04-12'],
    ['Selin', 'Aksoy', 'selin@example.com', '0533 100 00 02', 'Ankara', 'Çankaya', 'Kızılay Sk. 3/7', '2001-09-30'],
    ['Emre', 'Kurt', 'emre@example.com', '0534 100 00 03', 'İzmir', 'Bornova', 'Ege Mah. 18', '1988-01-22'],
    ['Defne', 'Çelik', 'defne@example.com', '0535 100 00 04', 'İstanbul', 'Beşiktaş', 'Barbaros Blv. 77', '1999-11-05'],
    ['Kerem', 'Polat', 'kerem@example.com', '0536 100 00 05', 'Ankara', 'Yenimahalle', 'Batıkent 5. Cd.', '1979-06-17'],
  ].map(([first_name, last_name, email, phone, city, district, street, birth_date], i) => ({
    customer_id: i + 1, first_name, last_name, email, password_hash: hashPassword('1234'), phone, city, district, street, birth_date, is_active: true,
  }));
  d.loyalty_account = [
    [1, 'LC4820019931', 'GOLD', 1240, iso(day(200))], [2, 'LC4820025517', 'SILVER', 410, iso(day(90))],
    [4, 'LC4820031177', 'BRONZE', 85, iso(day(20))], [5, 'LC4820049921', 'PLATINUM', 3020, iso(day(400))],
  ].map(([customer_id, loyalty_card_no, tier_level, points_balance, tier_joined_date]) => ({ customer_id, loyalty_card_no, tier_level, points_balance, tier_joined_date, is_active: true }));

  d.employee = [
    ['Admin', 'User', 'Admin', 'admin@electromart.com', 1],
    ['Deniz', 'Aydın', 'Store Manager', 'deniz.aydin@electromart.com', 1],
    ['Ayşe', 'Yılmaz', 'Store Manager', 'ayse.yilmaz@electromart.com', 2],
    ['Mehmet', 'Kaya', 'Cashier', 'mehmet.kaya@electromart.com', 2],
    ['Zeynep', 'Demir', 'Store Manager', 'zeynep.demir@electromart.com', 3],
    ['Can', 'Öztürk', 'Cashier', 'can.ozturk@electromart.com', 3],
    ['Elif', 'Şahin', 'Store Manager', 'elif.sahin@electromart.com', 4],
    ['Burak', 'Arslan', 'Cashier', 'burak.arslan@electromart.com', 4],
  ].map(([first_name, last_name, job_title, email, store_id], i) => ({
    employee_id: i + 1, first_name, last_name, job_title, email, phone: '0500 200 00 ' + String(10 + i), hire_date: iso(day(300 + i * 40)), store_id, is_active: true,
  }));

  // Sales history (last 45 days). Some products are often bought together for basket analysis.
  const companions = { 1: [8], 9: [8], 11: [7], 2: [7], 4: [8], 5: [11] };
  let saleId = 1, siId = 1;
  for (let ago = 45; ago >= 0; ago--) {
    d.store.forEach(s => {
      const n = ri(0, s.web_store ? 3 : 2);
      for (let k = 0; k < n; k++) {
        const avail = d.store_inventory.filter(i => i.store_id === s.store_id);
        const first = pick(avail).product_id;
        const chosen = [first];
        (companions[first] || []).forEach(c => { if (rnd() < 0.6 && avail.some(i => i.product_id === c)) chosen.push(c); });
        if (rnd() < 0.2) { const extra = pick(avail).product_id; if (!chosen.includes(extra)) chosen.push(extra); }
        const customer_id = s.web_store || rnd() < 0.5 ? ri(1, 5) : null;
        const staff = d.employee.filter(e => e.store_id === s.store_id);
        const la = customer_id ? d.loyalty_account.find(l => l.customer_id === customer_id) : null;
        const rate = la ? TIERS[la.tier_level].rate : 0;
        const dt = day(ago); dt.setHours(ri(10, 21), ri(0, 59), 0, 0);
        let sub = 0, disc = 0;
        chosen.forEach(pid => {
          const inv = avail.find(i => i.product_id === pid); const q = rnd() < 0.85 ? 1 : 2;
          const ld = r2(inv.unit_price * q * rate);
          d.sale_item.push({ sale_item_id: siId++, sale_id: saleId, product_id: pid, quantity: q, unit_price: inv.unit_price, discount: ld });
          sub += inv.unit_price * q; disc += ld;
        });
        d.sale.push({
          sale_id: saleId, store_id: s.store_id, employee_id: s.web_store ? null : pick(staff).employee_id,
          customer_id, sale_datetime: dt.toISOString(), total_amount: r2(sub - disc), discount_amount: r2(disc),
        });
        if (s.web_store) {
          const c = d.customer[customer_id - 1];
          let status = ago > 6 ? 'DELIVERED' : ago > 2 ? 'SHIPPED' : 'PENDING';
          if (rnd() < 0.06) status = 'CANCELLED';
          d.online_order.push({
            sale_id: saleId, shipping_address: `${c.street}, ${c.district}/${c.city}`, order_status: status,
            shipped_date: ['SHIPPED', 'DELIVERED'].includes(status) ? iso(day(ago - 1 < 0 ? 0 : ago - 1)) : null,
            delivered_date: status === 'DELIVERED' ? iso(day(Math.max(0, ago - 3))) : null,
            tracking_number: ['SHIPPED', 'DELIVERED'].includes(status) ? 'TRK' + String(100000 + saleId * 37) : null,
          });
        }
        saleId++;
      }
    });
  }
  // a couple of returns
  const physicalItems = d.sale_item.filter(si => { const s = d.sale.find(x => x.sale_id === si.sale_id); return s.store_id !== 1; });
  [physicalItems[3], physicalItems[11]].forEach((si, i) => {
    const s = d.sale.find(x => x.sale_id === si.sale_id);
    d.return_transaction.push({
      return_id: i + 1, sale_item_id: si.sale_item_id, return_date: new Date(new Date(s.sale_datetime).getTime() + 3 * 864e5).toISOString(),
      quantity: 1, refund_amount: r2((si.unit_price * si.quantity - si.discount) / si.quantity), reason: i ? 'Changed mind' : 'Defective product',
      store_id: s.store_id, employee_id: d.employee.find(e => e.store_id === s.store_id && e.job_title === 'Cashier').employee_id,
    });
  });
  return d;
}
