// Creates the Supabase Auth accounts for the demo customers and employees in seed.sql.
// Uses the public sign-up endpoint, so it only works while "Confirm email" is off.
// Usage: node supabase/create_demo_accounts.js
const URL = 'https://mchdjkypqybwxexkhnje.supabase.co';
const KEY = 'sb_publishable_6-bn2OGWZK-XkOj7fj7NNQ_XspF7HJY';

const CUSTOMER_PASSWORD = 'demo1234';
const STAFF_PASSWORD = 'staff123';
const customers = ['ali', 'selin', 'emre', 'defne', 'kerem'].map(n => `${n}@example.com`);
const staff = ['admin', 'deniz.aydin', 'ayse.yilmaz', 'mehmet.kaya', 'zeynep.demir', 'can.ozturk', 'elif.sahin', 'burak.arslan']
  .map(n => `${n}@electromart.com`);

async function signUp(email, password) {
  const res = await fetch(`${URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  if (res.ok && body.access_token) return 'created';
  if (/already registered|already exists/i.test(body.msg || body.message || '')) return 'already exists';
  return `error ${res.status}: ${body.msg || body.message || JSON.stringify(body)}`;
}

(async () => {
  for (const e of customers) console.log(e.padEnd(32), await signUp(e, CUSTOMER_PASSWORD));
  for (const e of staff) console.log(e.padEnd(32), await signUp(e, STAFF_PASSWORD));
})();
