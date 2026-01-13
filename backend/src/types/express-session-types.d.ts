import { Document } from 'mongoose';

declare global {
  namespace Express {
    interface User extends Document {
      email: string;
      password: string;
      wins: number;
      draws: number;
      losses: number;
      rating: number;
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
