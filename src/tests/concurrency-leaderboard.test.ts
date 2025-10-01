import request from 'supertest';
import { app } from '../app';
import db from '../database';
import { LeaderboardService } from '../leaderboard';
import { cleanupDatabase } from './test-utils';

describe('Leaderboard Concurrency Tests', () => {
  afterAll(async () => {
    await db.end();
  });

  beforeEach(async () => {
    // Use robust database cleanup
    await cleanupDatabase();
  });

  it('should handle concurrent leaderboard updates for same user', async () => {
    // Create a test user
    const userResult = await db.query(
      'INSERT INTO users (username) VALUES ($1) RETURNING id',
      ['concurrent_user']
    );
    const userId = userResult.rows[0].id;

    // Simulate multiple games ending simultaneously for the same user
    const promises = [
      LeaderboardService.updateStats(userId, 5), // Game 1: 5 moves
      LeaderboardService.updateStats(userId, 3), // Game 2: 3 moves  
      LeaderboardService.updateStats(userId, 4), // Game 3: 4 moves
      LeaderboardService.updateStats(userId, 6), // Game 4: 6 moves
    ];

    // Execute all updates simultaneously
    await Promise.all(promises);

    // Check that all wins were recorded correctly
    const stats = await db.query('SELECT * FROM user_stats WHERE user_id = $1', [userId]);
    expect(stats.rows[0].wins).toBe(4); // Should have 4 wins
    expect(stats.rows[0].total_moves).toBe(18); // Should have 5+3+4+6 = 18 moves
  });

  it('should handle concurrent leaderboard updates for different users', async () => {
    // Create test users
    const user1 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user1']);
    const user2 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user2']);
    const user3 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user3']);

    // Simulate multiple games ending simultaneously for different users
    const promises = [
      LeaderboardService.updateStats(user1.rows[0].id, 5), // User1 wins
      LeaderboardService.updateStats(user2.rows[0].id, 3), // User2 wins
      LeaderboardService.updateStats(user3.rows[0].id, 4), // User3 wins
    ];

    // Execute all updates simultaneously
    await Promise.all(promises);

    // Check that all users have correct stats
    const stats = await db.query('SELECT * FROM user_stats ORDER BY user_id');
    expect(stats.rows).toHaveLength(3);
    expect(stats.rows[0].wins).toBe(1);
    expect(stats.rows[1].wins).toBe(1);
    expect(stats.rows[2].wins).toBe(1);
  });

  it('should handle mixed concurrent updates (same user + different users)', async () => {
    // Create test users
    const user1 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user1']);
    const user2 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user2']);

    // Simulate mixed scenario: user1 wins twice, user2 wins once
    const promises = [
      LeaderboardService.updateStats(user1.rows[0].id, 5), // User1 wins game 1
      LeaderboardService.updateStats(user1.rows[0].id, 3), // User1 wins game 2
      LeaderboardService.updateStats(user2.rows[0].id, 4), // User2 wins game 3
    ];

    // Execute all updates simultaneously
    await Promise.all(promises);

    // Check that all users have correct stats
    const stats = await db.query('SELECT * FROM user_stats ORDER BY user_id');
    expect(stats.rows).toHaveLength(2);
    
    // User1 should have 2 wins, 8 total moves
    expect(stats.rows[0].wins).toBe(2);
    expect(stats.rows[0].total_moves).toBe(8);
    
    // User2 should have 1 win, 4 total moves
    expect(stats.rows[1].wins).toBe(1);
    expect(stats.rows[1].total_moves).toBe(4);
  });
});
