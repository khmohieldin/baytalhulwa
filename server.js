const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// 1) Load .env BEFORE requiring db.js so DATABASE_URL is available
function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile();

const db = require('./db');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DEFAULT_COUNTRY_CODE = (process.env.DEFAULT_COUNTRY_CODE || '20').replace(/\D/g, '') || '20';

const DEFAULT_SETTINGS = {
  storeName: process.env.STORE_NAME || 'بيت الحلوة',
  storeSubtitle: process.env.STORE_SUBTITLE || 'متصل الآن • نرد فوراً',
  welcomeMessage:
    'أهلاً وسهلاً بك في {storeName}! 👋\nيسعدنا استقبال طلبك والتواصل معك على واتساب.\n\nلتسجيل طلبك في ثواني، من فضلك اكتب اسمك الكريم:',
  askPhoneMessage:
    'أهلاً بك يا {name} 👋\nمن فضلك اكتب رقم تليفونك (يفضل عليه واتساب) عشان نتواصل معك بسهولة:',
  askDetailsMessage:
    'تمام جداً 👍\nدلوقتي اكتب تفاصيل طلبك بالكامل (اسم المنتج، اللون أو المقاس، الكمية، أو أي ملاحظات):',
  askPhotoMessage:
    'لو عندك صور للطلب أو المنتج ابعتها دلوقتي (بحد أقصى 5 صور) 📷\nولو مفيش صور اضغط على "تخطي بدون صور".',
  closingMessage:
    '🎉 تم استلام طلبك بنجاح في {storeName}!\nرقم الطلب: #{orderId}\n\nسيتواصل معك فريقنا قريباً على واتساب من خلال الرقم الذي أدخلته. شكراً لتواصلك معنا يا {name}!',
  whatsappGreeting:
    process.env.WHATSAPP_GREETING ||
    'أهلاً بك يا {name}، تم استلام طلبك رقم #{orderId} من {storeName} بخصوص: {details}. يسعدنا متابعة طلبك معك!',
  soundcloudUrl: '',
  soundcloudDurationSec: 30,
  extraReplies: [],
  actionLinks: [],
};

async function getEffectiveSettings() {
  try {
    const saved = await db.getSettings();
    return {
      ...DEFAULT_SETTINGS,
      ...(saved && typeof saved === 'object' ? saved : {}),
      extraReplies: Array.isArray(saved?.extraReplies) ? saved.extraReplies : [],
      actionLinks: Array.isArray(saved?.actionLinks) ? saved.actionLinks : [],
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

// --- Strong Admin Password Setup ---
const ADMIN_PASSWORD_HASH = (process.env.ADMIN_PASSWORD_HASH || '').trim();
let ADMIN_PASSWORD_PLAIN = (process.env.ADMIN_PASSWORD || '').trim();
let generatedTempPassword = false;

if (!ADMIN_PASSWORD_HASH && !ADMIN_PASSWORD_PLAIN) {
  ADMIN_PASSWORD_PLAIN = crypto.randomBytes(12).toString('base64url');
  generatedTempPassword = true;
}

const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() ||
  crypto
    .createHash('sha256')
    .update(`wa-order-chat-v2:${ADMIN_PASSWORD_HASH || ADMIN_PASSWORD_PLAIN}`)
    .digest('hex');

function verifyAdminPassword(input) {
  const candidate = String(input || '');
  if (!candidate) return false;

  if (ADMIN_PASSWORD_HASH.startsWith('scrypt:')) {
    const parts = ADMIN_PASSWORD_HASH.split(':');
    if (parts.length !== 3) return false;
    const [, saltHex, hashHex] = parts;
    const expectedBuf = Buffer.from(hashHex, 'hex');
    const derived = crypto.scryptSync(candidate, saltHex, expectedBuf.length);
    return (
      derived.length === expectedBuf.length &&
      crypto.timingSafeEqual(derived, expectedBuf)
    );
  }

  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD_PLAIN).digest();
  return crypto.timingSafeEqual(a, b);
}

// --- Brute-force Login Rate Limiter (5 attempts / 15 min per IP) ---
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const loginAttempts = new Map();

function getClientIp(req) {
  const fwd = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record) return { blocked: false };
  if (now > record.resetAt) {
    loginAttempts.delete(ip);
    return { blocked: false };
  }
  if (record.count >= MAX_LOGIN_ATTEMPTS) {
    const remainingMin = Math.ceil((record.resetAt - now) / 60000);
    return { blocked: true, remainingMin };
  }
  return { blocked: false };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record || now > record.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOCK_WINDOW_MS });
  } else {
    record.count += 1;
  }
}

// --- Phone & WhatsApp formatting ---
function normalizeArabicDigits(str) {
  return String(str || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function formatWhatsAppPhone(rawPhone) {
  const normalized = normalizeArabicDigits(rawPhone).trim();
  const hasPlus = normalized.startsWith('+');
  let digits = normalized.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (!hasPlus) {
    if (digits.startsWith('0')) {
      digits = DEFAULT_COUNTRY_CODE + digits.slice(1);
    } else if (!digits.startsWith(DEFAULT_COUNTRY_CODE) && digits.length <= 10) {
      digits = DEFAULT_COUNTRY_CODE + digits;
    }
  }
  return digits;
}

function buildWhatsAppUrl(order, settings) {
  const waPhone = order.waPhone || formatWhatsAppPhone(order.phone);
  if (!waPhone) return '';
  const shortDetails =
    order.details.length > 140 ? `${order.details.slice(0, 140)}...` : order.details;
  const template = settings.whatsappGreeting || DEFAULT_SETTINGS.whatsappGreeting;
  const text = template
    .replace(/\{name\}/g, order.name)
    .replace(/\{orderId\}/g, String(order.id))
    .replace(/\{details\}/g, shortDetails)
    .replace(/\{storeName\}/g, settings.storeName || DEFAULT_SETTINGS.storeName);
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
}

// --- Signed Session Cookies (1-year persistent login) ---
const AUTH_COOKIE = 'wa_admin_session';
const SESSION_MAX_AGE_SEC = 365 * 24 * 60 * 60;

function createSessionToken() {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'admin',
      iat: Date.now(),
      exp: Date.now() + SESSION_MAX_AGE_SEC * 1000,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded.role === 'admin' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

function extractAdminToken(req) {
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const queryToken = typeof req.query.t === 'string' ? req.query.t : '';
  return cookies[AUTH_COOKIE] || bearer || queryToken;
}

function requireAdmin(req, res, next) {
  if (!verifySessionToken(extractAdminToken(req))) {
    return res.status(401).json({ ok: false, error: 'غير مصرح. يرجى تسجيل الدخول كأدمن.' });
  }
  next();
}

// --- Multer Memory Storage (up to 5 images per order) ---
const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 4 * 1024 * 1024, // 4 MB per image
    files: 5, // max 5 images
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) cb(null, true);
    else cb(new Error('INVALID_FILE_TYPE'));
  },
});

// --- Express App ---
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Ensure DB schema is initialized before any DB-backed route
let dbReadyPromise = null;
function ensureDbReady(_req, res, next) {
  if (!dbReadyPromise) {
    dbReadyPromise = db.initDb().catch((err) => {
      dbReadyPromise = null;
      throw err;
    });
  }
  dbReadyPromise
    .then(() => next())
    .catch((err) => {
      console.error('Database init error:', err);
      res.status(500).json({ ok: false, error: 'تعذر الاتصال بقاعدة البيانات.' });
    });
}

app.use('/api/config', ensureDbReady);
app.use('/api/orders', ensureDbReady);
app.use('/api/admin/orders', ensureDbReady);
app.use('/api/admin/settings', ensureDbReady);

// No public /admin URL — redirect back to main customer chat
app.get(['/admin', '/admin.html'], (_req, res) => {
  res.redirect(302, '/');
});

// Public live chat configuration (reflects admin edits immediately!)
app.get('/api/config', async (_req, res) => {
  const settings = await getEffectiveSettings();
  res.json({
    ok: true,
    storeName: settings.storeName,
    storeSubtitle: settings.storeSubtitle,
    defaultCountryCode: DEFAULT_COUNTRY_CODE,
    welcomeMessage: settings.welcomeMessage,
    askPhoneMessage: settings.askPhoneMessage,
    askDetailsMessage: settings.askDetailsMessage,
    askPhotoMessage: settings.askPhotoMessage,
    closingMessage: settings.closingMessage,
    soundcloudUrl: settings.soundcloudUrl || '',
    soundcloudDurationSec: Number.isFinite(Number(settings.soundcloudDurationSec))
      ? Number(settings.soundcloudDurationSec)
      : 30,
    extraReplies: settings.extraReplies,
    actionLinks: settings.actionLinks || [],
  });
});

// Customer order submission (supports up to 5 images!)
app.post('/api/orders', upload.array('images', 5), async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const rawPhone = normalizeArabicDigits(req.body.phone || '').trim();
    const details = String(req.body.details || '').trim();
    const sourcePost = String(req.body.sourcePost || '').trim().slice(0, 120);
    const digitsOnly = rawPhone.replace(/\D/g, '');

    if (!name || name.length < 2) {
      return res.status(400).json({ ok: false, error: 'يرجى كتابة الاسم بشكل صحيح.' });
    }
    if (digitsOnly.length < 8 || digitsOnly.length > 16) {
      return res.status(400).json({ ok: false, error: 'يرجى كتابة رقم تليفون صحيح.' });
    }
    if (!details || details.length < 2) {
      return res.status(400).json({ ok: false, error: 'يرجى كتابة تفاصيل الطلب.' });
    }

    const uploadedFiles = Array.isArray(req.files) ? req.files.slice(0, 5) : [];

    const created = await db.createOrder({
      name: name.slice(0, 100),
      phone: rawPhone.slice(0, 30),
      waPhone: formatWhatsAppPhone(rawPhone),
      details: details.slice(0, 2000),
      sourcePost: sourcePost || null,
      images: uploadedFiles.map((f) => ({ buffer: f.buffer, mimetype: f.mimetype })),
    });

    res.status(201).json({ ok: true, order: created });
  } catch (err) {
    console.error('Error creating order:', err);
    res.status(500).json({ ok: false, error: 'حدث خطأ أثناء حفظ الطلب، يرجى المحاولة مرة أخرى.' });
  }
});

// Admin Login
app.post('/api/admin/login', (req, res) => {
  const ip = getClientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (limit.blocked) {
    return res.status(429).json({
      ok: false,
      error: `تم حظر المحاولات مؤقتاً لكثرة المحاولات الخاطئة. حاول مرة أخرى بعد ${limit.remainingMin} دقيقة.`,
    });
  }

  const { password } = req.body || {};
  if (!verifyAdminPassword(password)) {
    recordFailedLogin(ip);
    const left = Math.max(0, MAX_LOGIN_ATTEMPTS - (loginAttempts.get(ip)?.count || 0));
    return res.status(401).json({
      ok: false,
      error:
        left > 0
          ? `كلمة المرور غير صحيحة. (المحاولات المتبقية: ${left})`
          : 'تم تجاوز عدد المحاولات المسموحة. تم الحظر لمدة 15 دقيقة.',
    });
  }

  loginAttempts.delete(ip);
  const token = createSessionToken();
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const cookieParts = [
    `${AUTH_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    'SameSite=Lax',
  ];
  if (isHttps) cookieParts.push('Secure');

  res.setHeader('Set-Cookie', cookieParts.join('; '));
  res.json({ ok: true, token });
});

app.post('/api/admin/logout', (_req, res) => {
  res.setHeader('Set-Cookie', `${AUTH_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
  res.json({ ok: true });
});

app.get('/api/admin/me', async (req, res) => {
  const authenticated = verifySessionToken(extractAdminToken(req));
  const settings = await getEffectiveSettings();
  res.json({
    ok: true,
    authenticated,
    storeName: settings.storeName,
    dbMode: db.isPostgres ? 'postgresql' : 'local',
  });
});

// Admin Settings (edit store name, replies, closing message, extra replies)
app.get('/api/admin/settings', requireAdmin, async (_req, res) => {
  const settings = await getEffectiveSettings();
  res.json({ ok: true, settings });
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const current = await getEffectiveSettings();

    const cleanStr = (val, fallback, maxLen = 1000) => {
      if (typeof val !== 'string') return fallback;
      const trimmed = val.trim();
      return trimmed ? trimmed.slice(0, maxLen) : fallback;
    };

    const rawExtras = Array.isArray(body.extraReplies) ? body.extraReplies : current.extraReplies;
    const extraReplies = rawExtras
      .filter((r) => r && typeof r.text === 'string' && r.text.trim().length > 0)
      .slice(0, 20)
      .map((r) => ({
        position: r.position === 'start' ? 'start' : 'end',
        text: r.text.trim().slice(0, 1000),
      }));

    const rawScUrl = typeof body.soundcloudUrl === 'string' ? body.soundcloudUrl.trim().slice(0, 500) : current.soundcloudUrl || '';
    const soundcloudUrl =
      rawScUrl === '' || /^https?:\/\/(www\.|m\.|on\.)?soundcloud\.com\//i.test(rawScUrl)
        ? rawScUrl
        : current.soundcloudUrl || '';

    const rawLinks = Array.isArray(body.actionLinks) ? body.actionLinks : current.actionLinks || [];
    const actionLinks = rawLinks
      .filter((item) => item && typeof item.title === 'string' && typeof item.url === 'string')
      .map((item) => {
        const title = item.title.trim().slice(0, 100);
        let url = item.url.trim().slice(0, 600);
        if (url && !/^https?:\/\//i.test(url)) {
          url = `https://${url}`;
        }
        const position = item.position === 'start' ? 'start' : 'end';
        return { title, url, position };
      })
      .filter((item) => item.title && /^https?:\/\/.+/i.test(item.url))
      .slice(0, 15);

    const rawDur = Number(body.soundcloudDurationSec);
    const soundcloudDurationSec = Number.isFinite(rawDur)
      ? Math.max(0, Math.min(3600, Math.round(rawDur)))
      : Number(current.soundcloudDurationSec ?? 30);

    const updated = {
      storeName: cleanStr(body.storeName, current.storeName, 80),
      storeSubtitle: cleanStr(body.storeSubtitle, current.storeSubtitle, 100),
      welcomeMessage: cleanStr(body.welcomeMessage, current.welcomeMessage, 1000),
      askPhoneMessage: cleanStr(body.askPhoneMessage, current.askPhoneMessage, 1000),
      askDetailsMessage: cleanStr(body.askDetailsMessage, current.askDetailsMessage, 1000),
      askPhotoMessage: cleanStr(body.askPhotoMessage, current.askPhotoMessage, 1000),
      closingMessage: cleanStr(body.closingMessage, current.closingMessage, 1500),
      whatsappGreeting: cleanStr(body.whatsappGreeting, current.whatsappGreeting, 1000),
      soundcloudUrl,
      soundcloudDurationSec,
      extraReplies,
      actionLinks,
    };

    await db.saveSettings(updated);
    res.json({ ok: true, settings: updated });
  } catch (err) {
    console.error('Error saving settings:', err);
    res.status(500).json({ ok: false, error: 'تعذر حفظ الإعدادات.' });
  }
});

// Protected Order Image Routes (multi-image + legacy single image)
app.get('/api/admin/orders/:id/images/:imgId', requireAdmin, async (req, res) => {
  try {
    const orderId = parseInt(req.params.id, 10);
    const imgId = req.params.imgId === 'legacy' ? 'legacy' : parseInt(req.params.imgId, 10);
    if (!Number.isFinite(orderId)) return res.status(400).send('Invalid ID');
    const img = await db.getOrderImage(orderId, imgId);
    if (!img) return res.status(404).send('Not found');
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(img.data);
  } catch (err) {
    console.error('Error serving image:', err);
    res.status(500).send('Error');
  }
});

app.get('/api/admin/orders/:id/image', requireAdmin, async (req, res) => {
  try {
    const orderId = parseInt(req.params.id, 10);
    if (!Number.isFinite(orderId)) return res.status(400).send('Invalid ID');
    const img = await db.getOrderImage(orderId, 'legacy');
    if (!img) return res.status(404).send('Not found');
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(img.data);
  } catch (err) {
    console.error('Error serving legacy image:', err);
    res.status(500).send('Error');
  }
});

// Admin Orders List
app.get('/api/admin/orders', requireAdmin, async (_req, res) => {
  try {
    const [rawOrders, settings] = await Promise.all([db.listOrders(), getEffectiveSettings()]);
    const orders = rawOrders.map((order) => {
      const urls = (order.imageIds || []).map((imgId) => `/api/admin/orders/${order.id}/images/${imgId}`);
      if (order.hasLegacyImage) {
        urls.unshift(`/api/admin/orders/${order.id}/images/legacy`);
      }
      return {
        ...order,
        whatsappUrl: buildWhatsAppUrl(order, settings),
        imageUrls: urls,
        imageUrl: urls[0] || null,
      };
    });

    const stats = {
      total: orders.length,
      newCount: orders.filter((o) => o.status === 'new').length,
      contactedCount: orders.filter((o) => o.status === 'contacted').length,
      completedCount: orders.filter((o) => o.status === 'completed').length,
    };

    res.json({ ok: true, stats, orders });
  } catch (err) {
    console.error('Error fetching orders:', err);
    res.status(500).json({ ok: false, error: 'تعذر تحميل الطلبات من قاعدة البيانات.' });
  }
});

app.patch('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { status, adminNote } = req.body || {};
    const validStatuses = new Set(['new', 'contacted', 'completed']);
    if (status !== undefined && !validStatuses.has(status)) {
      return res.status(400).json({ ok: false, error: 'حالة غير صالحة.' });
    }
    const updated = await db.updateOrder(id, {
      status,
      adminNote: adminNote !== undefined ? String(adminNote).trim().slice(0, 500) : undefined,
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'الطلب غير موجود.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Error updating order:', err);
    res.status(500).json({ ok: false, error: 'تعذر تحديث الطلب.' });
  }
});

app.delete('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const deleted = await db.deleteOrder(id);
    if (!deleted) return res.status(404).json({ ok: false, error: 'الطلب غير موجود.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Error deleting order:', err);
    res.status(500).json({ ok: false, error: 'تعذر حذف الطلب.' });
  }
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ ok: false, error: 'حجم إحدى الصور كبير جداً (الحد الأقصى 4 ميجابايت).' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ ok: false, error: 'الحد الأقصى هو 5 صور فقط في الطلب الواحد.' });
    }
  }
  if (err && err.message === 'INVALID_FILE_TYPE') {
    return res.status(400).json({ ok: false, error: 'يرجى رفع صور صالحة فقط (JPG, PNG, WEBP, GIF).' });
  }
  console.error(err);
  res.status(500).json({ ok: false, error: 'حدث خطأ غير متوقع في السيرفر.' });
});

module.exports = app;

if (require.main === module) {
  db.initDb()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`\n✅ WhatsApp Order Chat Server is running!`);
        console.log(`📱 Customer Chat Link: http://localhost:${PORT}`);
        if (generatedTempPassword) {
          console.log(`⚠️  No ADMIN_PASSWORD set! Generated one-time password: ${ADMIN_PASSWORD_PLAIN}`);
        }
      });
    })
    .catch((err) => {
      console.error('❌ Failed to initialize database:', err);
      process.exit(1);
    });
}
