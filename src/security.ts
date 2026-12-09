const PREFIX = 'pbkdf2:';
const ITERATIONS = 600000;
const hex = (b: Uint8Array) => Array.from(b, v=>v.toString(16).padStart(2,'0')).join('');
async function derive(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new Uint8Array(salt),iterations:ITERATIONS},key,256)));
}
function equal(a:string,b:string) { let diff=a.length^b.length; for(let i=0;i<Math.max(a.length,b.length);i++) diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0); return diff===0; }
export async function hashPassword(password: string): Promise<string> {
  if (!password) throw new Error('La contraseña no puede estar vacía');
  if (!globalThis.crypto?.subtle) throw new Error('No hay criptografía segura disponible');
  const salt=crypto.getRandomValues(new Uint8Array(16));
  return `${PREFIX}${hex(salt)}:${await derive(password,salt)}`;
}
export async function verifyPassword(input: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return true;
  if (storedHash.startsWith(PREFIX)) {
    const m=/^pbkdf2:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(storedHash); if(!m) return false;
    const salt=Uint8Array.from(m[1].match(/../g)!,v=>parseInt(v,16));
    return equal(await derive(input,salt),m[2]);
  }
  if (storedHash.startsWith('sha256:')) {
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`gpi_ercon_gps:${input}`));
    return equal('sha256:'+hex(new Uint8Array(digest)),storedHash);
  }
  return equal(input,storedHash);
}
