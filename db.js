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
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  // Prevent unhandled error crashes when Neon serverless closes idle connections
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

  // Start order numbering at 1001 if table is empty
  await pool.query(`
    SELECT setval(
      pg_get_serial_sequence('orders', 'id'),
      GREATEST((SELECT COALESCE(MAX(id), 1000) FROM orders), 1000),
      true
    );
  `);

  console.log('🐘 Storage mode: PostgreSQL connected & ready!');
}

// --- CRUD Operations ---
async function createOrder({ name, phone, waPhone, details, sourcePost, imageBuffer, imageMime }) {
  if (isPostgres) {
    const hasImage = Boolean(imageBuffer && imageBuffer.length > 0);
    const result = await pool.query(
      `INSERT INTO orders (name, phone, wa_phone, details, source_post, has_image, image_mime, image_data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, created_at`,
      [
        name,
        phone,
        waPhone,
        details,
        sourcePost || null,
        hasImage,
        hasImage ? imageMime : null,
        hasImage ? imageBuffer : null,
      ]
    );
    const row = result.rows[0];
    return { id: row.id, createdAt: row.created_at.toISOString() };
  }

  // Local fallback
  const store = readLocalStore();
  const nextId = (store.lastId || 1000) + 1;
  store.lastId = nextId;

  let imageFile = null;
  if (imageBuffer && imageBuffer.length > 0) {
    const ext = imageMime === 'image/png' ? '.png' : imageMime === 'image/webp' ? '.webp' : '.jpg';
    imageFile = `order-${nextId}-${Date.now()}${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, imageFile), imageBuffer);
  }

  const order = {
    id: nextId,
    name,
    phone,
    waPhone,
    details,
    sourcePost: sourcePost || null,
    status: 'new',
    adminNote: '',
    hasImage: Boolean(imageFile),
    imageFile,
    createdAt: new Date().toISOString(),
  };

  store.orders.unshift(order);
  await writeLocalStore(store);
  return { id: order.id, createdAt: order.createdAt };
}

async function listOrders() {
  if (isPostgres) {
    const result = await pool.query(
      `SELECT id, name, phone, wa_phone, details, source_post, status, admin_note, has_image, created_at
       FROM orders
       ORDER BY id DESC`
    );
    return result.rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      waPhone: r.wa_phone,
      details: r.details,
      sourcePost: r.source_post,
      status: r.status,
      adminNote: r.admin_note,
      hasImage: r.has_image,
      createdAt: r.created_at.toISOString(),
    }));
  }

  const store = readLocalStore();
  return store.orders.map((o) => ({
    id: o.id,
    name: o.name,
    phone: o.phone,
    waPhone: o.waPhone,
    details: o.details,
    sourcePost: o.sourcePost,
    status: o.status,
    adminNote: o.adminNote || '',
    hasImage: Boolean(o.hasImage || o.imageFile || o.image),
    createdAt: o.createdAt,
  }));
}

async function getOrderImage(id) {
  if (isPostgres) {
    const result = await pool.query(
      `SELECT image_mime, image_data FROM orders WHERE id = $1 AND has_image = TRUE`,
      [id]
    );
    if (!result.rows.length || !result.rows[0].image_data) return null;
    return {
      mime: result.rows[0].image_mime || 'image/jpeg',
      data: result.rows[0].image_data,
    };
  }

  const store = readLocalStore();
  const order = store.orders.find((o) => o.id === id);
  const fileName = order && (order.imageFile || order.image);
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
  const fileName = removed.imageFile || removed.image;
  if (fileName) {
    fs.unlink(path.join(UPLOADS_DIR, path.basename(fileName)), () => {});
  }
  await writeLocalStore(store);
  return true;
}

module.exports = {
  isPostgres,
  initDb,
  createOrder,
  listOrders,
  getOrderImage,
  updateOrder,
  deleteOrder,
};
