/**
 * Generates a secure scrypt password hash for ADMIN_PASSWORD_HASH in .env
 * Usage: node scripts/hash-password.js "YourStrongPassword!2026"
 */
const crypto = require('crypto');

const input = process.argv[2];
if (!input || input.length < 10) {
  console.log('\n❌ يرجى كتابة كلمة مرور قوية (10 أحرف على الأقل تشمل حروف كبيرة وصغيرة وأرقام ورموز).');
  console.log('مثال:\n  npm run hash-password -- "MyStore#2026!Secure"\n');
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(input, salt, 64).toString('hex');

console.log('\n✅ تم تشفير كلمة المرور بنجاح! انسخ السطر التالي وضعه في ملف .env أو في إعدادات الاستضافة:\n');
console.log(`ADMIN_PASSWORD_HASH=scrypt:${salt}:${hash}\n`);
