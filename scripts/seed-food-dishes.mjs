// Seed food dishes for the restaurant partner app.
// Run: cd /home/bali/bali/faltu-project && node scripts/seed-food-dishes.mjs
// Requires: AUTH_DEV_LOGIN=1, partner user 88888888-8888-4888-8888-888888888888, store 22222222-2222-4222-8222-222222222222

const API = process.env.API_BASE ?? 'http://localhost:3000';
const PARTNER_ID = '88888888-8888-4888-8888-888888888888';
const BUYER_ID = '11111111-1111-4111-8111-111111111111';
const STORE_ID = '22222222-2222-4222-8222-222222222222';

const dishes = [
  { name: 'Paneer Tikka', category: 'Starters', pricePaisa: 22000, description: 'Smoky chargrilled cottage cheese', spiceLevel: 'medium', meatType: 'paneer', veg: true, imageUrl: null },
  { name: 'Butter Chicken', category: 'Mains', pricePaisa: 32000, description: 'Creamy tomato-butter gravy', spiceLevel: 'medium', meatType: 'chicken', veg: false, imageUrl: null },
  { name: 'Dal Makhani', category: 'Mains', pricePaisa: 18000, description: 'Slow-cooked black lentils', spiceLevel: 'mild', meatType: 'other', veg: true, imageUrl: null },
  { name: 'Garlic Naan', category: 'Breads', pricePaisa: 6000, description: 'Tandoor-baked garlic flatbread', spiceLevel: null, meatType: 'other', veg: true, imageUrl: null },
  { name: 'Gulab Jamun', category: 'Desserts', pricePaisa: 8000, description: 'Khoya dumplings in rose syrup', spiceLevel: null, meatType: 'other', veg: true, imageUrl: null },
  { name: 'Masalar Butter Chicken', category: 'Chef Specials', pricePaisa: 45000, description: 'Signature recipe with kasuri methi', spiceLevel: 'hot', meatType: 'chicken', veg: false, imageUrl: null },
];

async function main() {
  const login = await fetch(`${API}/auth/dev-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: PARTNER_ID, role: 'partner', storeId: STORE_ID }),
  });
  if (!login.ok) throw new Error(`login failed: ${login.status}`);
  const { token } = await login.json();

  const existing = await fetch(`${API}/stores/${STORE_ID}/products`, { headers: { authorization: `Bearer ${token}` } });
  const products = await existing.json();
  console.log(`existing products: ${products.length}`);

  for (const d of dishes) {
    const res = await fetch(`${API}/stores/${STORE_ID}/products`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(d),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error(`FAIL ${d.name}: ${res.status} ${err.error?.message ?? ''}`);
    } else {
      const product = await res.json();
      console.log(`ok ${product.name} ₹${(product.pricePaisa / 100).toFixed(0)}`);
    }
  }
  console.log('DONE');
}
main().catch((e) => { console.error(e.message); process.exit(1); });
