"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.app = void 0;
const express_1 = __importDefault(require("express"));
const database_1 = __importDefault(require("./database"));
const helper_1 = require("./helper");
const leaderboard_1 = require("./leaderboard");
const app = (0, express_1.default)();
exports.app = app;
const PORT = process.env.PORT || 3000;
// Middleware to parse JSON
app.use(express_1.default.json());
// Create a new game
app.post('/api/games', async (req, res) => {
    try {
        const { playerXUsername } = req.body;
        if (!playerXUsername) {
            return res.status(400).json({ error: 'Player X username is required' });
        }
        // Create or get the user
        const userResult = await database_1.default.query('INSERT INTO users (username) VALUES ($1) ON CONFLICT (username) DO NOTHING RETURNING id', [playerXUsername]);
        const userId = userResult.rows[0]?.id ||
            (await database_1.default.query('SELECT id FROM users WHERE username = $1', [playerXUsername])).rows[0].id;
        // Create the game
        const gameResult = await database_1.default.query('INSERT INTO games (player_x_id, status) VALUES ($1, $2) RETURNING id, status, current_player, created_at', [userId, 'active']);
        res.status(201).json({
            game: gameResult.rows[0],
            message: 'Game created successfully'
        });
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to create game' });
    }
});
// Get all games
app.get('/api/games', async (req, res) => {
    try {
        const result = await database_1.default.query(`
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
    }
    catch (error) {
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
        const userResult = await database_1.default.query('INSERT INTO users (username) VALUES ($1) ON CONFLICT (username) DO NOTHING RETURNING id', [playerOUsername]);
        const userId = userResult.rows[0]?.id ||
            (await database_1.default.query('SELECT id FROM users WHERE username = $1', [playerOUsername])).rows[0].id;
        // Update the game to add player O
        const gameResult = await database_1.default.query('UPDATE games SET player_o_id = $1 WHERE id = $2 AND player_o_id IS NULL RETURNING id, status, current_player', [userId, gameId]);
        if (gameResult.rows.length === 0) {
            return res.status(400).json({ error: 'Game not found or already has two players' });
        }
        res.json({
            game: gameResult.rows[0],
            message: 'Successfully joined game'
        });
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to join game' });
    }
});
// Make a move
app.post('/api/games/:id/moves', async (req, res) => {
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
        // Get the game and validate it's active
        const gameResult = await database_1.default.query('SELECT * FROM games WHERE id = $1 AND status = $2', [gameId, 'active']);
        if (gameResult.rows.length === 0) {
            return res.status(400).json({ error: 'Game not found or not active' });
        }
        const game = gameResult.rows[0];
        // Get the player ID for the username making the move
        const playerResult = await database_1.default.query('SELECT id FROM users WHERE username = $1', [playerUsername]);
        if (playerResult.rows.length === 0) {
            return res.status(400).json({ error: 'Player not found' });
        }
        const playerId = playerResult.rows[0].id;
        // Validate that the player is part of this game and it's their turn
        const isPlayerX = game.player_x_id === playerId;
        const isPlayerO = game.player_o_id === playerId;
        if (!isPlayerX && !isPlayerO) {
            return res.status(400).json({ error: 'Player is not part of this game' });
        }
        // Check if it's the player's turn
        const expectedPlayer = game.current_player;
        const isPlayerTurn = (expectedPlayer === 'X' && isPlayerX) || (expectedPlayer === 'O' && isPlayerO);
        if (!isPlayerTurn) {
            return res.status(400).json({ error: 'Not your turn' });
        }
        // Check if position is already taken
        const existingMove = await database_1.default.query('SELECT id FROM moves WHERE game_id = $1 AND position = $2', [gameId, position]);
        if (existingMove.rows.length > 0) {
            return res.status(400).json({ error: 'Position already taken' });
        }
        // Create the move
        const moveResult = await database_1.default.query('INSERT INTO moves (game_id, player_id, position) VALUES ($1, $2, $3) RETURNING id, position, created_at', [gameId, playerId, position]);
        // After creating the move, check for draw or winner
        const allMoves = await database_1.default.query('SELECT position, player_id FROM moves WHERE game_id = $1 ORDER BY created_at', [gameId]);
        if (allMoves.rows.length === 9) {
            await database_1.default.query('UPDATE games SET status = $1 WHERE id = $2', ['completed', gameId]);
            res.json({
                move: moveResult.rows[0],
                message: 'Move made successfully',
                gameStatus: 'completed',
                winner: 'draw'
            });
            return;
        }
        const winnerId = (0, helper_1.checkWinner)(allMoves.rows);
        if (winnerId) {
            // Update game status to completed and set winner
            const winner = winnerId === game.player_x_id ? 'X' : 'O';
            await database_1.default.query('UPDATE games SET status = $1, winner = $2 WHERE id = $3', ['completed', winner, gameId]);
            leaderboard_1.LeaderboardService.updateLeaderboard(playerUsername, allMoves.rows.length)
                .catch(error => console.error('Leaderboard update failed:', error));
            res.json({
                move: moveResult.rows[0],
                message: 'Move made successfully',
                gameStatus: 'completed',
                winner: winner
            });
        }
        else {
            // Update current player for next turn
            const nextPlayer = game.current_player === 'X' ? 'O' : 'X';
            await database_1.default.query('UPDATE games SET current_player = $1 WHERE id = $2', [nextPlayer, gameId]);
            res.json({
                move: moveResult.rows[0],
                message: 'Move made successfully',
                gameStatus: 'active',
                currentPlayer: nextPlayer
            });
        }
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to make move' });
    }
});
// Get leaderboard endpoint
app.get('/api/leaderboard', async (req, res) => {
    try {
        // Call static method directly
        const leaderboard = await leaderboard_1.LeaderboardService.getTopPlayers();
        res.json(leaderboard);
    }
    catch (error) {
        res.status(500).json({ error: 'Failed to fetch leaderboard' });
    }
});
// Test database connection
app.get('/health', async (req, res) => {
    try {
        const result = await database_1.default.query('SELECT NOW()');
        res.json({
            status: 'OK',
            message: 'Tic Tac Toe API is running!',
            database: 'Connected',
            timestamp: result.rows[0].now
        });
    }
    catch (error) {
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
