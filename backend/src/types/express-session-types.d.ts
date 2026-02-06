import { Document } from 'mongoose';

declare global {
  namespace Express {
    interface User extends Document {
      email: string;
      userName: string;
      password: string;
      wins: number;
      draws: number;
      losses: number;
      rating: number;
      role: "user" | "admin";
    }

    interface Request {
      user?: User;
      logout: (callback?: (err: any) => void) => void;
      isAuthenticated: () => boolean;
      session: any;
      sessionID: string;
    }
  }
}
