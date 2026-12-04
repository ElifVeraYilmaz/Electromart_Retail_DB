'use strict';
/*
 * Supabase data layer. Loaded after data.js: it replaces the in-browser database with the live
 * PostgreSQL database and redefines the same functions (createSale, processReturn, ...) so that
 * every change goes through the database functions and their access checks (supabase/migrations).
 * The UI still reads from the in-memory `db` object, which is reloaded after each change.
 */

const SUPABASE_URL = 'https://mchdjkypqybwxexkhnje.supabase.co';
// Publishable key: meant to be public. Row Level Security decides what each user may read or change.
const SUPABASE_KEY = 'sb_publishable_6-bn2OGWZK-XkOj7fj7NNQ_XspF7HJY';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Demo passwords created in Supabase Auth (see supabase/README.md).
const CUSTOMER_DEMO_PASSWORD = 'demo1234';

const TIMESTAMP_COLUMNS = { sale: ['sale_datetime'], return_transaction: ['return_date'] };

async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

/* ---------------- loading ---------------- */

// Reads every table the signed-in user may see; tables a role cannot read come back empty.
const GUEST_TABLES = ['category', 'product', 'store', 'store_inventory'];
async function loadDb() {
  const names = Object.keys(TABLES);
  const results = await Promise.all(names.map(t => authEmail || GUEST_TABLES.includes(t)
    ? sb.from(t).select('*') : Promise.resolve({ data: [], error: null })));
  const next = {};
  names.forEach((t, i) => {
    const rows = results[i].error ? [] : results[i].data;
    (TIMESTAMP_COLUMNS[t] || []).forEach(c => rows.forEach(r => { if (r[c]) r[c] = new Date(r[c]).toISOString(); }));
    next[t] = rows;
  });
  db = next;
  resolveSession();
}

// The signed-in Auth account is matched to EMPLOYEE or CUSTOMER by e-mail, as the database does.
let authEmail = null;
function resolveSession() {
  if (!authEmail) { session = null; return; }
  const e = db.employee.find(x => x.email.toLowerCase() === authEmail && x.is_active);
  const c = e ? null : db.customer.find(x => x.email.toLowerCase() === authEmail && x.is_active);
  session = e ? { kind: 'staff', id: e.employee_id } : c ? { kind: 'customer', id: c.customer_id } : null;
}

async function initData() {
  const { data } = await sb.auth.getSession();
  authEmail = data.session ? data.session.user.email.toLowerCase() : null;
  await loadDb();
}

/* ---------------- auth ---------------- */

async function authLogin(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message);
  authEmail = data.user.email.toLowerCase();
  await loadDb();
  if (!session) {
    await authLogout();
    throw new Error('This account is not linked to an active customer or employee.');
  }
}

async function authLogout() {
  await sb.auth.signOut();
  authEmail = null;
  await loadDb();
}

// Creates the Auth account, then the CUSTOMER row through api_register_customer.
async function authRegister(email, password, profile) {
  email = email.trim().toLowerCase();
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) throw new Error(error.message);
  if (!data.session) {
    throw new Error('Account created. Confirm your e-mail address, then log in.');
  }
  authEmail = email;
  // Staff whose employee row already exists only need the Auth account.
  if (!(await q(sb.from('employee').select('employee_id').limit(1))).length) {
    await q(sb.rpc('api_register_customer', profile));
  }
  await loadDb();
}

async function authChangePassword(oldPassword, newPassword) {
  const { error } = await sb.auth.signInWithPassword({ email: authEmail, password: oldPassword });
  if (error) throw new Error('Current password is wrong.');
  await q(sb.auth.updateUser({ password: newPassword }));
}

/* ---------------- business operations (database functions) ---------------- */

function saveDb() { /* changes are saved by the database itself */ }

async function createSale({ store_id, customer_id = null, items, redeemPoints = false, shipping_address = null }) {
  const la = customer_id ? getLoyalty(customer_id) : null;
  const before = { points: la ? la.points_balance : 0, tier: la ? la.tier_level : null, pos: new Set(db.purchase_order.map(p => p.po_id)) };
  let points = 0;
  if (redeemPoints && la && la.is_active) {
    const rate = TIERS[la.tier_level].rate;
    const due = items.reduce((t, l) => { const inv = getInv(store_id, l.product_id); return t + (inv ? inv.unit_price * l.quantity * (1 - rate) : 0); }, 0);
    points = Math.min(la.points_balance, Math.floor(due));
  }
  const saleId = await q(sb.rpc('api_create_sale', {
    p_store_id: store_id,
    p_items: items.map(l => ({ product_id: l.product_id, quantity: l.quantity })),
    p_customer_id: customer_id,
    p_redeem_points: points,
    p_shipping_address: shipping_address,
  }));
  await loadDb();
  const sale = find('sale', s => s.sale_id === saleId) || { sale_id: saleId, total_amount: 0, discount_amount: 0 };
  const after = customer_id ? getLoyalty(customer_id) : null;
  const newPos = db.purchase_order.filter(p => !before.pos.has(p.po_id));
  return {
    sale,
    redeemed: points,
    earned: after ? after.points_balance - before.points + points : 0,
    upgraded: after && after.tier_level !== before.tier ? after.tier_level : null,
    // Only managers can see purchase orders, so cashiers see the reorder happen without the details.
    replenishment: newPos.map(p => ({
      order_created: true, new_po_id: p.po_id,
      log: [{ cls: 'ok', msg: `automated_stock_replenishment → PO #${p.po_id}: ${poItems(p.po_id).map(i => `${i.quantity_ordered}× ${getProduct(i.product_id).product_name}`).join(', ')} from ${getSupplier(p.supplier_id).company_name}` }],
    })),
  };
}

async function processReturn({ sale_item_id, quantity, reason, restock, store_id }) {
  const id = await q(sb.rpc('api_process_return', {
    p_sale_item_id: sale_item_id, p_quantity: quantity, p_store_id: store_id, p_reason: reason || null, p_restock: restock,
  }));
  await loadDb();
  return find('return_transaction', r => r.return_id === id);
}

async function receiveItem(poId, productId, qty) {
  await q(sb.rpc('api_receive_purchase_item', { p_po_id: poId, p_product_id: productId, p_quantity: qty }));
}

async function createPurchaseOrder(store_id, supplier_id, lines) {
  const id = await q(sb.rpc('api_create_purchase_order', { p_store_id: store_id, p_supplier_id: supplier_id, p_lines: lines }));
  await loadDb();
  return id;
}

async function shipOrder(saleId, trackingNo) { await q(sb.rpc('api_ship_online_order', { p_sale_id: saleId, p_tracking_number: trackingNo })); await loadDb(); }
async function markDelivered(saleId) { await q(sb.rpc('api_mark_order_delivered', { p_sale_id: saleId })); await loadDb(); }
async function cancelOrder(saleId) { await q(sb.rpc('api_cancel_online_order', { p_sale_id: saleId })); await loadDb(); }

async function enrollInLoyalty() {
  const card = await q(sb.rpc('api_enroll_loyalty'));
  await loadDb();
  return { loyalty_card_no: card };
}

// Runs the 3.5.2 function in the database and explains its decision with the values it used.
async function automatedStockReplenishment(store_id, product_id) {
  const inv = getInv(store_id, product_id), p = getProduct(product_id), s = getStore(store_id);
  const incoming = db.purchase_order_item
    .filter(i => i.product_id === product_id && i.quantity_received < i.quantity_ordered)
    .filter(i => { const po = find('purchase_order', o => o.po_id === i.po_id); return po && po.store_id === store_id; })
    .reduce((t, i) => t + i.quantity_ordered - i.quantity_received, 0);
  const rows = await q(sb.rpc('api_replenish', { p_store_id: store_id, p_product_id: product_id }));
  const r = Array.isArray(rows) ? rows[0] : rows;
  await loadDb();
  const log = [{ cls: 'info', msg: `SELECT * FROM automated_stock_replenishment(${store_id}, ${product_id});  -- ${s.store_name}, ${p.product_name}` }];
  if (inv) log.push({ cls: '', msg: `   quantity_on_hand=${inv.quantity_on_hand}, reorder_level=${inv.reorder_level}, reorder_quantity=${inv.reorder_quantity}, incoming=${incoming}` });
  if (r.order_created) {
    const po = find('purchase_order', o => o.po_id === r.new_po_id);
    log.push({ cls: 'ok', msg: `→ (true, ${r.new_po_id}): purchase order created for ${po ? getSupplier(po.supplier_id).company_name : 'the latest active supplier'}` });
  } else if (!inv || !p.is_active) {
    log.push({ cls: 'bad', msg: '→ (false, null): no inventory row or product inactive' });
  } else if (inv.quantity_on_hand >= inv.reorder_level) {
    log.push({ cls: 'ok', msg: '→ (false, null): stock is not below the reorder level' });
  } else if (inv.quantity_on_hand + incoming >= inv.reorder_level) {
    log.push({ cls: 'ok', msg: '→ (false, null): open purchase orders already cover the shortage' });
  } else {
    log.push({ cls: 'bad', msg: '→ (false, null): no active supplier has delivered this product; store manager notified' });
  }
  return { order_created: r.order_created, new_po_id: r.new_po_id, log };
}

/* ---------------- direct table changes (manager screens; RLS checks the role) ---------------- */

async function dbInsert(table, row) { await q(sb.from(table).insert(row)); await loadDb(); }
async function dbUpdate(table, match, values) {
  let query = sb.from(table).update(values);
  Object.entries(match).forEach(([k, v]) => { query = query.eq(k, v); });
  const rows = await q(query.select());
  if (!rows.length) throw new Error('You are not allowed to change this record.');
  await loadDb();
}
