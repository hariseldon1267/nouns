"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const app = (0, express_1.default)();
const port = 4000;
app.use(express_1.default.json());
app.use((0, cors_1.default)({
    origin: 'http://localhost:3000',
    methods: ['GET', 'POST', 'OPTIONS'], // Include OPTIONS method
}));
app.options('/api/resetGrid', (req, res) => {
    res.sendStatus(200); // Respond with a successful status code for the OPTIONS request
});
app.post('/api/resetGrid', (req, res) => {
    // Define the starting word
    const startingWord = 'WORDY';
    // Generate the game grid with the starting word in the 3rd row
    const gameGrid = Array.from({ length: 5 }, () => Array(5).fill(''));
    gameGrid[2] = [...startingWord];
    // Send the updated game grid in the response
    res.json({ gameGrid });
});
app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
});
//# sourceMappingURL=server.js.map