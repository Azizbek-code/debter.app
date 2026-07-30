import { pool } from '../config/database';
import { hashPassword } from '../utils/hash';

async function seedAdmin() {
  const email = 'elemahunovbahrombek@gmail.com';
  const password = '197926BB';
  const fullName = 'Bahrombek Elemahunov';

  const existing = await pool.query('SELECT id FROM profiles WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    await pool.query(
      'UPDATE profiles SET role = $1, is_active = true WHERE email = $2',
      ['admin', email]
    );
    console.log('Admin mavjud edi — rol yangilandi.');
  } else {
    const password_hash = await hashPassword(password);
    await pool.query(
      `INSERT INTO profiles (email, password_hash, full_name, role, language, is_active)
       VALUES ($1, $2, $3, 'admin', 'uz', true)`,
      [email, password_hash, fullName]
    );
    console.log('Admin yaratildi.');
  }

  await pool.end();
  process.exit(0);
}

seedAdmin().catch((err) => {
  console.error('Seed xatolik:', err);
  process.exit(1);
});
