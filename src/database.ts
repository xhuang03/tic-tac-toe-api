import { Pool, PoolClient } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Create a wrapper that includes all pool methods plus getClient
const db = Object.assign(pool, {
  getClient: (): Promise<PoolClient> => pool.connect()
});

export default db;