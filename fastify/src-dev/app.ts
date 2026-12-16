import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { validateEnv } from '#env.js';
import { getErrorMessage, getErrorStatusCode } from '#errors.js';
import {
  buildFastifyLoggerConfig,
  closeProductionLogStream,
} from '#utils/logger.js';
import { setupDatabase } from './db/db.js';

import clx_router from '#routes/clx/index.js';

const env = validateEnv();

const fastify = Fastify({
  logger: buildFastifyLoggerConfig(),
});

await setupDatabase(fastify);

fastify.decorate('env', env);

// 须在 register 路由之前挂上，避免封装上下文仍走 Fastify 默认错误体
fastify.setErrorHandler((err, _request, reply) => {
  const statusCode = getErrorStatusCode(err);
  const message = getErrorMessage(err);

  if (statusCode >= 500) {
    fastify.log.error(err);
  }

  void reply.status(statusCode).send({
    error: message,
  });
});

await fastify.register(fastifyStatic, {
  root: env.assets_path,
  prefix: '/clx/media/',
});
await fastify.register(clx_router, {
  prefix: '/clx',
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
