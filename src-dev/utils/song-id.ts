import { HttpError } from '#errors.js';

const U64_MAX = BigInt('18446744073709551615');

/** 校验路径参数为十进制 u64。返回字符串便于拼路径。 */
export function parseSongId(raw: string): string {
  if (!/^\d+$/.test(raw)) {
    throw new HttpError(400, '无效的歌曲 ID');
  }
  if (BigInt(raw) > U64_MAX) {
    throw new HttpError(400, '无效的歌曲 ID');
  }
  return raw;
}
