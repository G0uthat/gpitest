"""Password verification and Windows credential protection; no payroll logs."""
import base64,hashlib,hmac,os,json,urllib.request,urllib.parse
from storage import get,setval

def password_hash(password):
 if len(password)<10:raise ValueError('Usa al menos 10 caracteres')
 salt=os.urandom(16);key=hashlib.scrypt(password.encode(),salt=salt,n=16384,r=8,p=1,dklen=32);return salt.hex()+':'+key.hex()
def verify(password,encoded):
 try:
  salt,key=encoded.split(':');actual=hashlib.scrypt(password.encode(),salt=bytes.fromhex(salt),n=16384,r=8,p=1,dklen=32);return hmac.compare_digest(actual,bytes.fromhex(key))
 except (ValueError,TypeError):return False

def set_password(c,old,new):
 current=get(c,'password')
 if current and not verify(old,current):raise ValueError('Contraseña actual incorrecta')
 with c:setval(c,'password',password_hash(new))

def protect(value,unprotect=False):
 # DPAPI CurrentUser. Not portable between Windows accounts.
 if os.name!='nt':raise RuntimeError('Las claves API seguras requieren Windows (DPAPI)')
 import ctypes as C
 from ctypes import wintypes as W
 class Blob(C.Structure):_fields_=[('cbData',W.DWORD),('pbData',C.POINTER(C.c_ubyte))]
 data=base64.b64decode(value) if unprotect else value.encode();buf=(C.c_ubyte*len(data)).from_buffer_copy(data);inp=Blob(len(data),buf);out=Blob();crypt=C.windll.crypt32
 ok=crypt.CryptUnprotectData(C.byref(inp),None,None,None,None,1,C.byref(out)) if unprotect else crypt.CryptProtectData(C.byref(inp),None,None,None,None,1,C.byref(out))
 if not ok:raise OSError('DPAPI no pudo proteger o recuperar la clave')
 try:r=C.string_at(out.pbData,out.cbData)
 finally:C.windll.kernel32.LocalFree(out.pbData)
 return r.decode() if unprotect else base64.b64encode(r).decode()

def api_request(url,key,model,prompt='Responde solamente OK.',image=None):
 parsed=urllib.parse.urlparse(url)
 if parsed.scheme!='https' and not(parsed.scheme=='http' and parsed.hostname in ('localhost','127.0.0.1','::1')):raise ValueError('Utiliza HTTPS o un servicio local')
 if parsed.username or parsed.password:raise ValueError('URL inválida')
 content=prompt if not image else [{'type':'text','text':prompt},{'type':'image_url','image_url':{'url':'data:image/png;base64,'+base64.b64encode(image).decode()}}]
 req=urllib.request.Request(url,data=json.dumps({'model':model,'messages':[{'role':'user','content':content}]}).encode(),headers={'Content-Type':'application/json','Authorization':'Bearer '+key},method='POST')
 # reject redirects (prevent forwarding Authorization and private content)
 class NoRedirect(urllib.request.HTTPRedirectHandler):
  def redirect_request(self,*a,**kw):return None
 with urllib.request.build_opener(NoRedirect()).open(req,timeout=45) as res:
  data=json.loads(res.read(2_000_000));return str(data['choices'][0]['message']['content'])

# Portable encrypted backups. The active SQLite database remains plaintext.
BACKUP_MAGIC=b'GPIBK2\x00'
def backup_key(password,salt):
 if len(password)<10:raise ValueError('Contraseña de respaldo de al menos 10 caracteres')
 return hashlib.scrypt(password.encode(),salt=salt,n=16384,r=8,p=1,dklen=32)
def encrypt_backup(data,password):
 from cryptography.hazmat.primitives.ciphers.aead import AESGCM
 salt=os.urandom(16);nonce=os.urandom(12);return BACKUP_MAGIC+salt+nonce+AESGCM(backup_key(password,salt)).encrypt(nonce,data,BACKUP_MAGIC)
def decrypt_backup(data,password):
 from cryptography.hazmat.primitives.ciphers.aead import AESGCM
 from cryptography.exceptions import InvalidTag
 if not data.startswith(BACKUP_MAGIC) or len(data)<len(BACKUP_MAGIC)+44:raise ValueError('Respaldo cifrado inválido')
 p=len(BACKUP_MAGIC);salt=data[p:p+16];nonce=data[p+16:p+28]
 try:return AESGCM(backup_key(password,salt)).decrypt(nonce,data[p+28:],BACKUP_MAGIC)
 except InvalidTag:raise ValueError('Contraseña incorrecta o respaldo alterado') from None
