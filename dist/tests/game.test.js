"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const supertest_1 = __importDefault(require("supertest"));
const app_1 = require("../app");
const database_1 = __importDefault(require("../database"));
describe('Game API', () => {
    // Clean up database connections after all tests
    afterAll(async () => {
        await database_1.default.end();
    });
    describe('POST /api/games', () => {
        it('should create a new game', async () => {
            const response = await (0, supertest_1.default)(app_1.app)
                .post('/api/games')
                .send({ playerXUsername: 'testuser' })
                .expect(201);
            expect(response.body).toHaveProperty('game');
            expect(response.body.game).toHaveProperty('id');
            expect(response.body.game).toHaveProperty('status', 'active');
            expect(response.body.game).toHaveProperty('current_player', 'X');
        });
        it('should return 400 if playerXUsername is missing', async () => {
            const response = await (0, supertest_1.default)(app_1.app)
                .post('/api/games')
                .send({})
                .expect(400);
            expect(response.body).toHaveProperty('error', 'Player X username is required');
        });
    });
    describe('GET /api/games', () => {
        it('should return all games with player usernames', async () => {
            // First create a game
            await (0, supertest_1.default)(app_1.app)
                .post('/api/games')
                .send({ playerXUsername: 'testuser1' });
            // Then join the game
            const gameResponse = await (0, supertest_1.default)(app_1.app)
                .post('/api/games')
                .send({ playerXUsername: 'testuser2' });
            const gameId = gameResponse.body.game.id;
            await (0, supertest_1.default)(app_1.app)
                .post(`/api/games/${gameId}/join`)
                .send({ playerOUsername: 'testuser3' });
            // Now test the GET endpoint
            const response = await (0, supertest_1.default)(app_1.app)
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
            const gameResponse = await (0, supertest_1.default)(app_1.app)
                .post('/api/games')
                .send({ playerXUsername: 'player1' })
                .expect(201);
            const gameId = gameResponse.body.game.id;
            // Then join the game
            const joinResponse = await (0, supertest_1.default)(app_1.app)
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
            const gameResponse = await (0, supertest_1.default)(app_1.app)
                .post('/api/games')
                .send({ playerXUsername: 'player1' });
            const gameId = gameResponse.body.game.id;
            await (0, supertest_1.default)(app_1.app)
                .post(`/api/games/${gameId}/join`)
                .send({ playerOUsername: 'player2' });
            // Make a move
            const moveResponse = await (0, supertest_1.default)(app_1.app)
                .post(`/api/games/${gameId}/moves`)
                .send({ playerUsername: 'player1', position: 0 })
                .expect(200);
            expect(moveResponse.body).toHaveProperty('move');
            expect(moveResponse.body.message).toBe('Move made successfully');
        });
    });
});
