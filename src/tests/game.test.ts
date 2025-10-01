import request from 'supertest';
import { app } from '../app';
import db from '../database';
import { checkWinner } from '../helper';
import { cleanupDatabase } from './test-utils';

describe('Game API', () => {
  // Clean up database connections after all tests
  afterAll(async () => {
    await db.end();
  });

  beforeEach(async () => {
    // Use robust database cleanup
    await cleanupDatabase();
  });

  describe('POST /api/games', () => {
    it('should create a new game', async () => {
      const response = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'testuser' })
        .expect(201);

      expect(response.body).toHaveProperty('game');
      expect(response.body.game).toHaveProperty('id');
      expect(response.body.game).toHaveProperty('status', 'active');
      expect(response.body.game).toHaveProperty('current_player', 'X');
    });

    it('should return 400 if playerXUsername is missing', async () => {
      const response = await request(app)
        .post('/api/games')
        .send({})
        .expect(400);

      expect(response.body).toHaveProperty('error', 'Player X username is required');
    });
  });

  describe('GET /api/games', () => {
    it('should return all games with player usernames', async () => {
      // First create a game
      await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'testuser1' });
  
      // Then join the game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'testuser2' });
  
      const gameId = gameResponse.body.game.id;
  
      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'testuser3' });
  
      // Now test the GET endpoint
      const response = await request(app)
        .get('/api/games')
        .expect(200);
  
      expect(response.body).toHaveProperty('games');
      expect(response.body).toHaveProperty('count');
      expect(Array.isArray(response.body.games)).toBe(true);
      expect(response.body.games.length).toBeGreaterThan(0);
      
      // Check that games have the expected properties
      const game = response.body.games[0];
      expect(game).toHaveProperty('id');
      expect(game).toHaveProperty('status');
      expect(game).toHaveProperty('current_player');
      expect(game).toHaveProperty('created_at');
      expect(game).toHaveProperty('player_x_username');
    });
  });

  describe('POST /api/games/:id/join', () => {
    it('should allow a second player to join', async () => {
      // First create a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' })
        .expect(201);

      const gameId = gameResponse.body.game.id;

      // Then join the game
      const joinResponse = await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' })
        .expect(200);

      expect(joinResponse.body).toHaveProperty('game');
      expect(joinResponse.body.message).toBe('Successfully joined game');
    });
  });

  describe('POST /api/games/:id/moves', () => {
    it('should allow a player to make a move', async () => {
      // Create and join a game first
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });

      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Make a move
      const moveResponse = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 })
        .expect(200);

      expect(moveResponse.body).toHaveProperty('move');
      expect(moveResponse.body.message).toBe('Move made successfully');
    });
  });

  describe('Game Logic - Win Detection', () => {
    it('should detect horizontal wins (row 1)', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Play winning sequence: X at positions 0, 1, 2 (top row)
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 3 }); // O

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 1 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 4 }); // O

      const winningMove = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 2 }); // X wins

      expect(winningMove.status).toBe(200);
      expect(winningMove.body.gameStatus).toBe('completed');
      expect(winningMove.body.winner).toBe('X');
    });

    it('should detect horizontal wins (row 2)', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Play winning sequence: O at positions 3, 4, 5 (middle row)
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 3 }); // O

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 1 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 4 }); // O

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 6 }); // X

      const winningMove = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 5 }); // O wins

      expect(winningMove.status).toBe(200);
      expect(winningMove.body.gameStatus).toBe('completed');
      expect(winningMove.body.winner).toBe('O');
    });

    it('should detect vertical wins (column 1)', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Play winning sequence: X at positions 0, 3, 6 (left column)
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 1 }); // O

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 3 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 2 }); // O

      const winningMove = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 6 }); // X wins

      expect(winningMove.status).toBe(200);
      expect(winningMove.body.gameStatus).toBe('completed');
      expect(winningMove.body.winner).toBe('X');
    });

    it('should detect diagonal wins (main diagonal)', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Play winning sequence: X at positions 0, 4, 8 (main diagonal)
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 1 }); // O

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 4 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 2 }); // O

      const winningMove = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 8 }); // X wins

      expect(winningMove.status).toBe(200);
      expect(winningMove.body.gameStatus).toBe('completed');
      expect(winningMove.body.winner).toBe('X');
    });

    it('should detect diagonal wins (anti-diagonal)', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Play winning sequence: O at positions 2, 4, 6 (anti-diagonal)
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 2 }); // O

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 1 }); // X

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 4 }); // O

      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 3 }); // X

      const winningMove = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 6 }); // O wins

      expect(winningMove.status).toBe(200);
      expect(winningMove.body.gameStatus).toBe('completed');
      expect(winningMove.body.winner).toBe('O');
    });
  });

  describe('Game Logic - Draw Detection', () => {
    it('should detect draws (9 moves with no winner)', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Play a draw scenario (no winning combination)
      // This creates a board like:
      // X X O
      // O O X
      // X O X
      const moves = [
        { player: 'player1', position: 0 }, // X
        { player: 'player2', position: 2 }, // O
        { player: 'player1', position: 1 }, // X
        { player: 'player2', position: 3 }, // O
        { player: 'player1', position: 5 }, // X
        { player: 'player2', position: 4 }, // O
        { player: 'player1', position: 6 }, // X
        { player: 'player2', position: 7 }, // O
        { player: 'player1', position: 8 }, // X (final move)
      ];

      for (const move of moves) {
        await request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: move.player, position: move.position });
      }

      // Check that the game is completed as a draw
      const gameResult = await db.query('SELECT * FROM games WHERE id = $1', [gameId]);
      expect(gameResult.rows[0].status).toBe('completed');
      expect(gameResult.rows[0].winner).toBeNull(); // No winner in a draw
    });
  });

  describe('Game Logic - Helper Function Tests', () => {
    it('should detect horizontal wins in helper function', () => {
      const moves = [
        { position: 0, player_id: 1 }, // X
        { position: 1, player_id: 1 }, // X
        { position: 2, player_id: 1 }, // X wins
      ];
      
      const winner = checkWinner(moves);
      expect(winner).toBe(1);
    });

    it('should detect vertical wins in helper function', () => {
      const moves = [
        { position: 0, player_id: 2 }, // O
        { position: 3, player_id: 2 }, // O
        { position: 6, player_id: 2 }, // O wins
      ];
      
      const winner = checkWinner(moves);
      expect(winner).toBe(2);
    });

    it('should detect diagonal wins in helper function', () => {
      const moves = [
        { position: 0, player_id: 1 }, // X
        { position: 4, player_id: 1 }, // X
        { position: 8, player_id: 1 }, // X wins
      ];
      
      const winner = checkWinner(moves);
      expect(winner).toBe(1);
    });

    it('should return null when no winner in helper function', () => {
      const moves = [
        { position: 0, player_id: 1 }, // X
        { position: 1, player_id: 2 }, // O
        { position: 2, player_id: 1 }, // X
      ];
      
      const winner = checkWinner(moves);
      expect(winner).toBeNull();
    });
  });

  describe('Edge Cases and Error Handling', () => {
    it('should prevent joining already full games', async () => {
      // Create a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      // Join the game
      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Try to join again (should fail)
      const response = await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player3' })
        .expect(400);

      expect(response.body.error).toBe('Game not found or already has two players');
    });

    it('should prevent moves on non-existent games', async () => {
      const response = await request(app)
        .post('/api/games/99999/moves')
        .send({ playerUsername: 'player1', position: 0 })
        .expect(400);

      expect(response.body.error).toBe('Game not found or not active');
    });

    it('should prevent moves with invalid positions', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Try invalid positions
      const invalidPositions = [-1, 9, 10, 100];
      
      for (const position of invalidPositions) {
        const response = await request(app)
          .post(`/api/games/${gameId}/moves`)
          .send({ playerUsername: 'player1', position })
          .expect(400);

        expect(response.body.error).toBe('Position must be between 0 and 8');
      }
    });

    it('should prevent moves with missing data', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Test missing playerUsername
      const response1 = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ position: 0 })
        .expect(400);

      expect(response1.body.error).toBe('Player username and position are required');

      // Test missing position
      const response2 = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1' })
        .expect(400);

      expect(response2.body.error).toBe('Player username and position are required');
    });

    it('should prevent moves by non-existent players', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Try to move with non-existent player
      const response = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'nonexistent', position: 0 })
        .expect(400);

      expect(response.body.error).toBe('Player not found');
    });

    it('should prevent moves by players not in the game', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Create another user not in this game
      await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player3' });

      // Try to move with player not in this game
      const response = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player3', position: 0 })
        .expect(400);

      expect(response.body.error).toBe('Player is not part of this game');
    });

    it('should prevent moves to already occupied positions', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // Make first move
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 });

      // Try to move to same position
      const response = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player2', position: 0 })
        .expect(400);

      expect(response.body.error).toBe('Position already taken');
    });

    it('should prevent moves out of turn', async () => {
      // Create and join a game
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });
      const gameId = gameResponse.body.game.id;

      await request(app)
        .post(`/api/games/${gameId}/join`)
        .send({ playerOUsername: 'player2' });

      // X makes first move
      await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 });

      // X tries to move again (should fail)
      const response = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 1 })
        .expect(400);

      expect(response.body.error).toBe('Not your turn');
    });

    it('should prevent moves before second player joins the game', async () => {
      // Create a game with only player X (no second player joined yet)
      const gameResponse = await request(app)
        .post('/api/games')
        .send({ playerXUsername: 'player1' });

      const gameId = gameResponse.body.game.id;

      // Try to make a move before player O joins
      const response = await request(app)
        .post(`/api/games/${gameId}/moves`)
        .send({ playerUsername: 'player1', position: 0 })
        .expect(400);

      expect(response.body.error).toBe('Cannot make moves until both players have joined the game');
    });
  });
});