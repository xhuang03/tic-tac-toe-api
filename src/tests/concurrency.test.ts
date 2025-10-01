import request from 'supertest';
import { app } from '../app';

describe('Concurrency Tests', () => {
  describe('Multiple games ending simultaneously', () => {
    it('should handle multiple games ending at the same time', async () => {
      // Create multiple games
      const game1 = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'concurrent1' });
      
      const game2 = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'concurrent2' });
      
      const game3 = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'concurrent3' });
      
      // Join all games
      await request(app)
        .post(`/api/games/${game1.body.game.id}/join`)
        .send({ playerOUsername: 'concurrent1_opponent' });
      
      await request(app)
        .post(`/api/games/${game2.body.game.id}/join`)
        .send({ playerOUsername: 'concurrent2_opponent' });
      
      await request(app)
        .post(`/api/games/${game3.body.game.id}/join`)
        .send({ playerOUsername: 'concurrent3_opponent' });
      
      // Play all games to completion simultaneously (but respecting turn order within each game)
      const playGame1 = async () => {
        await request(app).post(`/api/games/${game1.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent1', position: 0 });
        await request(app).post(`/api/games/${game1.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent1_opponent', position: 3 });
        await request(app).post(`/api/games/${game1.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent1', position: 1 });
        await request(app).post(`/api/games/${game1.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent1_opponent', position: 4 });
        return await request(app).post(`/api/games/${game1.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent1', position: 2 });
      };
      
      const playGame2 = async () => {
        await request(app).post(`/api/games/${game2.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent2', position: 0 });
        await request(app).post(`/api/games/${game2.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent2_opponent', position: 3 });
        await request(app).post(`/api/games/${game2.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent2', position: 1 });
        await request(app).post(`/api/games/${game2.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent2_opponent', position: 4 });
        return await request(app).post(`/api/games/${game2.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent2', position: 2 });
      };
      
      const playGame3 = async () => {
        await request(app).post(`/api/games/${game3.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent3', position: 0 });
        await request(app).post(`/api/games/${game3.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent3_opponent', position: 3 });
        await request(app).post(`/api/games/${game3.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent3', position: 1 });
        await request(app).post(`/api/games/${game3.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent3_opponent', position: 4 });
        return await request(app).post(`/api/games/${game3.body.game.id}/moves`)
          .send({ playerUsername: 'concurrent3', position: 2 });
      };
      
      // Execute all games concurrently (each game plays in proper turn order)
      const [game1Result, game2Result, game3Result] = await Promise.all([
        playGame1(),
        playGame2(),
        playGame3()
      ]);
      
      // Check that all games completed successfully
      const results = [game1Result, game2Result, game3Result];
      
      // All games should complete successfully
      results.forEach(result => {
        expect(result.status).toBe(200);
      });
      
      // Wait for leaderboard updates to complete
      // Use a more reliable approach than fixed timeout
      let attempts = 0;
      const maxAttempts = 10;
      while (attempts < maxAttempts) {
        const leaderboard = await request(app)
          .get('/api/leaderboard')
          .expect(200);
        
        if (leaderboard.body.topWins.length >= 3) {
          break;
        }
        
        await new Promise(resolve => setTimeout(resolve, 100));
        attempts++;
      }
      
      // Check leaderboard
      const leaderboard = await request(app)
        .get('/api/leaderboard')
        .expect(200);
      
      // All three players should be in both leaderboards
      expect(leaderboard.body.topWins).toHaveLength(3);
      expect(leaderboard.body.topEfficiency).toHaveLength(3);
      
      // Check that all three players are present in both rankings
      const winsUsernames = leaderboard.body.topWins.map((entry: any) => entry.username);
      const efficiencyUsernames = leaderboard.body.topEfficiency.map((entry: any) => entry.username);
      
      expect(winsUsernames).toContain('concurrent1');
      expect(winsUsernames).toContain('concurrent2');
      expect(winsUsernames).toContain('concurrent3');
      
      expect(efficiencyUsernames).toContain('concurrent1');
      expect(efficiencyUsernames).toContain('concurrent2');
      expect(efficiencyUsernames).toContain('concurrent3');
    });
  });
});