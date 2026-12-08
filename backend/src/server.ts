import { createApp } from './app';
import { config } from './config';
import { logger } from './utils/logger';

async function main() {
  try {
    const { app } = await createApp();
    const server = app.listen(config.port, config.host, () => {
      logger.info('AstraPath backend online', {
        http: config.port,
        ws: config.wsPort,
        env: config.nodeEnv,
      });
    });

    server.on('error', (err) => {
      logger.error('server error', { err: err.message });
    });

    const shutdown = () => {
      logger.info('shutting down...');
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 4000).unref();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    logger.error('fatal during startup', { err: (err as Error).message, stack: (err as Error).stack });
    process.exit(1);
  }
}

main();