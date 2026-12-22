import {parseYahooPurchaseMail, isYahooPurchaseNotice, type YahooPurchaseEvent} from './yahoo';
import type {PurchaseMail} from '../saleCandidates/mailParser';

export type YahooMailResult = {event: YahooPurchaseEvent | null; unrecognized: boolean};
type CacheRecord = Record<string, unknown> | undefined;

/** Message bodies are immutable; retain only the parsed purchase fields, never the body. */
export function cachedYahooMailReader(
  namespace: string,
  read: (id: string) => Promise<PurchaseMail>,
  load: (pk: string, sk: string) => Promise<CacheRecord>,
  save: (record: Record<string, unknown>) => Promise<void>,
  now = Date.now,
) {
  return async (id: string): Promise<YahooMailResult> => {
    const pk = `YAHOO_MAIL_V1#${namespace}`, sk = id;
    const cached = await load(pk, sk);
    if (cached && Number(cached.ttl) > now() / 1000 && cached.version === 1)
      return {event: cached.event as YahooPurchaseEvent | null, unrecognized: cached.unrecognized === true};
    const mail = await read(id), event = parseYahooPurchaseMail(mail);
    const result = {event, unrecognized: !event && isYahooPurchaseNotice(mail.subject)};
    try {
      await save({pk, sk, version: 1, ...result, ttl: Math.floor(now() / 1000) + 7 * 86400});
    } catch (error) {
      // A simultaneous run or an expired record awaiting TTL cleanup must not break reading.
      if (!(error instanceof Error && error.name === 'ConditionalCheckFailedException')) throw error;
    }
    return result;
  };
}
