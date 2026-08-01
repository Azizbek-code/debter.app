import { pool } from '../config/database';
import { hashPassword } from '../utils/hash';

export async function ensureAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL || 'elemahunovbahrombek@gmail.com';
  const password = process.env.ADMIN_PASSWORD || '197926BB';
  const fullName = process.env.ADMIN_NAME || 'Bahrombek Elemahunov';

  const existing = await pool.query('SELECT id FROM profiles WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    await pool.query(
      'UPDATE profiles SET role = $1, is_active = true WHERE email = $2',
      ['admin', email]
    );
  } else {
    const password_hash = await hashPassword(password);
    await pool.query(
      `INSERT INTO profiles (email, password_hash, full_name, role, language, is_active)
       VALUES ($1, $2, $3, 'admin', 'uz', true)`,
      [email, password_hash, fullName]
    );
  }
}

async function seedAdminCLI() {
  await ensureAdmin();
  console.log('Admin yaratildi yoki yangilandi.');
  await pool.end();
  process.exit(0);
}

if (require.main === module) {
  seedAdminCLI().catch((err) => {
    console.error('Seed xatolik:', err);
    process.exit(1);
  });
}
