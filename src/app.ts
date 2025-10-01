import express from 'express';
import db from './database';
import { checkWinner } from './helper';
import { LeaderboardService } from './leaderboard';

const app = express();
const PORT = process.env.PORT || 3000;

export { app };

// Middleware to parse JSON
app.use(express.json());

// Create a new game
app.post('/api/games', async (req, res) => {
    try {
      const { playerXUsername } = req.body;
      
      if (!playerXUsername) {
        return res.status(400).json({ error: 'Player X username is required' });
      }
  
      // Create or get the user
      const userResult = await db.query(
        'INSERT INTO users (username) VALUES ($1) ON CONFLICT (username) DO NOTHING RETURNING id',
        [playerXUsername]
      );
      
      const userId = userResult.rows[0]?.id || 
        (await db.query('SELECT id FROM users WHERE username = $1', [playerXUsername])).rows[0].id;
  
      // Create the game
      const gameResult = await db.query(
        'INSERT INTO games (player_x_id, status) VALUES ($1, $2) RETURNING id, status, current_player, created_at',
        [userId, 'active']
      );
  
      res.status(201).json({
        game: gameResult.rows[0],
        message: 'Game created successfully'
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to create game' });
    }
});

// Get all games
app.get('/api/games', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT 
        g.id, 
        g.status, 
        g.current_player, 
        g.created_at,
        ux.username as player_x_username,
        uo.username as player_o_username
      FROM games g
      LEFT JOIN users ux ON g.player_x_id = ux.id
      LEFT JOIN users uo ON g.player_o_id = uo.id
      ORDER BY g.created_at DESC
    `);

    res.json({
      games: result.rows,
      count: result.rows.length
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch games' });
  }
});

// Join a game as player O
app.post('/api/games/:id/join', async (req, res) => {
    try {
      const gameId = req.params.id;
      const { playerOUsername } = req.body;
      
      if (!playerOUsername) {
        return res.status(400).json({ error: 'Player O username is required' });
      }
  
      // Create or get the user
      const userResult = await db.query(
        'INSERT INTO users (username) VALUES ($1) ON CONFLICT (username) DO NOTHING RETURNING id',
        [playerOUsername]
      );
      
      const userId = userResult.rows[0]?.id || 
        (await db.query('SELECT id FROM users WHERE username = $1', [playerOUsername])).rows[0].id;
  
      // Update the game to add player O
      const gameResult = await db.query(
        'UPDATE games SET player_o_id = $1 WHERE id = $2 AND player_o_id IS NULL RETURNING id, status, current_player',
        [userId, gameId]
      );
  
      if (gameResult.rows.length === 0) {
        return res.status(400).json({ error: 'Game not found or already has two players' });
      }
  
      res.json({
        game: gameResult.rows[0],
        message: 'Successfully joined game'
      });
    } catch (error) {
      res.status(500).json({ error: 'Failed to join game' });
    }
});

// Make a move
app.post('/api/games/:id/moves', async (req, res) => {
    const client = await db.getClient();
    
    try {
      const gameId = req.params.id;
      const { playerUsername, position } = req.body;
      
      if (!playerUsername || position === undefined) {
        return res.status(400).json({ error: 'Player username and position are required' });
      }
  
      // Validate position (0-8 for 3x3 grid)
      if (position < 0 || position > 8) {
        return res.status(400).json({ error: 'Position must be between 0 and 8' });
      }
  
      // Start transaction with row locking
      await client.query('BEGIN');
      
      // Lock the game row to prevent concurrent modifications
      const gameResult = await client.query(
        'SELECT * FROM games WHERE id = $1 AND status = $2 FOR UPDATE',
        [gameId, 'active']
      );
  
      if (gameResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Game not found or not active' });
      }
  
      const game = gameResult.rows[0];
  
      // Get the player ID for the username making the move
      const playerResult = await client.query(
        'SELECT id FROM users WHERE username = $1',
        [playerUsername]
      );
  
      if (playerResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Player not found' });
      }
  
      const playerId = playerResult.rows[0].id;
  
      // Validate that the player is part of this game and it's their turn
      const isPlayerX = game.player_x_id === playerId;
      const isPlayerO = game.player_o_id === playerId;
      
      if (!isPlayerX && !isPlayerO) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Player is not part of this game' });
      }

      // Ensure both players have joined the game before allowing moves
      if (!game.player_o_id) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Cannot make moves until both players have joined the game' });
      }
  
      // Check if it's the player's turn
      const expectedPlayer = game.current_player;
      const isPlayerTurn = (expectedPlayer === 'X' && isPlayerX) || (expectedPlayer === 'O' && isPlayerO);
      
      if (!isPlayerTurn) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Not your turn' });
      }
  
      // Check if position is already taken (within the transaction)
      const existingMove = await client.query(
        'SELECT id FROM moves WHERE game_id = $1 AND position = $2',
        [gameId, position]
      );
  
      if (existingMove.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Position already taken' });
      }
  
      // Create the move
      const moveResult = await client.query(
        'INSERT INTO moves (game_id, player_id, position) VALUES ($1, $2, $3) RETURNING id, position, created_at',
        [gameId, playerId, position]
      );

      // After creating the move, check for draw or winner
      const allMoves = await client.query(
          'SELECT position, player_id FROM moves WHERE game_id = $1 ORDER BY created_at',
          [gameId]
      );

      if (allMoves.rows.length === 9) {
        // Game is a draw
        await client.query(
          'UPDATE games SET status = $1 WHERE id = $2',
          ['completed', gameId]
        );
        
        await client.query('COMMIT');
        
        res.json({
          move: moveResult.rows[0],
          message: 'Move made successfully',
          gameStatus: 'completed',
          winner: 'draw'
        });
        return;
      }

      const winnerId = checkWinner(allMoves.rows);

      if (winnerId) {
        // Update game status to completed and set winner
        const winner = winnerId === game.player_x_id ? 'X' : 'O';
        await client.query(
          'UPDATE games SET status = $1, winner = $2 WHERE id = $3',
          ['completed', winner, gameId]
        );
        
        await client.query('COMMIT');
        
        // Update leaderboard (asynchronously, don't block game completion)
        const winnerUserId = winner === 'X' ? game.player_x_id : game.player_o_id;
        const moveCount = allMoves.rows.length;
        
        LeaderboardService.updateStats(winnerUserId, moveCount)
          .catch(error => {
            console.error('Leaderboard update failed:', error);
            // Don't throw - game completion should succeed even if leaderboard fails
          });
        
        res.json({
          move: moveResult.rows[0],
          message: 'Move made successfully',
          gameStatus: 'completed',
          winner: winner
        });
      } else {
        // Update current player for next turn
        const nextPlayer = game.current_player === 'X' ? 'O' : 'X';
        await client.query(
          'UPDATE games SET current_player = $1 WHERE id = $2',
          [nextPlayer, gameId]
        );
        
        await client.query('COMMIT');
        
        res.json({
          move: moveResult.rows[0],
          message: 'Move made successfully',
          gameStatus: 'active',
          currentPlayer: nextPlayer
        });
      }
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Move failed:', error);
      res.status(500).json({ error: 'Failed to make move' });
    } finally {
      client.release();
    }
});

// Get leaderboard
app.get('/api/leaderboard', async (req, res) => {
  try {
    const leaderboard = await LeaderboardService.getLeaderboard();
    res.json(leaderboard);
  } catch (error) {
    console.error('Failed to fetch leaderboard:', error);
    res.status(500).json({ error: 'Failed to fetch leaderboard' });
  }
});

// Get user stats
app.get('/api/leaderboard/:username', async (req, res) => {
  try {
    const { username } = req.params;
    const userStats = await LeaderboardService.getUserStats(username);
    
    if (!userStats) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json(userStats);
  } catch (error) {
    console.error('Failed to fetch user stats:', error);
    res.status(500).json({ error: 'Failed to fetch user stats' });
  }
});

// Leaderboard health check
app.get('/api/leaderboard/health', async (req, res) => {
  try {
    const health = await LeaderboardService.healthCheck();
    res.json(health);
  } catch (error) {
    res.status(500).json({ 
      status: 'unhealthy', 
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Test database connection
app.get('/health', async (req, res) => {
    try {
      const result = await db.query('SELECT NOW()');
      res.json({ 
        status: 'OK', 
        message: 'Tic Tac Toe API is running!',
        database: 'Connected',
        timestamp: result.rows[0].now
      });
    } catch (error) {
      res.status(500).json({ 
        status: 'Error', 
        message: 'Database connection failed',
        error: error
      });
    }
});

// Only start the server if this file is run directly (not imported)
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}