import type {
  FastifyInstance,
  FastifyPluginAsync,
  FastifyRequest,
} from 'fastify';
import {
  getLyrics,
  getNotation,
  listMusic,
} from '#services/music.js';

type MusicListQuery = {
  page?: string;
  page_size?: string;
  q?: string;
};

function parseOptionalInt(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

const router: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.get<{ Querystring: MusicListQuery }>(
    '/',
    async (request: FastifyRequest<{ Querystring: MusicListQuery }>) => {
      const page = parseOptionalInt(request.query.page);
      const page_size = parseOptionalInt(request.query.page_size);
      const pageData = await listMusic(fastify, {
        page,
        page_size,
        q: request.query.q,
      });
      return { data: pageData, message: '歌曲列表获取成功' };
    },
  );

  fastify.get<{ Params: { id: string } }>(
    '/:id/notation',
    async (request: FastifyRequest<{ Params: { id: string } }>) => {
      const notes = await getNotation(fastify, request.params.id);
      return { data: notes, message: '字母谱获取成功' };
    },
  );

  fastify.get<{ Params: { id: string } }>(
    '/:id/lyrics',
    async (request: FastifyRequest<{ Params: { id: string } }>) => {
      const lyrics = await getLyrics(
        fastify.env.assets_path,
        request.params.id,
      );
      return { data: lyrics, message: '歌词获取成功' };
    },
  );
};

export default router;
