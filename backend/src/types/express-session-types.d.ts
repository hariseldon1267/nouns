import { Request } from 'express';


declare global {
  namespace Express {
    interface Request {
      user?: any;
      logout: (callback?: (err: any) => void) => void;
      isAuthenticated: () => boolean;
      session: any;
      sessionID: string;
    }
  }
}
