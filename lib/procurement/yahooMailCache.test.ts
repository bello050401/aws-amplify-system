import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cachedYahooMailReader} from './yahooMailCache';
import {gmailRateLimitError} from '../saleCandidates/gmailRetry';

const mail = {
  gmailId: 'fixture', from: 'auction-master@mail.yahoo.co.jp',
  subject: 'Yahoo!オークション - 落札者：椅子(a1234567890)', receivedAt: '2026-10-15T01:00:00Z',
  text: '商品「椅子」を落札しました。\n商品：椅子\nオークションID：a1234567890\n終了日時：10月 15日 10時 00分\n落札数量：4\n落札合計（税込）：35,200 円\nprivate-body-marker',
};
function fixture() {
  const records = new Map<string, Record<string, unknown>>(); let reads = 0;
  const load = async (pk: string, sk: string) => records.get(pk + '/' + sk);
  const save = async (record: Record<string, unknown>) => {records.set(record.pk + '/' + record.sk, record);};
  const read = async (id: string) => {reads++; return {...mail, gmailId: id};};
  return {records, load, save, read, count: () => reads};
}
test('repeat runs reuse identical parsed fields without retaining mail bodies', async () => {
  const f = fixture(), read = cachedYahooMailReader('account-a', f.read, f.load, f.save, () => 1000);
  const first = await read('a');
  assert.ok(first.event); assert.equal(first.event.lots[0].itemTotal, 35200);
  assert.deepEqual(await read('a'), first); assert.equal(f.count(), 1);
  assert.ok(!JSON.stringify([...f.records.values()]).includes('private-body-marker'));
  await read('new-mail'); assert.equal(f.count(), 2);
});
test('different Gmail connection namespaces never share cached results', async () => {
  const f = fixture();
  await cachedYahooMailReader('account-a', f.read, f.load, f.save, () => 1000)('a');
  await cachedYahooMailReader('account-b', f.read, f.load, f.save, () => 1000)('a');
  assert.equal(f.count(), 2);
});
test('expired or old-parser cache is reread, conditional write races are harmless', async () => {
  const f = fixture(); await cachedYahooMailReader('a', f.read, f.load, f.save, () => 1000)('a');
  const race = async () => {const e = Error('exists'); e.name = 'ConditionalCheckFailedException'; throw e;};
  const read = cachedYahooMailReader('a', f.read, f.load, race, () => 8 * 86400000);
  assert.ok((await read('a')).event); assert.equal(f.count(), 2);
  [...f.records.values()][0].version = 0;
  await cachedYahooMailReader('a', f.read, f.load, race, () => 1000)('a'); assert.equal(f.count(), 3);
});
test('unrecognized counts survive reuse; failed Gmail reads are never cached', async () => {
  const f = fixture();
  const read = cachedYahooMailReader('a', async () => ({...mail, text: 'unsupported'}), f.load, f.save, () => 1000);
  assert.deepEqual(await read('bad-template'), {event: null, unrecognized: true});
  assert.deepEqual(await read('bad-template'), {event: null, unrecognized: true});
  const failed = cachedYahooMailReader('a', async () => {throw gmailRateLimitError(5000);}, f.load, f.save);
  await assert.rejects(failed('limited'), /GMAIL_RATE_LIMIT/);
  assert.equal([...f.records.values()].length, 1);
});
