import { validateEnv } from '#env.js';
import {
  buildFastifyLoggerConfig,
  closeProductionLogStream,
} from '#utils/logger.js';
import { setupDatabase } from './db/db.js';
import { createApp } from './create-app.js';

const env = validateEnv();

const fastify = await createApp({
  env,
  setupPg: setupDatabase,
  logger: buildFastifyLoggerConfig(),
});

const start = async () => {
  try {
    await fastify.listen({
      port: Number(process.env.PORT) || 3000,
      host: '0.0.0.0',
    });
    fastify.log.info(`服务已启动，静态目录: ${env.assets_path}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

const shutdown = async (signal: string) => {
  fastify.log.info(`收到 ${signal}，正在关闭服务…`);
  closeProductionLogStream();
  await fastify.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

start();
