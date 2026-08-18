// Quick database connection test
const { Pool } = require('pg');
require('dotenv').config({ path: './.env' });

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
});

async function testConnection() {
  try {
    console.log('Testing database connection...');
    console.log('DATABASE_URL:', process.env.DATABASE_URL.replace(/:[^:@]+@/, ':****@'));
    
    const result = await pool.query('SELECT NOW() as current_time, version() as db_version');
    console.log('✅ Database connection successful!');
    console.log('Current time:', result.rows[0].current_time);
    console.log('Database version:', result.rows[0].db_version.split(',')[0]);
    
    // Check if schema_migrations table exists
    const tables = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'schema_migrations'"
    );
    
    if (tables.rows.length > 0) {
      console.log('✅ Migration tracking table exists');
      const migrations = await pool.query('SELECT filename, applied_at FROM schema_migrations ORDER BY applied_at');
      console.log(`Applied migrations: ${migrations.rows.length}`);
      migrations.rows.forEach(m => console.log(`  - ${m.filename} (${m.applied_at})`));
    } else {
      console.log('⚠️  Migration tracking table does not exist - fresh database');
    }
    
    await pool.end();
    console.log('✅ Connection test completed successfully');
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    await pool.end();
    process.exit(1);
  }
}

testConnection();