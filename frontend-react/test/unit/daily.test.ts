import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { legacyDaily } from '../../legacyDaily';

// 일보 변환 규칙은 server/legacy 원본을 그대로 쓴다. Gradle 이 만든 운영용 사본과 한 글자도 다르지 않아야 한다.
const built = path.resolve(__dirname, '../../../backend/build/resources/main/static/assets/daily');
const lines = (text: string) => text.split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean).join('\n');

describe.skipIf(!fs.existsSync(built))('일보 변환 모듈', () => {
  const load = legacyDaily().load as unknown as (id: string) => string | { code: string };
  it.each(fs.existsSync(built) ? fs.readdirSync(built).filter(name => name.endsWith('.js')) : [])('%s 가 운영용 사본과 같다', name => {
    const made = load.call({ addWatchFile() {} } as never, '\0smoa-daily:' + name);
    expect(lines(typeof made === 'string' ? made : made.code)).toBe(lines(fs.readFileSync(path.join(built, name), 'utf8')));
  });
});
