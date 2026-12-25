import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import type { FastifyInstance } from 'fastify';
import { createApp, type PgQueryFn } from '#create-app.js';

type PgScenario = {
  healthOk?: boolean;
  musicTotal?: number;
  musicRows?: { id: number | string; name: string; author: string }[];
  notationById?: Record<string, unknown>;
  appRow?: Record<string, unknown> | null;
};

function createPgQuery(scenario: PgScenario): PgQueryFn {
  return async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (/^SELECT 1$/i.test(normalized) || normalized === 'SELECT 1') {
      if (scenario.healthOk === false) {
        throw new Error('ECONNREFUSED');
      }
      return { rows: [{ '?column?': 1 }] };
    }

    if (/COUNT\(\*\)/i.test(sql)) {
      return { rows: [{ total: scenario.musicTotal ?? 0 }] };
    }

    if (/FROM music/i.test(sql) && /SELECT id, name, author/i.test(sql)) {
      return { rows: scenario.musicRows ?? [] };
    }

    if (/FROM notation/i.test(sql)) {
      const id = String(params[0]);
      const notes = scenario.notationById?.[id];
      if (notes === undefined) {
        return { rows: [] };
      }
      return { rows: [{ notes }] };
    }

    if (/FROM app/i.test(sql)) {
      if (scenario.appRow == null) {
        return { rows: [] };
      }
      return { rows: [scenario.appRow] };
    }

    throw new Error(`unexpected SQL in inject test: ${normalized}`);
  };
}

async function buildTestApp(
  scenario: PgScenario,
  assetsPath: string,
): Promise<FastifyInstance> {
  return createApp({
    env: {
      database_url: 'postgres://unused',
      public_base_url: 'https://clx.example.com',
      assets_path: assetsPath,
    },
    setupPg: (app) => {
      // 仅提供路由实际调用的 query；类型按 @fastify/postgres 全量 PostgresDb 收窄
      app.decorate(
        'pg',
        { query: createPgQuery(scenario) } as FastifyInstance['pg'],
      );
    },
    logger: false,
  });
}

describe('GET /clx/* inject', () => {
  let assetsPath: string;

  before(async () => {
    assetsPath = await mkdtemp(path.join(tmpdir(), 'clx-inject-assets-'));
    await mkdir(path.join(assetsPath, '1'), { recursive: true });
    await writeFile(
      path.join(assetsPath, '1', 'music.lrc'),
      '[00:01.00]inject lyrics',
      'utf8',
    );
  });

  after(async () => {
    await rm(assetsPath, { recursive: true, force: true });
  });

  it('health returns 200 { status: ok } when pg is up', async () => {
    const app = await buildTestApp({ healthOk: true }, assetsPath);
    try {
      const res = await app.inject({ method: 'GET', url: '/clx/health' });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), { status: 'ok' });
    } finally {
      await app.close();
    }
  });

  it('health returns 503 contract body when pg throws', async () => {
    const app = await buildTestApp({ healthOk: false }, assetsPath);
    try {
      const res = await app.inject({ method: 'GET', url: '/clx/health' });
      assert.equal(res.statusCode, 503);
      assert.deepEqual(res.json(), {
        status: 'unhealthy',
        error: 'database unavailable',
      });
    } finally {
      await app.close();
    }
  });

  it('music list returns envelope with media URLs', async () => {
    const app = await buildTestApp(
      {
        musicTotal: 1,
        musicRows: [{ id: 1, name: '星如雨', author: '作者' }],
      },
      assetsPath,
    );
    try {
      const res = await app.inject({ method: 'GET', url: '/clx/music' });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), {
        data: {
          items: [
            {
              id: 1,
              name: '星如雨',
              author: '作者',
              mp3_url: 'https://clx.example.com/clx/media/1/music.mp3',
              cover_url: 'https://clx.example.com/clx/media/1/music.jpg',
            },
          ],
          page: 1,
          page_size: 40,
          total: 1,
        },
        message: '歌曲列表获取成功',
      });
    } finally {
      await app.close();
    }
  });

  it('music list rejects page=0 with 400 { error }', async () => {
    const app = await buildTestApp({}, assetsPath);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music?page=0',
      });
      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.json(), { error: 'page 必须为正整数' });
    } finally {
      await app.close();
    }
  });

  it('music list rejects non-numeric page with 400', async () => {
    const app = await buildTestApp({}, assetsPath);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music?page=abc',
      });
      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.json(), { error: 'page 必须为正整数' });
    } finally {
      await app.close();
    }
  });

  it('music list rejects page_size=101 with 400', async () => {
    const app = await buildTestApp({}, assetsPath);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music?page_size=101',
      });
      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.json(), { error: 'page_size 须为 1–100' });
    } finally {
      await app.close();
    }
  });

  it('notation returns envelope for known id', async () => {
    const notes = ['q', 120, 'w'];
    const app = await buildTestApp(
      { notationById: { '1': notes } },
      assetsPath,
    );
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music/1/notation',
      });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), {
        data: notes,
        message: '字母谱获取成功',
      });
    } finally {
      await app.close();
    }
  });

  it('notation returns 404 { error } when missing', async () => {
    const app = await buildTestApp({ notationById: {} }, assetsPath);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music/9/notation',
      });
      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.json(), { error: '没有这首曲子哦～' });
    } finally {
      await app.close();
    }
  });

  it('notation rejects invalid id with 400', async () => {
    const app = await buildTestApp({}, assetsPath);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music/abc/notation',
      });
      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.json(), { error: '无效的歌曲 ID' });
    } finally {
      await app.close();
    }
  });

  it('lyrics returns envelope for existing lrc file', async () => {
    const app = await buildTestApp({}, assetsPath);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music/1/lyrics',
      });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), {
        data: '[00:01.00]inject lyrics',
        message: '歌词获取成功',
      });
    } finally {
      await app.close();
    }
  });

  it('lyrics returns 404 when lrc missing', async () => {
    const app = await buildTestApp({}, assetsPath);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/clx/music/99/lyrics',
      });
      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.json(), { error: '歌词文件不存在' });
    } finally {
      await app.close();
    }
  });

  it('app returns envelope for latest row', async () => {
    const row = {
      id: 2,
      announcement: 'hi',
      app_version: '2.0.0',
      app_download_link: 'https://example.com/app',
      app_version_description: 'desc',
      android_version: '2.0.0',
    };
    const app = await buildTestApp({ appRow: row }, assetsPath);
    try {
      const res = await app.inject({ method: 'GET', url: '/clx/app' });
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.json(), {
        data: row,
        message: '软件版本信息获取成功',
      });
    } finally {
      await app.close();
    }
  });

  it('app returns 404 when no version row', async () => {
    const app = await buildTestApp({ appRow: null }, assetsPath);
    try {
      const res = await app.inject({ method: 'GET', url: '/clx/app' });
      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.json(), { error: '暂无版本信息' });
    } finally {
      await app.close();
    }
  });
});
