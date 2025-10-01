import request from 'supertest';
import { app } from '../app';
import db from '../database';
import { cleanupDatabase } from './test-utils';

describe('Move Endpoint Concurrency Tests', () => {
  let gameId: number;
  let playerXId: number;
  let playerOId: number;
  let playerXUsername: string;
  let playerOUsername: string;

  beforeEach(async () => {
    // Use robust database cleanup
    await cleanupDatabase();

    // Create test users
    const userXResult = await db.query(
      'INSERT INTO users (username) VALUES ($1) RETURNING id',
      ['playerX']
    );
    playerXId = userXResult.rows[0].id;
    playerXUsername = 'playerX';

    const userOResult = await db.query(
      'INSERT INTO users (username) VALUES ($1) RETURNING id',
      ['playerO']
    );
    playerOId = userOResult.rows[0].id;
    playerOUsername = 'playerO';

    // Create a test game
    const gameResult = await db.query(
      'INSERT INTO games (player_x_id, player_o_id, status, current_player) VALUES ($1, $2, $3, $4) RETURNING id',
      [playerXId, playerOId, 'active', 'X']
    );
    gameId = gameResult.rows[0].id;
  });

  afterEach(async () => {
    // Wait for any async operations to complete
    await new Promise(resolve => setTimeout(resolve, 100));
    // Use robust database cleanup
    await cleanupDatabase();
  });

  describe('Concurrent Move Validation', () => {
    it('should prevent multiple moves to the same position', async () => {
      const position = 0;
      
      // Make two concurrent requests to the same position
      const promises = [
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerXUsername, position }),
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerOUsername, position })
      ];

      const responses = await Promise.all(promises);
      
      // One should succeed, one should fail
      const successCount = responses.filter(r => r.status === 200).length;
      const failureCount = responses.filter(r => r.status === 400).length;
      
      expect(successCount).toBe(1);
      expect(failureCount).toBe(1);
      
      // Check that only one move was created
      const movesResult = await db.query(
        'SELECT * FROM moves WHERE game_id = $1 AND position = $2',
        [gameId, position]
      );
      expect(movesResult.rows.length).toBe(1);
    });

    it('should prevent out-of-turn moves with concurrent requests', async () => {
      // Make a valid first move
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerXUsername, position: 0 });

      // Now both players try to make a move (only O should be allowed)
      const promises = [
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerXUsername, position: 1 }), // X trying to move out of turn
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerOUsername, position: 2 }) // O's valid turn
      ];

      const responses = await Promise.all(promises);
      
      // Only O's move should succeed
      const xResponse = responses[0];
      const oResponse = responses[1];
      
      expect(xResponse.status).toBe(400);
      expect(xResponse.body.error).toBe('Not your turn');
      expect(oResponse.status).toBe(200);
    });

    it('should handle concurrent moves to different positions correctly', async () => {
      // Make a valid first move
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerXUsername, position: 0 });

      // Now both players try to make moves to different positions
      // Only O should be allowed to move
      const promises = [
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerXUsername, position: 1 }), // X trying to move out of turn
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerOUsername, position: 2 }) // O's valid turn
      ];

      const responses = await Promise.all(promises);
      
      // Only O's move should succeed
      const xResponse = responses[0];
      const oResponse = responses[1];
      
      expect(xResponse.status).toBe(400);
      expect(xResponse.body.error).toBe('Not your turn');
      expect(oResponse.status).toBe(200);
      
      // Verify only O's move was created
      const movesResult = await db.query(
        'SELECT * FROM moves WHERE game_id = $1 ORDER BY created_at',
        [gameId]
      );
      expect(movesResult.rows.length).toBe(2);
      expect(movesResult.rows[1].player_id).toBe(playerOId);
      expect(movesResult.rows[1].position).toBe(2);
    });

    it('should prevent moves on completed games', async () => {
      // Complete the game with a winning sequence
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerXUsername, position: 0 }); // X
      
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerOUsername, position: 3 }); // O
      
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerXUsername, position: 1 }); // X
      
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerOUsername, position: 4 }); // O
      
      const winningMove = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerXUsername, position: 2 }); // X wins
      
      expect(winningMove.status).toBe(200);
      expect(winningMove.body.gameStatus).toBe('completed');
      
      // Now try to make moves on the completed game
      const promises = [
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerXUsername, position: 5 }),
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: playerOUsername, position: 6 })
      ];

      const responses = await Promise.all(promises);
      
      // Both should fail because game is completed
      responses.forEach(response => {
        expect(response.status).toBe(400);
        expect(response.body.error).toBe('Game not found or not active');
      });
    });
  });

  describe('High Concurrency Scenarios', () => {
    it('should handle multiple concurrent move attempts', async () => {
      const position = 0;
      const concurrentRequests = 10;
      
      // Create multiple concurrent requests to the same position
      const promises = Array(concurrentRequests).fill(null).map((_, index) => 
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ 
            playerUsername: index % 2 === 0 ? playerXUsername : playerOUsername, 
            position 
          })
      );

      const responses = await Promise.all(promises);
      
      // Only one should succeed (the first one to acquire the lock)
      const successCount = responses.filter(r => r.status === 200).length;
      const failureCount = responses.filter(r => r.status === 400).length;
      
      expect(successCount).toBe(1);
      expect(failureCount).toBe(concurrentRequests - 1);
      
      // Verify only one move was created
      const movesResult = await db.query(
        'SELECT * FROM moves WHERE game_id = $1 AND position = $2',
        [gameId, position]
      );
      expect(movesResult.rows.length).toBe(1);
    });

    it('should maintain game state consistency under high concurrency', async () => {
      const concurrentMoves = 5;
      const positions = [0, 1, 2, 3, 4];
      
      // Make concurrent moves to different positions
      const promises = positions.map((position, index) => 
        request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ 
            playerUsername: index % 2 === 0 ? playerXUsername : playerOUsername, 
            position 
          })
      );

      const responses = await Promise.all(promises);
      
      // Count successful moves
      const successfulMoves = responses.filter(r => r.status === 200);
      const failedMoves = responses.filter(r => r.status === 400);
      
      // Should have some successful moves (valid turns) and some failures (invalid turns)
      expect(successfulMoves.length).toBeGreaterThan(0);
      expect(successfulMoves.length + failedMoves.length).toBe(concurrentMoves);
      
      // Verify game state is consistent
      const gameResult = await db.query(
        'SELECT * FROM games WHERE id = $1',
        [gameId]
      );
      expect(gameResult.rows.length).toBe(1);
      
      const game = gameResult.rows[0];
      expect(['active', 'completed']).toContain(game.status);
    });
  });

  describe('Transaction Rollback Scenarios', () => {
    it('should rollback transaction on validation failure', async () => {
      // Try to make a move with invalid position
      const response = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: playerXUsername, position: 10 }); // Invalid position
      
      expect(response.status).toBe(400);
      
      // Verify no moves were created
      const movesResult = await db.query(
        'SELECT * FROM moves WHERE game_id = $1',
        [gameId]
      );
      expect(movesResult.rows.length).toBe(0);
    });

    it('should rollback transaction on player validation failure', async () => {
      // Try to make a move with non-existent player
      const response = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'nonexistent', position: 0 });
      
      expect(response.status).toBe(400);
      
      // Verify no moves were created
      const movesResult = await db.query(
        'SELECT * FROM moves WHERE game_id = $1',
        [gameId]
      );
      expect(movesResult.rows.length).toBe(0);
    });
  });
});
