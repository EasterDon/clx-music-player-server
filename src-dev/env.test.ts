import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { missingRequiredEnvKeys, buildEnvConfig } from './env.js';

const REQUIRED_ENV: Record<string, string> = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/music_db',
  PUBLIC_BASE_URL: 'https://example.com/',
  ASSETS_PATH: './assets/music',
};

describe('missingRequiredEnvKeys', () => {
  const original = { ...process.env };

  beforeEach(() => {
    for (const key of Object.keys(REQUIRED_ENV)) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    process.env = { ...original };
  });

  it('lists all required keys when env is empty', () => {
    const missing = missingRequiredEnvKeys();
    assert.equal(missing.length, 3);
    assert.ok(missing.includes('ASSETS_PATH'));
  });

  it('returns empty when all required keys are set', () => {
    Object.assign(process.env, REQUIRED_ENV);
    assert.deepEqual(missingRequiredEnvKeys(), []);
  });

  it('treats whitespace-only values as missing', () => {
    Object.assign(process.env, { ...REQUIRED_ENV, DATABASE_URL: '   ' });
    assert.ok(missingRequiredEnvKeys().includes('DATABASE_URL'));
  });
});

describe('buildEnvConfig', () => {
  const original = { ...process.env };

  beforeEach(() => {
    Object.assign(process.env, REQUIRED_ENV);
  });

  afterEach(() => {
    process.env = { ...original };
  });

  it('resolves ASSETS_PATH and strips trailing slash on PUBLIC_BASE_URL', () => {
    const config = buildEnvConfig();
    assert.ok(path.isAbsolute(config.assets_path));
    assert.equal(
      config.database_url,
      'postgres://user:pass@localhost:5432/music_db',
    );
    assert.equal(config.public_base_url, 'https://example.com');
  });
});
