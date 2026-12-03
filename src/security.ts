export async function hashPassword(password: string): Promise<string> {
  if (!password) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(`gpi_ercon_gps:${password}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sha256:${hex}`;
  }
  return password;
}

export async function verifyPassword(input: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return true;
  if (storedHash.startsWith('sha256:')) {
    const computed = await hashPassword(input);
    return computed === storedHash;
  }
  return input === storedHash;
}
