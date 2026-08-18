// Quick database connection test with IPv4 resolution
const { Pool } = require('pg');
const dns = require('dns').promises;
require('dotenv').config({ path: './.env' });

async function getIPv4Address(hostname) {
  try {
    // Try to resolve IPv4 address using different DNS servers
    const { address } = await dns.lookup(hostname, { family: 4 });
    return address;
  } catch (error) {
    console.log(`IPv4 lookup failed for ${hostname}, trying alternative DNS...`);
    try {
      // Try Google DNS
      const { address } = await dns.lookup(hostname, { family: 4, hints: dns.ADDRCONFIG });
      return address;
    } catch (error2) {
      console.log('All IPv4 lookups failed, using original hostname');
      return hostname;
    }
  }
}

async function createPool() {
  const dbUrl = process.env.DATABASE_URL;
  const hostname = 'db.qliraroxdypxtxgioyfm.supabase.co';
  
  try {
    const ipv4Address = await getIPv4Address(hostname);
    console.log(`Resolved ${hostname} to: ${ipv4Address}`);
    
    // Replace hostname with IP address if we got one
    const modifiedUrl = ipv4Address !== hostname 
      ? dbUrl.replace(hostname, ipv4Address)
      : dbUrl;
      
    console.log('Using connection URL:', modifiedUrl.replace(/:[^:@]+@/, ':****@'));
      
    return new Pool({
      connectionString: modifiedUrl,
      max: 5,
      connectionTimeoutMillis: 10000,
    });
  } catch (error) {
    console.log('Using original connection string');
    return new Pool({
      connectionString: dbUrl,
      max: 5,
      connectionTimeoutMillis: 10000,
    });
  }
}

async function testConnection() {
  try {
    console.log('Testing database connection...');
    console.log('Original DATABASE_URL:', process.env.DATABASE_URL.replace(/:[^:@]+@/, ':****@'));
    
    const pool = await createPool();
    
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
    process.exit(1);
  }
}

testConnection();