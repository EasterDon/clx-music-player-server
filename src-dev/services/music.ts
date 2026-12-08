import { readFile } from 'fs/promises';
import path from 'path';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '#errors.js';
import { parseSongId } from '#utils/song-id.js';

export type MusicItem = {
  id: number;
  name: string;
  author: string;
  mp3_url: string;
  cover_url: string;
};

export type MusicListPage = {
  items: MusicItem[];
  page: number;
  page_size: number;
  total: number;
};

export type ListMusicOptions = {
  page?: number;
  page_size?: number;
  q?: string;
};

type MusicRow = {
  id: number | string;
  name: string;
  author: string;
};

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 100;

function normalizeListOptions(opts: ListMusicOptions = {}): {
  page: number;
  page_size: number;
  q: string;
  offset: number;
} {
  const page = Math.trunc(opts.page ?? DEFAULT_PAGE);
  const page_size = Math.trunc(opts.page_size ?? DEFAULT_PAGE_SIZE);
  if (!Number.isFinite(page) || page < 1) {
    throw new HttpError(400, 'page 必须为正整数');
  }
  if (
    !Number.isFinite(page_size) ||
    page_size < 1 ||
    page_size > MAX_PAGE_SIZE
  ) {
    throw new HttpError(400, `page_size 须为 1–${MAX_PAGE_SIZE}`);
  }
  const q = (opts.q ?? '').trim();
  return { page, page_size, q, offset: (page - 1) * page_size };
}

function mapRow(row: MusicRow, base: string): MusicItem {
  const id = Number(row.id);
  return {
    id,
    name: row.name,
    author: row.author,
    mp3_url: `${base}/clx/media/${id}/music.mp3`,
    cover_url: `${base}/clx/media/${id}/music.jpg`,
  };
}

export async function listMusic(
  fastify: FastifyInstance,
  opts: ListMusicOptions = {},
): Promise<MusicListPage> {
  const { page, page_size, q, offset } = normalizeListOptions(opts);
  const base = fastify.env.public_base_url;

  const countResult = await fastify.pg.query<{ total: string | number }>(
    `SELECT COUNT(*)::int AS total FROM music
     WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR author ILIKE '%' || $1 || '%')`,
    [q],
  );
  const total = Number(countResult.rows[0]?.total ?? 0);

  const listResult = await fastify.pg.query<MusicRow>(
    `SELECT id, name, author FROM music
     WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR author ILIKE '%' || $1 || '%')
     ORDER BY id
     LIMIT $2 OFFSET $3`,
    [q, page_size, offset],
  );

  const items: MusicItem[] = [];
  for (const row of listResult.rows) {
    items.push(mapRow(row, base));
  }

  return {
    items,
    page,
    page_size,
    total,
  };
}

export async function getNotation(
  fastify: FastifyInstance,
  rawId: string,
): Promise<unknown> {
  const id = parseSongId(rawId);
  const { rows } = await fastify.pg.query<{ notes: unknown }>(
    'SELECT notes FROM notation WHERE id = $1',
    [id],
  );

  if (rows.length === 0) {
    throw new HttpError(404, '没有这首曲子哦～');
  }

  return rows[0].notes;
}

export async function getLyrics(
  assetsPath: string,
  rawId: string,
): Promise<string> {
  const id = parseSongId(rawId);
  const base = path.resolve(assetsPath);
  const filePath = path.resolve(base, id, 'music.lrc');

  if (filePath !== base && !filePath.startsWith(base + path.sep)) {
    throw new HttpError(400, '无效的歌曲路径');
  }

  try {
    return await readFile(filePath, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new HttpError(404, '歌词文件不存在');
    }
    throw err;
  }
}
