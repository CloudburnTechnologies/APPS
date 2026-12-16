// Each user gets an unguessable forwarding address. The token is random (not derived from the user id)
// so nobody can work out another user's address and inject fake loads.
export const INBOX_DOMAIN = 'inbox.truckbroker.io';
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // no l, o, 0, 1: easy to read aloud

export function newInboxToken(rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(rand(12), (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export function isValidToken(t: string): boolean {
  return /^[a-km-np-z2-9]{12}$/.test(t);
}

export function inboxAddress(token: string): string {
  if (!isValidToken(token)) throw new Error('Invalid inbox token');
  return `${token}@${INBOX_DOMAIN}`;
}
