import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const { BOT_TOKEN, CLICK_PROVIDER_TOKEN, ADMIN_ID, SUPABASE_URL, SUPABASE_SERVICE_KEY,
  PORT = 3000, STAR_UZS = '156', DELIVERY_UZS = '25000' } = process.env;
if (!BOT_TOKEN || !ADMIN_ID || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('.env da BOT_TOKEN, ADMIN_ID, SUPABASE_URL va SUPABASE_SERVICE_KEY kerak'); process.exit(1);
}
const STAR = Number(STAR_UZS), DELIVERY = Number(DELIVERY_UZS);
// Service kalit faqat serverda! Frontendga hech qachon qo'ymang.
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const must = ({ data, error }) => { if (error) throw error; return data; };

const tgApi = (method, body) =>
  fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(r => r.json());

// Telegram WebApp initData imzosini tekshirish (rasmiy usul)
function verifyInitData(initData) {
  if (typeof initData !== 'string' || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const dcs = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(dcs).digest('hex');
  const a = Buffer.from(calc), b = Buffer.from(hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() / 1000 - Number(params.get('auth_date')) > 86400) return null;
  try { return JSON.parse(params.get('user')); } catch { return null; }
}

const app = express();
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), 'public')));
const h = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'Server xatosi' }); });

// Narx va qoldiq bazadan olinadi
app.get('/api/products', h(async (_req, res) => {
  res.json(must(await db.from('products').select('id,name,price_uzs,stock').eq('is_active', true).order('id')));
}));

// Mijozning buyurtmalari va bog'i
app.post('/api/me', h(async (req, res) => {
  const user = verifyInitData(req.body?.initData);
  if (!user) return res.status(401).json({ error: 'Telegram orqali kiring' });
  const orders = must(await db.from('orders')
    .select('order_number,status,total_uzs,created_at,order_items(product_name,quantity)')
    .eq('telegram_user_id', user.id).eq('payment_status', 'paid')
    .order('created_at', { ascending: false }).limit(30));
  const garden = must(await db.from('garden').select('product_id,slot').eq('telegram_user_id', user.id).order('slot'));
  res.json({ orders, garden });
}));

app.post('/api/order', h(async (req, res) => {
  const user = verifyInitData(req.body?.initData);
  if (!user) return res.status(401).json({ error: 'Telegram orqali kiring' });
  const { name, phone, address, note = '', items } = req.body;
  const method = req.body.method === 'stars' ? 'stars' : 'click';
  if (method === 'click' && !CLICK_PROVIDER_TOKEN) return res.status(503).json({ error: 'Click hali ulanmagan' });
  if (!name || name.length < 2 || !/^\+?998\d{9}$/.test(String(phone).replace(/[\s()-]/g, '')) || !address || address.length < 5)
    return res.status(400).json({ error: 'Ism, telefon yoki manzil noto‘g‘ri' });
  if (!Array.isArray(items) || !items.length || items.length > 30) return res.status(400).json({ error: 'Savatcha bo‘sh' });

  const merged = new Map();
  for (const it of items) {
    const id = Number(it.id), qty = Number(it.qty);
    if (!Number.isInteger(id) || !Number.isInteger(qty) || qty < 1 || qty > 100) return res.status(400).json({ error: 'Mahsulot noto‘g‘ri' });
    merged.set(id, (merged.get(id) || 0) + qty);
  }
  const prods = must(await db.from('products').select('id,name,stock').eq('is_active', true).in('id', [...merged.keys()]));
  const byId = new Map(prods.map(p => [p.id, p]));
  for (const [id, qty] of merged) {
    const p = byId.get(id);
    if (!p) return res.status(400).json({ error: 'Mahsulot mavjud emas' });
    if (qty > p.stock) return res.status(409).json({ error: `${p.name}: omborda ${p.stock} dona bor` });
  }

  const orderNo = 'GG-' + crypto.randomInt(100000, 999999);
  must(await db.from('users').upsert({ telegram_user_id: user.id, full_name: name, phone, address }, { onConflict: 'telegram_user_id' }));
  const { data: created, error: ce } = await db.rpc('create_order', {
    p_order: { order_number: orderNo, telegram_user_id: user.id, customer_name: name, phone, address, note, delivery_fee_uzs: DELIVERY, payment_method: method },
    p_items: [...merged].map(([id, qty]) => ({ id, qty })),
  });
  if (ce) {
    if (String(ce.message).includes('OUT_OF_STOCK')) return res.status(409).json({ error: 'Omborda yetarli emas' });
    throw ce;
  }
  const totalUzs = created.total_uzs, stars = Math.ceil(totalUzs / STAR);
  if (method === 'stars') must(await db.from('orders').update({ stars }).eq('id', created.id));

  const base = {
    title: `Green Garden ${orderNo}`,
    description: [...merged].map(([id, q]) => `${byId.get(id).name} × ${q}`).join(', ').slice(0, 250),
    payload: orderNo,
  };
  const inv = await tgApi('createInvoiceLink', method === 'stars'
    ? { ...base, provider_token: '', currency: 'XTR', prices: [{ label: 'Buyurtma', amount: stars }] }
    : { ...base, provider_token: CLICK_PROVIDER_TOKEN, currency: 'UZS',
        prices: [{ label: 'Ko‘chatlar', amount: (totalUzs - DELIVERY) * 100 }, { label: 'Yetkazib berish', amount: DELIVERY * 100 }] });
  if (!inv.ok) {
    console.error(inv);
    await db.rpc('cancel_order', { p_order_id: created.id });
    return res.status(502).json({ error: 'To‘lov havolasi yaratilmadi' });
  }
  res.json({ orderNo, invoiceLink: inv.result, totalUzs, stars });
}));

// To'lanmagan buyurtmalarni 15 daqiqadan keyin bekor qilib, omborni qaytarish
setInterval(() => db.rpc('expire_pending_orders').then(({ error }) => error && console.error(error)), 60 * 1000);

// Bot: to'lovni tasdiqlash, bog'ga ekish va adminga xabar (long polling)
async function poll(offset = 0) {
  try {
    const r = await tgApi('getUpdates', { offset, timeout: 30, allowed_updates: ['pre_checkout_query', 'message'] });
    for (const u of r.result || []) {
      offset = u.update_id + 1;
      if (u.pre_checkout_query) {
        const q = u.pre_checkout_query;
        const { data: o } = await db.from('orders')
          .select('payment_status,payment_method,total_uzs,stars,telegram_user_id').eq('order_number', q.invoice_payload).maybeSingle();
        const want = o && (o.payment_method === 'stars' ? o.stars : o.total_uzs * 100); // Click: so‘m × 100
        const ok = !!o && o.payment_status === 'pending' && q.from.id === o.telegram_user_id &&
          q.total_amount === want && q.currency === (o.payment_method === 'stars' ? 'XTR' : 'UZS');
        await tgApi('answerPreCheckoutQuery', { pre_checkout_query_id: q.id, ok,
          ...(ok ? {} : { error_message: 'Buyurtma muddati tugagan. Qaytadan urinib ko‘ring.' }) });
      }
      const sp = u.message?.successful_payment;
      if (sp) {
        const { data: upd, error } = await db.from('orders')
          .update({ payment_status: 'paid', charge_id: sp.telegram_payment_charge_id, paid_at: new Date().toISOString() })
          .eq('order_number', sp.invoice_payload).eq('payment_status', 'pending')
          .select('id,customer_name,phone,address,note,total_uzs,stars,payment_method,telegram_user_id,order_items(product_name,quantity)');
        if (error) { console.error(error); continue; }
        if (!upd?.length) { console.warn('To‘lov keldi, lekin buyurtma pending emas:', sp.invoice_payload); continue; }
        const o = upd[0];
        const pl = await db.rpc('plant_order', { p_order_id: o.id });
        if (pl.error) console.error(pl.error);
        await tgApi('sendMessage', { chat_id: ADMIN_ID, text:
          `Yangi buyurtma ${sp.invoice_payload} (to‘langan)\nMijoz: ${o.customer_name}, ${o.phone}\nManzil: ${o.address}\nIzoh: ${o.note || '-'}\n` +
          `${o.order_items.map(i => `${i.product_name} × ${i.quantity}`).join('\n')}\nJami: ${o.total_uzs} so‘m\n` +
          `To‘lov usuli: ${o.payment_method === 'stars' ? o.stars + ' ⭐ (Stars)' : 'Click'}\nTelegram ID: ${o.telegram_user_id}` });
        await tgApi('sendMessage', { chat_id: o.telegram_user_id, text: `To‘lov qabul qilindi. Buyurtma ${sp.invoice_payload}. Tez orada siz bilan bog‘lanamiz.` });
      }
    }
  } catch (e) { console.error('poll xato:', e.message); await new Promise(r => setTimeout(r, 3000)); }
  poll(offset);
}
poll();
app.listen(PORT, () => console.log('Server http://localhost:' + PORT));
