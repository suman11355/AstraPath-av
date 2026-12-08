import 'dotenv/config';

export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '4000', 10),
  host: process.env.HOST ?? '0.0.0.0',
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  wsPort: parseInt(process.env.WS_PORT ?? '4001', 10),
  pg: {
    enabled: (process.env.PG_ENABLED ?? 'false') === 'true',
    host: process.env.PG_HOST ?? 'localhost',
    port: parseInt(process.env.PG_PORT ?? '5432', 10),
    user: process.env.PG_USER ?? 'postgres',
    password: process.env.PG_PASSWORD ?? 'postgres',
    database: process.env.PG_DATABASE ?? 'adaptive_av',
  },
  sim: {
    tickMs: parseInt(process.env.SIM_TICK_MS ?? '16', 10),
  },
  version: '1.0.0',
};

export type AppConfig = typeof config;