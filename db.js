const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
const isPostgres = Boolean(DATABASE_URL);

let pool = null;

// --- Local JSON fallback (used only when DATABASE_URL is not set) ---
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
let writeQueue = Promise.resolve();

function ensureLocalStorage() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(ORDERS_FILE)) {
    fs.writeFileSync(ORDERS_FILE, JSON.stringify({ lastId: 1000, orders: [] }, null, 2), 'utf8');
  }
}

function readLocalStore() {
  ensureLocalStorage();
  try {
    const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8'));
    return Array.isArray(parsed.orders) ? parsed : { lastId: 1000, orders: [] };
  } catch {
    return { lastId: 1000, orders: [] };
  }
}

function writeLocalStore(store) {
  writeQueue = writeQueue.then(() => {
    const tmp = `${ORDERS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, ORDERS_FILE);
  });
  return writeQueue;
}

// --- Initialize DB ---
async function initDb() {
  if (!isPostgres) {
    ensureLocalStorage();
    console.log('💾 Storage mode: Local JSON (set DATABASE_URL in .env to use PostgreSQL)');
    return;
  }

  const cleanDbUrl = DATABASE_URL.replace(/([?&])channel_binding=[^&]*(&?)/i, (_m, sep, trail) =>
    sep === '?' && trail ? '?' : trail ? sep : ''
  ).replace(/[?&]$/, '');

  const useSsl =
    !cleanDbUrl.includes('localhost') && !cleanDbUrl.includes('127.0.0.1');

  pool = new Pool({
    connectionString: cleanDbUrl,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  pool.on('error', (err) => {
    console.error('PostgreSQL pool idle client error:', err.message);
  });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      phone VARCHAR(40) NOT NULL,
      wa_phone VARCHAR(40) NOT NULL,
      details TEXT NOT NULL,
      source_post VARCHAR(150),
      status VARCHAR(20) NOT NULL DEFAULT 'new',
      admin_note TEXT NOT NULL DEFAULT '',
      has_image BOOLEAN NOT NULL DEFAULT FALSE,
      image_mime VARCHAR(60),
      image_data BYTEA,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_images (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      image_mime VARCHAR(60) NOT NULL DEFAULT 'image/jpeg',
      image_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_order_images_order_id ON order_images(order_id);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key VARCHAR(80) PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    SELECT setval(
      pg_get_serial_sequence('orders', 'id'),
      GREATEST((SELECT COALESCE(MAX(id), 1000) FROM orders), 1000),
      true
    );
  `);

  console.log('🐘 Storage mode: PostgreSQL connected & ready!');
}

// --- Settings Operations ---
async function getSettings() {
  if (isPostgres) {
    const res = await pool.query(`SELECT value FROM app_settings WHERE key = 'chat_config'`);
    if (res.rows.length && res.rows[0].value && typeof res.rows[0].value === 'object') {
      return res.rows[0].value;
    }
    return {};
  }

  ensureLocalStorage();
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
}

async function saveSettings(configObj) {
  if (isPostgres) {
    await pool.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('chat_config', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(configObj)]
    );
    return configObj;
  }

  ensureLocalStorage();
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(configObj, null, 2), 'utf8');
  return configObj;
}

// --- Order CRUD Operations ---
async function createOrder({ name, phone, waPhone, details, sourcePost, images = [] }) {
  const validImages = Array.isArray(images)
    ? images.filter((img) => img && img.buffer && img.buffer.length > 0).slice(0, 5)
    : [];

  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `INSERT INTO orders (name, phone, wa_phone, details, source_post, has_image)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, created_at`,
        [name, phone, waPhone, details, sourcePost || null, validImages.length > 0]
      );
      const row = result.rows[0];

      for (const img of validImages) {
        await client.query(
          `INSERT INTO order_images (order_id, image_mime, image_data)
           VALUES ($1, $2, $3)`,
          [row.id, img.mimetype || 'image/jpeg', img.buffer]
        );
      }

      await client.query('COMMIT');
      return { id: row.id, createdAt: row.created_at.toISOString(), imageCount: validImages.length };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // Local fallback
  const store = readLocalStore();
  const nextId = (store.lastId || 1000) + 1;
  store.lastId = nextId;

  const savedFiles = [];
  validImages.forEach((img, idx) => {
    const ext = img.mimetype === 'image/png' ? '.png' : img.mimetype === 'image/webp' ? '.webp' : '.jpg';
    const fileName = `order-${nextId}-${idx + 1}-${Date.now()}${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, fileName), img.buffer);
    savedFiles.push(fileName);
  });

  const order = {
    id: nextId,
    name,
    phone,
    waPhone,
    details,
    sourcePost: sourcePost || null,
    status: 'new',
    adminNote: '',
    hasImage: savedFiles.length > 0,
    imageFiles: savedFiles,
    createdAt: new Date().toISOString(),
  };

  store.orders.unshift(order);
  await writeLocalStore(store);
  return { id: order.id, createdAt: order.createdAt, imageCount: savedFiles.length };
}

async function listOrders() {
  if (isPostgres) {
    const [ordersRes, imagesRes] = await Promise.all([
      pool.query(
        `SELECT id, name, phone, wa_phone, details, source_post, status, admin_note,
                has_image, (image_data IS NOT NULL) AS has_legacy_image, created_at
         FROM orders
         ORDER BY id DESC`
      ),
      pool.query(`SELECT id, order_id FROM order_images ORDER BY id ASC`),
    ]);

    const imagesByOrder = new Map();
    for (const row of imagesRes.rows) {
      if (!imagesByOrder.has(row.order_id)) imagesByOrder.set(row.order_id, []);
      imagesByOrder.get(row.order_id).push(row.id);
    }

    return ordersRes.rows.map((r) => {
      const imgIds = imagesByOrder.get(r.id) || [];
      return {
        id: r.id,
        name: r.name,
        phone: r.phone,
        waPhone: r.wa_phone,
        details: r.details,
        sourcePost: r.source_post,
        status: r.status,
        adminNote: r.admin_note,
        imageIds: imgIds,
        hasLegacyImage: Boolean(r.has_legacy_image),
        hasImage: imgIds.length > 0 || Boolean(r.has_legacy_image),
        createdAt: r.created_at.toISOString(),
      };
    });
  }

  const store = readLocalStore();
  return store.orders.map((o) => {
    const files = Array.isArray(o.imageFiles)
      ? o.imageFiles
      : o.imageFile || o.image
      ? [o.imageFile || o.image]
      : [];
    return {
      id: o.id,
      name: o.name,
      phone: o.phone,
      waPhone: o.waPhone,
      details: o.details,
      sourcePost: o.sourcePost,
      status: o.status,
      adminNote: o.adminNote || '',
      imageIds: files.map((_f, idx) => idx + 1),
      hasLegacyImage: false,
      hasImage: files.length > 0,
      createdAt: o.createdAt,
    };
  });
}

async function getOrderImage(orderId, imageId = null) {
  if (isPostgres) {
    if (imageId && imageId !== 'legacy') {
      const res = await pool.query(
        `SELECT image_mime, image_data FROM order_images WHERE id = $1 AND order_id = $2`,
        [imageId, orderId]
      );
      if (res.rows.length && res.rows[0].image_data) {
        return {
          mime: res.rows[0].image_mime || 'image/jpeg',
          data: res.rows[0].image_data,
        };
      }
      return null;
    }

    // Legacy single image fallback
    const result = await pool.query(
      `SELECT image_mime, image_data FROM orders WHERE id = $1 AND image_data IS NOT NULL`,
      [orderId]
    );
    if (!result.rows.length || !result.rows[0].image_data) return null;
    return {
      mime: result.rows[0].image_mime || 'image/jpeg',
      data: result.rows[0].image_data,
    };
  }

  const store = readLocalStore();
  const order = store.orders.find((o) => o.id === orderId);
  if (!order) return null;
  const files = Array.isArray(order.imageFiles)
    ? order.imageFiles
    : order.imageFile || order.image
    ? [order.imageFile || order.image]
    : [];
  const idx = imageId && Number.isFinite(Number(imageId)) ? Number(imageId) - 1 : 0;
  const fileName = files[idx];
  if (!fileName) return null;
  const fullPath = path.join(UPLOADS_DIR, path.basename(fileName));
  if (!fs.existsSync(fullPath)) return null;

  const ext = path.extname(fullPath).toLowerCase();
  const mime =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
  return { mime, data: fs.readFileSync(fullPath) };
}

async function updateOrder(id, { status, adminNote }) {
  if (isPostgres) {
    const fields = [];
    const values = [];
    let idx = 1;
    if (status !== undefined) {
      fields.push(`status = $${idx++}`);
      values.push(status);
    }
    if (adminNote !== undefined) {
      fields.push(`admin_note = $${idx++}`);
      values.push(adminNote);
    }
    if (!fields.length) return true;
    values.push(id);
    const result = await pool.query(
      `UPDATE orders SET ${fields.join(', ')} WHERE id = $${idx} RETURNING id`,
      values
    );
    return result.rowCount > 0;
  }

  const store = readLocalStore();
  const order = store.orders.find((o) => o.id === id);
  if (!order) return false;
  if (status !== undefined) order.status = status;
  if (adminNote !== undefined) order.adminNote = adminNote;
  await writeLocalStore(store);
  return true;
}

async function deleteOrder(id) {
  if (isPostgres) {
    const result = await pool.query(`DELETE FROM orders WHERE id = $1 RETURNING id`, [id]);
    return result.rowCount > 0;
  }

  const store = readLocalStore();
  const idx = store.orders.findIndex((o) => o.id === id);
  if (idx === -1) return false;
  const [removed] = store.orders.splice(idx, 1);
  const files = Array.isArray(removed.imageFiles)
    ? removed.imageFiles
    : removed.imageFile || removed.image
    ? [removed.imageFile || removed.image]
    : [];
  for (const f of files) {
    fs.unlink(path.join(UPLOADS_DIR, path.basename(f)), () => {});
  }
  await writeLocalStore(store);
  return true;
}

module.exports = {
  isPostgres,
  initDb,
  getSettings,
  saveSettings,
  createOrder,
  listOrders,
  getOrderImage,
  updateOrder,
  deleteOrder,
};
