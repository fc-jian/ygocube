/** Accept invitations to this instance only. Never navigate to the pasted URL. */
export function tournamentPath(value: string, origin: string): string | null {
  const input = value.trim();
  let id = /^#?(\d+)$/.exec(input)?.[1];
  if (!id) {
    if (!/^(?:https?:\/\/|\/t\/)/i.test(input)) return null;
    try {
      const url = new URL(input, origin);
      if (url.origin !== origin || url.username || url.password) return null;
      id = /^\/t\/(\d+)\/?$/.exec(url.pathname)?.[1];
    } catch {
      return null;
    }
  }
  const number = Number(id);
  return Number.isSafeInteger(number) && number > 0 ? '/t/' + number : null;
}
