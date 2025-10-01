"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkWinner = checkWinner;
// Helper function to check for a winner
function checkWinner(moves) {
    const board = new Array(9).fill(null);
    // Fill the board with moves
    moves.forEach(move => {
        board[move.position] = move.player_id;
    });
    // Check all winning combinations
    const winningCombinations = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8], // Rows
        [0, 3, 6], [1, 4, 7], [2, 5, 8], // Columns
        [0, 4, 8], [2, 4, 6] // Diagonals
    ];
    for (const combination of winningCombinations) {
        const [a, b, c] = combination;
        if (board[a] && board[a] === board[b] && board[a] === board[c]) {
            return board[a]; // Return the winning player ID
        }
    }
    return null; // No winner yet
}
