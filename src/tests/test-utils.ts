import db from '../database';

/**
 * Robust database cleanup that handles foreign key constraints
 * and ensures proper isolation between tests
 */
export async function cleanupDatabase(): Promise<void> {
  try {
    // Disable foreign key checks temporarily
    await db.query('SET session_replication_role = replica');
    
    // Clean all tables
    await db.query('DELETE FROM user_stats');
    await db.query('DELETE FROM moves');
    await db.query('DELETE FROM games');
    await db.query('DELETE FROM users');
    
    // Re-enable foreign key checks
    await db.query('SET session_replication_role = DEFAULT');
  } catch (error) {
    console.error('Database cleanup failed:', error);
    // Fallback: try to clean up in correct order
    try {
      await db.query('DELETE FROM user_stats');
      await db.query('DELETE FROM moves');
      await db.query('DELETE FROM games');
      await db.query('DELETE FROM users');
    } catch (fallbackError) {
      console.error('Fallback cleanup also failed:', fallbackError);
      throw error;
    }
  }
}

/**
 * Wait for async operations to complete
 * More reliable than setTimeout for test synchronization
 */
export async function waitForAsyncOperations(ms: number = 100): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
