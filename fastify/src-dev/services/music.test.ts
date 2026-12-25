import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '#errors.js';
import { getLyrics, getNotation, listMusic } from './music.js';

type QueryResult = { rows: unknown[] };

/** I/O 边界 stub：只替换 pg.query / env，真实 listMusic/getNotation/getLyrics 逻辑照常执行。 */
function createFastifyStub(options: {
  public_base_url: string;
  query: (sql: string, params: unknown[]) => Promise<QueryResult> | QueryResult;
}): FastifyInstance {
  return {
    env: {
      database_url: 'postgres://unused',
      public_base_url: options.public_base_url,
      assets_path: '/tmp/unused',
    },
    pg: {
      query: (sql: string, params: unknown[] = []) =>
        Promise.resolve(options.query(sql, params)),
    },
  } as unknown as FastifyInstance;
}

async function assertHttpError(
  fn: () => Promise<unknown>,
  statusCode: number,
  message?: string,
): Promise<void> {
  await assert.rejects(fn, (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.statusCode, statusCode);
    if (message !== undefined) {
      assert.equal(err.message, message);
    }
    return true;
  });
}

describe('getLyrics', () => {
  let songsPath: string;

  before(async () => {
    songsPath = await mkdtemp(path.join(tmpdir(), 'clx-songs-'));
    await mkdir(path.join(songsPath, '1'), { recursive: true });
    await writeFile(
      path.join(songsPath, '1', 'music.lrc'),
      'line one',
      'utf8',
    );
  });

  after(async () => {
    await rm(songsPath, { recursive: true, force: true });
  });

  it('reads lyrics for a valid numeric id', async () => {
    const lyrics = await getLyrics(songsPath, '1');
    assert.equal(lyrics, 'line one');
  });

  it('returns 404 when the lyrics file is missing', async () => {
    await assertHttpError(
      () => getLyrics(songsPath, '99'),
      404,
      '歌词文件不存在',
    );
  });

  it('rejects non-numeric ids with 400', async () => {
    await assertHttpError(() => getLyrics(songsPath, '../1'), 400, '无效的歌曲 ID');
  });
});

describe('listMusic', () => {
  it('returns mapped media URLs with default pagination', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const fastify = createFastifyStub({
      public_base_url: 'https://clx.example.com',
      query: (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('COUNT(*)')) {
          return { rows: [{ total: 2 }] };
        }
        return {
          rows: [
            { id: 1, name: '星如雨', author: 'A' },
            { id: '7', name: 'B', author: 'C' },
          ],
        };
      },
    });

    const page = await listMusic(fastify);

    assert.equal(page.page, 1);
    assert.equal(page.page_size, 40);
    assert.equal(page.total, 2);
    assert.deepEqual(page.items, [
      {
        id: 1,
        name: '星如雨',
        author: 'A',
        mp3_url: 'https://clx.example.com/clx/media/1/music.mp3',
        cover_url: 'https://clx.example.com/clx/media/1/music.jpg',
      },
      {
        id: 7,
        name: 'B',
        author: 'C',
        mp3_url: 'https://clx.example.com/clx/media/7/music.mp3',
        cover_url: 'https://clx.example.com/clx/media/7/music.jpg',
      },
    ]);

    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].params, ['']);
    assert.deepEqual(calls[1].params, ['', 40, 0]);
  });

  it('trims q and applies page/page_size to LIMIT/OFFSET', async () => {
    const calls: { params: unknown[] }[] = [];
    const fastify = createFastifyStub({
      public_base_url: 'https://clx.example.com',
      query: (_sql, params) => {
        calls.push({ params });
        if (calls.length === 1) {
          return { rows: [{ total: 1 }] };
        }
        return { rows: [{ id: 3, name: '雨', author: '作者' }] };
      },
    });

    const page = await listMusic(fastify, {
      page: 2,
      page_size: 10,
      q: '  雨  ',
    });

    assert.equal(page.page, 2);
    assert.equal(page.page_size, 10);
    assert.equal(page.total, 1);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].id, 3);
    assert.deepEqual(calls[0].params, ['雨']);
    assert.deepEqual(calls[1].params, ['雨', 10, 10]);
  });

  it('accepts boundary page_size 1 and 100', async () => {
    for (const page_size of [1, 100]) {
      const calls: unknown[][] = [];
      const fastify = createFastifyStub({
        public_base_url: 'https://clx.example.com',
        query: (_sql, params) => {
          calls.push(params);
          return { rows: calls.length === 1 ? [{ total: 0 }] : [] };
        },
      });
      const page = await listMusic(fastify, { page_size });
      assert.equal(page.page_size, page_size);
      assert.deepEqual(calls[1], ['', page_size, 0]);
    }
  });

  it('rejects page < 1 with 400', async () => {
    const fastify = createFastifyStub({
      public_base_url: 'https://clx.example.com',
      query: () => {
        throw new Error('pg should not be called');
      },
    });
    await assertHttpError(
      () => listMusic(fastify, { page: 0 }),
      400,
      'page 必须为正整数',
    );
  });

  it('rejects page_size out of range with 400', async () => {
    const fastify = createFastifyStub({
      public_base_url: 'https://clx.example.com',
      query: () => {
        throw new Error('pg should not be called');
      },
    });
    await assertHttpError(
      () => listMusic(fastify, { page_size: 101 }),
      400,
      'page_size 须为 1–100',
    );
    await assertHttpError(
      () => listMusic(fastify, { page_size: 0 }),
      400,
      'page_size 须为 1–100',
    );
  });
});

describe('getNotation', () => {
  it('returns notes JSON for an existing id', async () => {
    const notes = ['q', 120, 'w'];
    let seenParams: unknown[] | undefined;
    const fastify = createFastifyStub({
      public_base_url: 'https://clx.example.com',
      query: (_sql, params) => {
        seenParams = params;
        return { rows: [{ notes }] };
      },
    });

    const result = await getNotation(fastify, '42');
    assert.deepEqual(result, notes);
    // parseSongId 返回十进制字符串，原样作为 SQL 参数绑定
    assert.deepEqual(seenParams, ['42']);
  });

  it('returns 404 when notation row is missing', async () => {
    const fastify = createFastifyStub({
      public_base_url: 'https://clx.example.com',
      query: () => ({ rows: [] }),
    });
    await assertHttpError(
      () => getNotation(fastify, '9'),
      404,
      '没有这首曲子哦～',
    );
  });

  it('rejects invalid music id with 400 before querying', async () => {
    const fastify = createFastifyStub({
      public_base_url: 'https://clx.example.com',
      query: () => {
        throw new Error('pg should not be called');
      },
    });
    await assertHttpError(
      () => getNotation(fastify, 'abc'),
      400,
      '无效的歌曲 ID',
    );
  });
});
