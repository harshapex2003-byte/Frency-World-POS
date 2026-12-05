import crypto from 'node:crypto';
import os from 'node:os';
import type { LocalDatabase } from './sqliteAdapter';

export function seedSystemDefaults(db: LocalDatabase, defaultBackupFolder: string): void {
  const now = new Date().toISOString();

  const existingSettings = db.prepare('SELECT id FROM business_settings LIMIT 1').get();
  if (!existingSettings) {
    const deviceId = `pc-${crypto.createHash('sha256').update(os.hostname()).digest('hex').slice(0, 12)}`;
    db.prepare(
      `INSERT INTO business_settings (
        id, business_name, business_category, address, phone, whatsapp,
        currency, timezone, default_language, backup_folder_path, device_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'default',
      'Frency World',
      'Printing, Graphic Designing, Stationery and School Supplies',
      'Galle - Udugama Rd, Walahanduwa',
      '076 289 2757',
      '+94762892757',
      'LKR',
      'Asia/Colombo',
      'en',
      defaultBackupFolder,
      deviceId,
      now
    );
  }

  // Frency World production cloud is preconfigured; the publishable key is safe for clients
  // and all data access remains protected by Supabase Auth + RLS.
  db.prepare(
    `UPDATE business_settings
     SET sync_enabled = 1,
         supabase_url = CASE WHEN supabase_url = '' THEN ? ELSE supabase_url END,
         supabase_anon_key = CASE WHEN supabase_anon_key = '' THEN ? ELSE supabase_anon_key END,
         updated_at = ?
     WHERE id = 'default'`
  ).run(
    'https://lwnxkytogjuvrmorzftg.supabase.co',
    'sb_publishable_XWE2m4CoV5X4AIgWta-1mw_--VYbjw3',
    now
  );

  // Default stationery & printing categories (configuration taxonomy, not fake sales)
  const defaultCategories = [
    { id: 'cat-stationery', name: 'Stationery & School Supplies', nameSi: 'ලිපි ද්‍රව්‍ය සහ පාසල් උපකරණ' },
    { id: 'cat-printing', name: 'Printing & Photocopy', nameSi: 'මුද්‍රණ සහ ඡායා පිටපත්' },
    { id: 'cat-design', name: 'Graphic Designing & Frames', nameSi: 'ග්‍රැෆික් නිර්මාණ සහ රාමු' },
    { id: 'cat-gifts', name: 'Mugs & Personalized Gifts', nameSi: 'මග් මුද්‍රණ සහ තෑගි' },
  ];
  for (const c of defaultCategories) {
    db.prepare(
      'INSERT OR IGNORE INTO categories (id, name, name_si, created_at) VALUES (?, ?, ?, ?)'
    ).run(c.id, c.name, c.nameSi, now);
  }

  // Standard Frency World service catalog items
  const defaultServices = [
    { id: 'srv-bw', name: 'B&W Printout (A4)', nameSi: 'කළු-සුදු මුද්‍රණය (A4)', code: 'SRV-BW-A4', cat: 'Printing', unit: 'PAGE', price: 2000, cost: 500 },
    { id: 'srv-clr', name: 'Colour Printout (A4)', nameSi: 'වර්ණ මුද්‍රණය (A4)', code: 'SRV-CLR-A4', cat: 'Printing', unit: 'PAGE', price: 6000, cost: 1500 },
    { id: 'srv-copy', name: 'Photocopy (A4)', nameSi: 'ඡායා පිටපත් (A4)', code: 'SRV-COPY-A4', cat: 'Printing', unit: 'PAGE', price: 1500, cost: 400 },
    { id: 'srv-lam', name: 'Laminating (A4)', nameSi: 'ලැමිනේටින් (A4)', code: 'SRV-LAM-A4', cat: 'Finishing', unit: 'SHEET', price: 15000, cost: 4000 },
    { id: 'srv-bind', name: 'Spiral Binding', nameSi: 'බයින්ඩින්', code: 'SRV-BIND', cat: 'Finishing', unit: 'ITEM', price: 25000, cost: 8000 },
    { id: 'srv-mug', name: 'Mug Printing', nameSi: 'මග් මුද්‍රණය', code: 'SRV-MUG', cat: 'Gifts', unit: 'ITEM', price: 120000, cost: 55000 },
    { id: 'srv-gdes', name: 'Graphic Designing', nameSi: 'ග්‍රැෆික් නිර්මාණ', code: 'SRV-DESIGN', cat: 'Design', unit: 'CUSTOM', price: 100000, cost: 0 },
    { id: 'srv-type', name: 'Type Setting (Sinhala/English)', nameSi: 'ටයිප් සෙටින්', code: 'SRV-TYPE', cat: 'Design', unit: 'PAGE', price: 20000, cost: 0 },
    { id: 'srv-frame', name: 'Picture Frame', nameSi: 'පින්තූර රාමු', code: 'SRV-FRAME', cat: 'Design', unit: 'SIZE', price: 150000, cost: 70000 },
  ];
  for (const s of defaultServices) {
    db.prepare(
      `INSERT OR IGNORE INTO services (
        id, name, name_si, code, category, pricing_unit, default_price_cents, cost_estimate_cents, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(s.id, s.name, s.nameSi, s.code, s.cat, s.unit, s.price, s.cost, now, now);
  }
}
