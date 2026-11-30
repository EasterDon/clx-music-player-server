import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import music_router from './music.js';
import app_router from './app.js';
import health_router from '../health.js';

const router: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  await fastify.register(music_router, {
    prefix: '/music',
  });
  await fastify.register(app_router, {
    prefix: '/app',
  });
  await fastify.register(health_router);
};

export default router;
