// Who this logbook belongs to: a random id and a key pair, made at the first
// start. Nothing uses the keys yet. They are for connecting owners later.

export async function makeOwner() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    id: crypto.randomUUID(),
    publicKey: await crypto.subtle.exportKey('jwk', keys.publicKey),
    privateKey: await crypto.subtle.exportKey('jwk', keys.privateKey), // stays on the phone and in the backup file
    createdAt: Date.now(),
  };
}
