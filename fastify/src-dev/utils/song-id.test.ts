import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpError } from '#errors.js';
import { parseSongId } from './song-id.js';

describe('parseSongId', () => {
  it('accepts numeric ids', () => {
    assert.equal(parseSongId('1'), '1');
    assert.equal(parseSongId('42'), '42');
    assert.equal(parseSongId('18446744073709551615'), '18446744073709551615');
  });

  it('rejects non-numeric ids with 400', () => {
    for (const raw of ['abc', '../1', '1/2', '', '1.5', '-1']) {
      assert.throws(
        () => parseSongId(raw),
        (err: unknown) => {
          assert.ok(err instanceof HttpError);
          assert.equal(err.statusCode, 400);
          assert.equal(err.message, '无效的歌曲 ID');
          return true;
        },
      );
    }
  });

  it('rejects values above u64 max with 400', () => {
    assert.throws(
      () => parseSongId('18446744073709551616'),
      (err: unknown) => {
        assert.ok(err instanceof HttpError);
        assert.equal(err.statusCode, 400);
        assert.equal(err.message, '无效的歌曲 ID');
        return true;
      },
    );
  });
});
