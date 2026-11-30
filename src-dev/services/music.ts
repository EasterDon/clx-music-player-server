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

type MusicRow = {
  id: number | string;
  name: string;
  author: string;
};

export async function listMusic(
  fastify: FastifyInstance,
): Promise<MusicItem[]> {
  const { rows } = await fastify.pg.query<MusicRow>(
    'SELECT id, name, author FROM music ORDER BY id',
  );
  const base = fastify.env.public_base_url;
  return rows.map((row: MusicRow) => {
    const id = Number(row.id);
    return {
      id,
      name: row.name,
      author: row.author,
      mp3_url: `${base}/clx/media/${id}/music.mp3`,
      cover_url: `${base}/clx/media/${id}/music.jpg`,
    };
  });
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
