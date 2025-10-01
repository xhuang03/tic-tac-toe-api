import request from 'supertest';
import { app } from '../app';
import db from '../database';
import { LeaderboardService } from '../leaderboard';
import { cleanupDatabase } from './test-utils';

describe('Leaderboard Tests', () => {
  // Clean up database connections after all tests
  afterAll(async () => {
    await db.end();
  });

  describe('LeaderboardService Direct Tests', () => {
    beforeEach(async () => {
      // Use robust database cleanup
      await cleanupDatabase();
    });

    it('should update winner stats correctly', async () => {
      // Create test user
      const userResult = await db.query(
        'INSERT INTO users (username) VALUES ($1) RETURNING id',
        ['testuser']
      );
      const userId = userResult.rows[0].id;

      // Update leaderboard
      await LeaderboardService.updateStats(userId, 5);

      // Check stats
      const stats = await db.query('SELECT * FROM user_stats WHERE user_id = $1', [userId]);
      expect(stats.rows[0].wins).toBe(1);
      expect(stats.rows[0].total_moves).toBe(5);
    });

    it('should update multiple wins for same user', async () => {
      // Create test user
      const userResult = await db.query(
        'INSERT INTO users (username) VALUES ($1) RETURNING id',
        ['testuser']
      );
      const userId = userResult.rows[0].id;

      // Update leaderboard multiple times
      await LeaderboardService.updateStats(userId, 5);
      await LeaderboardService.updateStats(userId, 3);
      await LeaderboardService.updateStats(userId, 4);

      // Check stats
      const stats = await db.query('SELECT * FROM user_stats WHERE user_id = $1', [userId]);
      expect(stats.rows[0].wins).toBe(3);
      expect(stats.rows[0].total_moves).toBe(12); // 5 + 3 + 4
    });

    it('should get leaderboard with correct ranking', async () => {
      // Create test users
      const user1 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user1']);
      const user2 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user2']);
      const user3 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user3']);

      // Add stats
      await LeaderboardService.updateStats(user1.rows[0].id, 5); // 1 win, 5 moves
      await LeaderboardService.updateStats(user1.rows[0].id, 3); // 2 wins, 8 moves
      await LeaderboardService.updateStats(user2.rows[0].id, 4); // 1 win, 4 moves
      await LeaderboardService.updateStats(user3.rows[0].id, 6); // 1 win, 6 moves

      // Get leaderboard
      const leaderboard = await LeaderboardService.getLeaderboard();

      // Check that we have both topWins and topEfficiency arrays
      expect(leaderboard.topWins).toHaveLength(3);
      expect(leaderboard.topEfficiency).toHaveLength(3);

      // Check topWins ranking (user1 should be first with 2 wins)
      expect(leaderboard.topWins[0].username).toBe('user1');
      expect(leaderboard.topWins[0].wins).toBe(2);
      expect(leaderboard.topWins[0].total_moves).toBe(8);
      expect(leaderboard.topWins[0].efficiency).toBe(4); // 8 moves / 2 wins = 4 moves per win

      // Check tie-breaking (user2 should be second with 1 win, 4 moves)
      expect(leaderboard.topWins[1].username).toBe('user2');
      expect(leaderboard.topWins[1].wins).toBe(1);
      expect(leaderboard.topWins[1].total_moves).toBe(4);
      expect(leaderboard.topWins[1].efficiency).toBe(4); // 4 moves / 1 win = 4 moves per win

      // Check third place (user3 should be third with 1 win, 6 moves)
      expect(leaderboard.topWins[2].username).toBe('user3');
      expect(leaderboard.topWins[2].wins).toBe(1);
      expect(leaderboard.topWins[2].total_moves).toBe(6);
      expect(leaderboard.topWins[2].efficiency).toBe(6); // 6 moves / 1 win = 6 moves per win
    });

    it('should get user stats correctly', async () => {
      // Create test user
      const userResult = await db.query(
        'INSERT INTO users (username) VALUES ($1) RETURNING id',
        ['testuser']
      );
      const userId = userResult.rows[0].id;

      // Add stats
      await LeaderboardService.updateStats(userId, 5);
      await LeaderboardService.updateStats(userId, 3);

      // Get user stats
      const userStats = await LeaderboardService.getUserStats('testuser');

      expect(userStats).not.toBeNull();
      expect(userStats!.username).toBe('testuser');
      expect(userStats!.wins).toBe(2);
      expect(userStats!.total_moves).toBe(8);
      expect(userStats!.efficiency).toBe(4); // 8 moves / 2 wins = 4 moves per win
    });

    it('should return null for non-existent user', async () => {
      const userStats = await LeaderboardService.getUserStats('nonexistent');
      expect(userStats).toBeNull();
    });

    it('should handle users with no stats', async () => {
      // Create user but don't add stats
      await db.query('INSERT INTO users (username) VALUES ($1)', ['nostats']);

      const leaderboard = await LeaderboardService.getLeaderboard();
      expect(leaderboard.topWins).toHaveLength(0); // Should not include users with no stats
      expect(leaderboard.topEfficiency).toHaveLength(0); // Should not include users with no stats
    });
  });

  describe('Leaderboard API Tests', () => {
    beforeEach(async () => {
      // Use robust database cleanup
      await cleanupDatabase();
    });

    it('should return leaderboard via API', async () => {
      // Create test users and stats
      const user1 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user1']);
      const user2 = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['user2']);

      await LeaderboardService.updateStats(user1.rows[0].id, 5);
      await LeaderboardService.updateStats(user2.rows[0].id, 4);

      const response = await request(app)
        .get('/api/leaderboard')
        .expect(200);

      expect(response.body.topWins).toHaveLength(2);
      expect(response.body.topEfficiency).toHaveLength(2);
      
      // Check that both users are in both leaderboards
      const winsUsernames = response.body.topWins.map((player: any) => player.username);
      const efficiencyUsernames = response.body.topEfficiency.map((player: any) => player.username);
      
      expect(winsUsernames).toContain('user1');
      expect(winsUsernames).toContain('user2');
      expect(efficiencyUsernames).toContain('user1');
      expect(efficiencyUsernames).toContain('user2');
      
      // Check that both have 1 win each in both rankings
      response.body.topWins.forEach((player: any) => {
        expect(player.wins).toBe(1);
        expect(player.total_moves).toBeGreaterThan(0);
        expect(player.efficiency).toBeGreaterThan(0);
      });
      
      response.body.topEfficiency.forEach((player: any) => {
        expect(player.wins).toBe(1);
        expect(player.total_moves).toBeGreaterThan(0);
        expect(player.efficiency).toBeGreaterThan(0);
      });
    });

    it('should return user stats via API', async () => {
      // Create test user and stats
      const user = await db.query('INSERT INTO users (username) VALUES ($1) RETURNING id', ['testuser']);
      await LeaderboardService.updateStats(user.rows[0].id, 5);

      const response = await request(app)
        .get('/api/leaderboard/testuser')
        .expect(200);

      expect(response.body.username).toBe('testuser');
      expect(response.body.wins).toBe(1);
      expect(response.body.total_moves).toBe(5);
      expect(response.body.efficiency).toBe(5);
    });

    it('should return 404 for non-existent user via API', async () => {
      const response = await request(app)
        .get('/api/leaderboard/nonexistent')
        .expect(404);

      expect(response.body.error).toBe('User not found');
    });
  });
});
