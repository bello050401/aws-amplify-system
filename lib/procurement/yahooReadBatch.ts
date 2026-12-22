/** Keep the completed prefix available for persistence even if the next GET fails. */
export function canContinueYahooReadBudget(error: unknown, startIndex: number, completedIndex: number) {
  return error instanceof Error && error.message === 'GMAIL_READ_BUDGET' && completedIndex > startIndex;
}

export async function readYahooBatch<T, E>(
  ids: string[], progress: {index: number; events: E[]; unrecognized: number},
  read: (id: string) => Promise<T>, parse: (mail: T) => E | null,
  isNotice: (mail: T) => boolean, deadline: number, now = Date.now,
) {
  for (let n = 0; n < 24 && progress.index < ids.length && now() < deadline; n++) {
    const mail = await read(ids[progress.index]);
    const event = parse(mail);
    if (event) progress.events.push(event);
    else if (isNotice(mail)) progress.unrecognized++;
    progress.index++;
  }
}
