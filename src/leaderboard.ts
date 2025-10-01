import db from './database';

interface LeaderboardEntry {
  username: string;
  wins: number;
  total_moves: number;
  efficiency: number; // moves per win (lower is better)
}

export class LeaderboardService {
  private static readonly MAX_RETRIES = 3;
  private static readonly BASE_DELAY = 100; // milliseconds
  private static readonly MAX_DELAY = 2000; // milliseconds

  /**
   * Update stats when a game completes (winner only)
   * Handles concurrency with retry logic and proper error handling
   */
  static async updateStats(winnerId: number, winningMoveCount: number): Promise<void> {
    const maxRetries = this.MAX_RETRIES;
    
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        await this.updateStatsWithTransaction(winnerId, winningMoveCount);
        return; // Success, exit retry loop
      } catch (error) {
        console.error(`Leaderboard update attempt ${attempt + 1} failed:`, error);
        
        if (attempt === maxRetries - 1) {
          // Final attempt failed, log to dead letter queue
          await this.logFailedUpdate(winnerId, winningMoveCount, error);
          throw new Error(`Leaderboard update failed after ${maxRetries} attempts: ${error}`);
        }
        
        // Exponential backoff with jitter
        const delay = Math.min(
          this.BASE_DELAY * Math.pow(2, attempt) + Math.random() * 100,
          this.MAX_DELAY
        );
        
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  /**
   * Core stats update with proper transaction handling
   */
  private static async updateStatsWithTransaction(winnerId: number, winningMoveCount: number): Promise<void> {
    const client = await db.getClient();
    
    try {
      await client.query('BEGIN');
      
      // Check if user still exists (important for test cleanup scenarios)
      const userCheck = await client.query('SELECT id FROM users WHERE id = $1', [winnerId]);
      if (userCheck.rows.length === 0) {
        await client.query('COMMIT');
        return; // User no longer exists, skip update
      }
      
      // Only update winner's stats (wins + winning moves)
      await client.query(`
        INSERT INTO user_stats (user_id, wins, total_moves) 
        VALUES ($1, 1, $2)
        ON CONFLICT (user_id) 
        DO UPDATE SET 
          wins = user_stats.wins + 1,
          total_moves = user_stats.total_moves + $2,
          last_updated = CURRENT_TIMESTAMP
      `, [winnerId, winningMoveCount]);
      
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Log failed updates for manual processing
   */
  private static async logFailedUpdate(winnerId: number, winningMoveCount: number, error: any): Promise<void> {
    try {
      console.error('Failed leaderboard update logged:', {
        winnerId,
        winningMoveCount,
        error: error.message,
        timestamp: new Date().toISOString()
      });
      
    } catch (logError) {
      console.error('Failed to log failed update:', logError);
    }
  }

  /**
   * Get leaderboard with both win count and efficiency rankings
   */
  static async getLeaderboard(): Promise<{
    topWins: LeaderboardEntry[];
    topEfficiency: LeaderboardEntry[];
  }> {
    try {
      // Get top players by wins
      const winsResult = await db.query(`
        SELECT 
          u.username,
          COALESCE(us.wins, 0) as wins,
          COALESCE(us.total_moves, 0) as total_moves,
          CASE 
            WHEN us.wins > 0 THEN ROUND(us.total_moves::DECIMAL / us.wins, 2)
            ELSE 0 
          END as efficiency
        FROM users u
        LEFT JOIN user_stats us ON u.id = us.user_id
        WHERE us.user_id IS NOT NULL
        ORDER BY us.wins DESC, efficiency ASC
        LIMIT 3
      `);

      // Get top players by efficiency (fewer moves per win is better)
      const efficiencyResult = await db.query(`
        SELECT 
          u.username,
          COALESCE(us.wins, 0) as wins,
          COALESCE(us.total_moves, 0) as total_moves,
          CASE 
            WHEN us.wins > 0 THEN ROUND(us.total_moves::DECIMAL / us.wins, 2)
            ELSE 0 
          END as efficiency
        FROM users u
        LEFT JOIN user_stats us ON u.id = us.user_id
        WHERE us.user_id IS NOT NULL AND us.wins > 0
        ORDER BY efficiency ASC, us.wins DESC
        LIMIT 3
      `);

      const mapRow = (row: any) => ({
        username: row.username,
        wins: parseInt(row.wins),
        total_moves: parseInt(row.total_moves),
        efficiency: parseFloat(row.efficiency)
      });

      return {
        topWins: winsResult.rows.map(mapRow),
        topEfficiency: efficiencyResult.rows.map(mapRow)
      };
    } catch (error) {
      console.error('Failed to fetch leaderboard:', error);
      throw new Error('Failed to fetch leaderboard');
    }
  }

  /**
   * Get stats for specific user
   */
  static async getUserStats(username: string): Promise<LeaderboardEntry | null> {
    try {
      const result = await db.query(`
        SELECT 
          u.username,
          COALESCE(us.wins, 0) as wins,
          COALESCE(us.total_moves, 0) as total_moves,
          CASE 
            WHEN us.wins > 0 THEN ROUND(us.total_moves::DECIMAL / us.wins, 2)
            ELSE 0 
          END as efficiency
        FROM users u
        LEFT JOIN user_stats us ON u.id = us.user_id
        WHERE u.username = $1
      `, [username]);

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      return {
        username: row.username,
        wins: parseInt(row.wins),
        total_moves: parseInt(row.total_moves),
        efficiency: parseFloat(row.efficiency)
      };
    } catch (error) {
      console.error('Failed to fetch user stats:', error);
      throw new Error('Failed to fetch user stats');
    }
  }

  /**
   * Health check for leaderboard service
   */
  static async healthCheck(): Promise<{ status: string; details: any }> {
    try {
      const result = await db.query('SELECT COUNT(*) as total_users FROM user_stats');
      const totalUsers = parseInt(result.rows[0].total_users);
      
      return {
        status: 'healthy',
        details: {
          totalUsers,
          timestamp: new Date().toISOString()
        }
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        details: {
          error: error instanceof Error ? error.message : 'Unknown error',
          timestamp: new Date().toISOString()
        }
      };
    }
  }
}