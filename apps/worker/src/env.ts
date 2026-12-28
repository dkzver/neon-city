export interface Env {
  DB: D1Database;
  DISTRICT_ROOM: DurableObjectNamespace;
  TELEGRAM_BOT_TOKEN: string;
  SESSION_SECRET: string;
  APP_ORIGIN: string;
}