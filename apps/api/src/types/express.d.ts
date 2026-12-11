import 'express-session';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    userName?: string;
  }
}

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
  }
}
