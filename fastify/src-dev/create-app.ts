import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import fastifyStatic from '@fastify/static';
import type { EnvConfig } from '#env.js';
import { getErrorMessage, getErrorStatusCode } from '#errors.js';
import clx_router from '#routes/clx/index.js';

export type PgQueryFn = (
  sql: string,
  params?: unknown[],
) => Promise<{ rows: unknown[] }> | { rows: unknown[] };

export type CreateAppOptions = {
  env: EnvConfig;
  /**
   * 注册或装饰 `pg`。生产传入 `setupDatabase`；测试装饰 mock query。
   * 本模块不导入 db，避免测试加载时因缺少 DATABASE_URL 直接 exit。
   */
  setupPg: (fastify: FastifyInstance) => Promise<void> | void;
  logger?: FastifyServerOptions['logger'];
};

/**
 * 组装与生产一致的路由 / 错误体 / 静态前缀，不 listen。
 */
export async function createApp(
  options: CreateAppOptions,
): Promise<FastifyInstance> {
  const fastify = Fastify({
    logger: options.logger ?? false,
  });

  await options.setupPg(fastify);

  fastify.decorate('env', options.env);

  // 须在 register 路由之前挂上，避免封装上下文仍走 Fastify 默认错误体
  fastify.setErrorHandler((err, _request, reply) => {
    const statusCode = getErrorStatusCode(err);
    const message = getErrorMessage(err);

    if (statusCode >= 500) {
      fastify.log.error(err);
    }

    return reply.status(statusCode).send({
      error: message,
    });
  });

  await fastify.register(fastifyStatic, {
    root: options.env.assets_path,
    prefix: '/clx/media/',
  });
  await fastify.register(clx_router, {
    prefix: '/clx',
  });

  return fastify;
}
