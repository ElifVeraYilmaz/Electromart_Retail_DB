// Builds supabase/seed.sql from the demo site's seed data (web/data.js),
// so the database starts with exactly the same rows the demo shows.
// Usage: node supabase/generate_seed.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date, JSON, Intl };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'data.js'), 'utf8') + '\nthis.__seed = seedDb(); this.__tables = TABLES;', ctx);
const seed = ctx.__seed, TABLES = ctx.__tables;

// Parents before children so foreign keys are satisfied.
const ORDER = ['category', 'product', 'store', 'store_inventory', 'employee', 'customer', 'loyalty_account',
  'supplier', 'purchase_order', 'purchase_order_item', 'sale', 'sale_item', 'online_order', 'return_transaction'];
const IDENTITY = { category: 'category_id', product: 'product_id', store: 'store_id', employee: 'employee_id',
  customer: 'customer_id', supplier: 'supplier_id', purchase_order: 'po_id', sale: 'sale_id',
  sale_item: 'sale_item_id', return_transaction: 'return_id' };

const lit = v => v === null || v === undefined ? 'null'
  : typeof v === 'boolean' ? String(v)
  : typeof v === 'number' ? String(v)
  : `'${String(v).replace(/'/g, "''")}'`;

const out = ['-- Demo data generated from web/data.js by supabase/generate_seed.js. Do not edit by hand.',
  '-- Dates are relative to the day it was generated.', 'begin;', ''];
// Child tables first, so a re-run starts clean.
out.push(`truncate ${[...ORDER].reverse().join(', ')} restart identity cascade;`, '');
for (const t of ORDER) {
  const cols = TABLES[t];
  const rows = seed[t];
  if (!rows.length) continue;
  // Self-referencing category: insert roots first.
  if (t === 'category') rows.sort((a, b) => (a.parent_category_id ? 1 : 0) - (b.parent_category_id ? 1 : 0));
  out.push(`insert into ${t} (${cols.join(', ')}) values`);
  out.push(rows.map(r => `  (${cols.map(c => lit(r[c])).join(', ')})`).join(',\n') + ';', '');
}
for (const [t, k] of Object.entries(IDENTITY)) {
  out.push(`select setval(pg_get_serial_sequence('${t}', '${k}'), coalesce((select max(${k}) from ${t}), 1));`);
}
out.push('', 'commit;', '');
fs.writeFileSync(path.join(__dirname, 'seed.sql'), out.join('\n'));
console.log(ORDER.map(t => `${t}: ${seed[t].length}`).join('\n'));
