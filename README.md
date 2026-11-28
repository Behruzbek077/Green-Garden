# Green Garden — Click / Stars to'lov + Supabase

## 1. Supabase
1. supabase.com da yangi loyiha oching.
2. **SQL Editor** ga `supabase/schema.sql` ni to'liq joylab **Run** bosing. Jadvallar, funksiyalar va 14 ta mahsulot yaratiladi.
3. **Project Settings > API** dan **Project URL** va **service_role (secret)** kalitni oling.
4. Bu kalit hamma ruxsatni beradi: faqat serverdagi `.env` ga yozing. Frontendga, GitHub'ga yoki chatga qo'ymang.

## 2. Server
1. `.env.example` ni `.env` ga nusxalang va qiymatlarni to'ldiring (qiymatdan keyin izoh yozmang).
2. `npm install` va `npm start`. Node.js 20.6+ kerak.
3. Serverni HTTPS manzilga joylang (Render, Railway yoki VPS), @BotFather'da shu manzilni Mini App qiling.

## Qanday ishlaydi
- Narx, ombor va buyurtma jami faqat bazada hisoblanadi (`create_order` funksiyasi bitta tranzaksiyada).
- To'lanmagan buyurtma 15 daqiqadan keyin bekor qilinib, ombor qaytariladi.
- To'lov tasdiqlangach buyurtma `paid` bo'ladi, ko'chatlar mijozning bog'iga (`garden`) ekiladi, adminga xabar boradi.
- **Narx yoki qoldiqni** Supabase > Table Editor > `products` da o'zgartiring, ilova avtomatik oladi. `is_active = false` qilsangiz mahsulot yashirinadi.
- **Buyurtma holatini** `orders.status` da o'zgartiring (new, accepted, preparing, delivering, completed, cancelled). Mijoz "Buyurtmalarim" da ko'radi.
- Jadvallarga faqat server kira oladi (RLS yoqilgan, policy yo'q). Mijoz ma'lumotlarini `/api/me` orqali faqat o'zi ko'radi.
- Mahsulot nomi, tavsifi va parvarish matni hozircha `public/index.html` ichida turadi.
- Qaytarish (refund) uchun `orders.charge_id` saqlanadi.

## Click
@BotFather > botingiz > Payments > **CLICK Uzbekistan**, tokenni `CLICK_PROVIDER_TOKEN` ga yozing (Click bilan shartnoma kerak).

## Eslatma
Telegram qoidalariga ko'ra Stars raqamli tovarlar uchun; jismoniy tovarda bot cheklanishi mumkin. Click xavfsiz yo'l.
