# سكريبت محادثة الطلبات الشبيهة بواتساب (لبوستات فيسبوك) — الإصدار 2.0

سكريبت كامل بلغة **Node.js + Express + PostgreSQL** يتيح لك إرفاق رابط في بوستات فيسبوك بحيث يضغط العميل فيفتح له شاشة مطابقة لواتساب، يسجّل فيها **الاسم + رقم التليفون + تفاصيل الطلب + صورة الطلب**، وتُحفظ البيانات والصور بشكل دائم في قاعدة البيانات، ويستقبلها الأدمن في لوحة تحكم محمية بكلمة مرور مشفّرة مع تحويل رقم العميل تلقائياً إلى رابط يفتح مباشرة في **واتساب**.

---

## أفضل قاعدة بيانات مجانية للربط (أنصحك بـ Neon أو Supabase)
السكريبت مربوط مباشرة بـ **PostgreSQL**، وينشئ الجدول تلقائياً عند أول تشغيل (بدون كتابة أي كود SQL يدوياً!).

### الخيار الأول (الأسهل والأسرع): **Neon.tech** (مجاني)
1. ادخل على [neon.tech](https://neon.tech) وسجّل حساب مجاني (بجوجل أو GitHub).
2. اضغط **Create Project** واختر أقرب منطقة (مثلاً Europe).
3. انسخ رابط الـ **Connection String** (يبدأ بـ `postgresql://...`).
4. ضعه في متغير البيئة `DATABASE_URL` في `.env` أو في لوحة استضافة Render/Railway.

### الخيار الثاني: **Supabase** (مجاني)
1. ادخل على [supabase.com](https://supabase.com) وأنشئ مشروعاً جديداً.
2. من **Connect → Connection String (Transaction / Session Pooler)** انسخ رابط `postgresql://...`.
3. ضعه في `DATABASE_URL`.

> **ميزة مهمة:** السكريبت يحفظ **صور الطلبات داخل قاعدة البيانات نفسها**، يعني حتى لو استخدمت استضافة مجانية مثل Render، الصور والطلبات لن تضيع أبداً عند إعادة تشغيل السيرفر!

---

## تأمين لوحة الأدمن بكلمة سر قوية
السكريبت يحتوي على:
- تشفير لكلمة المرور بخوارزمية **`scrypt`** (لا تُحفظ كلمة المرور كنص صريح).
- **حماية ضد التخمين (Brute-Force Protection):** بعد 5 محاولات خاطئة يتم حظر الـ IP مؤقتاً لمدة 15 دقيقة.
- جلسات دخول موقّعة بـ `HttpOnly` + `SameSite=Strict` + `Secure`.

### طريقة توليد كلمة مرور مشفّرة:
```bash
npm run hash-password -- "MyStore#2026!StrongPass"
```
انسخ السطر الناتج `ADMIN_PASSWORD_HASH=scrypt:...` وضعه في `.env` أو في Environment Variables على الاستضافة.

---

## التشغيل والرفع أونلاين
1. **محلياً:**
   ```bash
   npm install
   cp .env.example .env
   # عدّل .env وأضف DATABASE_URL و ADMIN_PASSWORD_HASH
   npm start
   ```
2. **أونلاين مجاناً على Render:**
   - ارفع المشروع على GitHub.
   - أنشئ Web Service على [render.com](https://render.com):
     - **Build Command:** `npm install`
     - **Start Command:** `npm start`
   - أضف متغيرات البيئة: `DATABASE_URL` و `ADMIN_PASSWORD_HASH` (أو `ADMIN_PASSWORD`) و `STORE_NAME` و `DEFAULT_COUNTRY_CODE`.
