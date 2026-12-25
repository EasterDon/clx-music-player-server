import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import type { FastifyInstance } from 'fastify';
import { createApp, type PgQueryFn } from '#create-app.js';

type AssetFile = { path: string; text?: string; bytes?: number[] };
type CaseGiven = {
  db?: 'unavailable' | 'unused';
  assets?: 'empty' | { files: AssetFile[] };
};
type CaseExpect = {
  status: number;
  json?: unknown;
  json_by_impl?: { fastify: unknown; axum: unknown };
  body_equals_asset?: string;
  content_type_not_includes?: string;
};
type ParityCase = {
  id: string;
  method: string;
  path: string;
  given: CaseGiven;
  expect: CaseExpect;
};
type ParityDoc = {
  public_base_url: string;
  cases: ParityCase[];
};

const FIXTURE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../shared/parity/http-cases.json',
);

function createPgQuery(db: CaseGiven['db']): PgQueryFn {
  return async (sql: string) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    if (/^SELECT 1$/i.test(normalized)) {
      if (db === 'unavailable') {
        throw new Error('ECONNREFUSED');
      }
      return { rows: [{ '?column?': 1 }] };
    }
    // 分页校验失败不应打到库；若打到则说明用例/实现有误
    throw new Error(`parity fastify unexpected SQL: ${normalized}`);
  };
}

async function materializeAssets(
  root: string,
  assets: CaseGiven['assets'],
): Promise<Map<string, Buffer>> {
  const written = new Map<string, Buffer>();
  if (!assets || assets === 'empty') {
    return written;
  }
  for (const file of assets.files) {
    const abs = path.join(root, file.path);
    await mkdir(path.dirname(abs), { recursive: true });
    let buf: Buffer;
    if (file.text !== undefined) {
      buf = Buffer.from(file.text, 'utf8');
    } else if (file.bytes !== undefined) {
      buf = Buffer.from(file.bytes);
    } else {
      throw new Error(`asset ${file.path} needs text or bytes`);
    }
    await writeFile(abs, buf);
    written.set(file.path, buf);
  }
  return written;
}

async function buildApp(
  doc: ParityDoc,
  assetsPath: string,
  db: CaseGiven['db'],
): Promise<FastifyInstance> {
  return createApp({
    env: {
      database_url: 'postgres://unused',
      public_base_url: doc.public_base_url,
      assets_path: assetsPath,
    },
    setupPg: (app) => {
      app.decorate(
        'pg',
        { query: createPgQuery(db) } as FastifyInstance['pg'],
      );
    },
    logger: false,
  });
}

describe('shared parity http-cases (fastify)', () => {
  let doc: ParityDoc;
  let suiteAssetsRoot: string;

  before(async () => {
    doc = JSON.parse(await readFile(FIXTURE_PATH, 'utf8')) as ParityDoc;
    assert.ok(Array.isArray(doc.cases) && doc.cases.length > 0);
    suiteAssetsRoot = await mkdtemp(path.join(tmpdir(), 'clx-parity-fy-'));
  });

  after(async () => {
    await rm(suiteAssetsRoot, { recursive: true, force: true });
  });

  it('runs every shared case with status and body assertions', async () => {
    for (const c of doc.cases) {
      const caseDir = path.join(suiteAssetsRoot, c.id);
      await mkdir(caseDir, { recursive: true });
      const assets = await materializeAssets(caseDir, c.given.assets);
      if (c.id === 'health_unavailable') {
        assert.equal(
          c.given.db,
          'unavailable',
          'health_unavailable must declare given.db=unavailable',
        );
      }
      const app = await buildApp(doc, caseDir, c.given.db ?? 'unused');
      try {
        const res = await app.inject({
          method: c.method,
          url: c.path,
        });
        assert.equal(
          res.statusCode,
          c.expect.status,
          `${c.id} status`,
        );

        if (c.expect.body_equals_asset) {
          const expected = assets.get(c.expect.body_equals_asset);
          assert.ok(expected, `${c.id} missing asset bytes`);
          assert.deepEqual(
            Buffer.from(res.rawPayload),
            expected,
            `${c.id} body bytes`,
          );
        } else if (c.expect.json !== undefined) {
          assert.deepEqual(res.json(), c.expect.json, `${c.id} json`);
        } else if (c.expect.json_by_impl !== undefined) {
          assert.deepEqual(
            res.json(),
            c.expect.json_by_impl.fastify,
            `${c.id} json_by_impl.fastify`,
          );
        } else if (c.expect.content_type_not_includes) {
          const ct = String(res.headers['content-type'] ?? '');
          assert.equal(
            ct.toLowerCase().includes(
              c.expect.content_type_not_includes.toLowerCase(),
            ),
            false,
            `${c.id} content-type must not include ${c.expect.content_type_not_includes}, got ${ct}`,
          );
        } else {
          assert.fail(
            `${c.id} expect must set json, json_by_impl, body_equals_asset, or content_type_not_includes`,
          );
        }
      } finally {
        await app.close();
        await rm(caseDir, { recursive: true, force: true });
      }
    }
  });
});
