import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '#errors.js';
import { getLatestAppInfo } from './app-info.js';

type QueryResult = { rows: unknown[] };

function createFastifyStub(
  query: (sql: string, params?: unknown[]) => QueryResult,
): FastifyInstance {
  return {
    env: {
      database_url: 'postgres://unused',
      public_base_url: 'https://clx.example.com',
      assets_path: '/tmp/unused',
    },
    pg: {
      query: async (sql: string, params?: unknown[]) => query(sql, params),
    },
  } as unknown as FastifyInstance;
}

describe('getLatestAppInfo', () => {
  it('returns the latest app row', async () => {
    const row = {
      id: 3,
      announcement: 'hello',
      app_version: '2.0.0',
      app_download_link: 'https://example.com/app',
      app_version_description: 'notes',
      android_version: '2.0.0',
    };
    let seenSql = '';
    const fastify = createFastifyStub((sql) => {
      seenSql = sql;
      return { rows: [row] };
    });

    const result = await getLatestAppInfo(fastify);
    assert.deepEqual(result, row);
    assert.match(seenSql, /SELECT \* FROM app/i);
    assert.match(seenSql, /MAX\(id\)/i);
  });

  it('returns 404 when app table has no rows', async () => {
    const fastify = createFastifyStub(() => ({ rows: [] }));
    await assert.rejects(
      () => getLatestAppInfo(fastify),
      (err: unknown) => {
        assert.ok(err instanceof HttpError);
        assert.equal(err.statusCode, 404);
        assert.equal(err.message, '暂无版本信息');
        return true;
      },
    );
  });

  it('propagates unexpected pg failures', async () => {
    const fastify = createFastifyStub(() => {
      throw Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' });
    });
    await assert.rejects(
      () => getLatestAppInfo(fastify),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, 'connection refused');
        assert.equal((err as NodeJS.ErrnoException).code, 'ECONNREFUSED');
        return true;
      },
    );
  });
});
