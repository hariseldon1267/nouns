import mongoose, { Document, Schema, Model } from "mongoose";

interface IGame extends Document {
    word: string;
    player: string;
}

const gameSchema: Schema = new Schema({
    word: { type: String, required: true },
    player: { type: String, required: true }
});

const Game: Model<IGame> = mongoose.model<IGame>("Game", gameSchema);

export default Game;
