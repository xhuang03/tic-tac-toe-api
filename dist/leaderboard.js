"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LeaderboardService = void 0;
const redis_1 = __importDefault(require("./redis"));
class LeaderboardService {
    // Update leaderboard when a game ends
    static async updateLeaderboard(winnerUsername, winMoves) {
        try {
            // Use atomic operations to prevent race conditions
            await redis_1.default.multi()
                .zIncrBy('leaderboard:wins', 1, winnerUsername)
                .zIncrBy('leaderboard:total_moves', winMoves, winnerUsername)
                .exec();
            // Recalculate efficiency atomically
            const [wins, totalMoves] = await redis_1.default.multi()
                .zScore('leaderboard:wins', winnerUsername)
                .zScore('leaderboard:total_moves', winnerUsername)
                .exec();
            // Handle potential null values and convert to numbers
            if (wins === null || totalMoves === null) {
                console.error('Failed to retrieve leaderboard data for user:', winnerUsername);
                return;
            }
            const winsNum = typeof wins === 'number' ? wins : parseFloat(String(wins));
            const totalMovesNum = typeof totalMoves === 'number' ? totalMoves : parseFloat(String(totalMoves));
            const efficiency = totalMovesNum / winsNum;
            // Update efficiency (lower is better, so we use negative score)
            await redis_1.default.zAdd('leaderboard:efficiency', {
                score: -efficiency,
                value: winnerUsername
            });
        }
        catch (error) {
            console.error('Error updating leaderboard:', error);
        }
    }
    // Get top 3 players
    static async getTopPlayers() {
        try {
            // Get top 3 by wins
            const topWins = await redis_1.default.zRangeWithScores('leaderboard:wins', 0, 2, { REV: true });
            // Get top 3 by efficiency
            const topEfficiency = await redis_1.default.zRangeWithScores('leaderboard:efficiency', 0, 2, { REV: true });
            return {
                topWins: Array.isArray(topWins) ? topWins.map((player) => ({
                    userId: player.value,
                    wins: player.score
                })) : [],
                topEfficiency: Array.isArray(topEfficiency) ? topEfficiency.map((player) => ({
                    userId: player.value,
                    efficiency: -player.score // Convert back to positive
                })) : []
            };
        }
        catch (error) {
            console.error('Error getting leaderboard:', error);
            return { topWins: [], topEfficiency: [] };
        }
    }
}
exports.LeaderboardService = LeaderboardService;
