const { Pool } = require('pg');
require('dotenv').config({ path: './.env' });

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required');
}

async function testConnection() {
  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 10000,
  });

  try {
    console.log('Testing database connection from DATABASE_URL...');
    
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
    console.log('✅ Database connection test completed successfully');
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    await pool.end();
    process.exit(1);
  }
}

testConnection();