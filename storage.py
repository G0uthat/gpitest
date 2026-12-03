import sqlite3,os,json,hashlib,uuid
from pathlib import Path
ROOT=Path(os.getenv('GPI_DATA_DIR') or str(Path(os.getenv('LOCALAPPDATA',str(Path.home()/'.local/share')))/'GPI_ERCON'))
ROOT.mkdir(parents=True,exist_ok=True)
VERSION=3

def connect(path=None):
 c=sqlite3.connect(path or ROOT/'gestion.sqlite',timeout=15); c.row_factory=sqlite3.Row; c.execute('PRAGMA foreign_keys=ON'); c.execute('PRAGMA busy_timeout=15000')
 version=c.execute('PRAGMA user_version').fetchone()[0]
 if version in (1,2) and path!=':memory:':
  file=Path(path or ROOT/'gestion.sqlite');dest=sqlite3.connect(file.with_name(file.stem+f'-pre-v3.sqlite'))
  try:c.backup(dest)
  finally:dest.close()
 if version>VERSION: c.close();raise ValueError('Base de datos de una versión más reciente')
 c.executescript('''
 CREATE TABLE IF NOT EXISTS anios(anio INTEGER PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS fichas(persona TEXT PRIMARY KEY REFERENCES personal(id), nacimiento TEXT NOT NULL DEFAULT '', observaciones TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS justificaciones(id TEXT PRIMARY KEY,pago TEXT NOT NULL REFERENCES pagos(id),fecha TEXT NOT NULL,tipo TEXT NOT NULL,motivo TEXT NOT NULL,estado TEXT NOT NULL,eliminado INTEGER NOT NULL DEFAULT 0, UNIQUE(pago,fecha,tipo));
 CREATE TABLE IF NOT EXISTS eventos(id TEXT PRIMARY KEY,periodo INTEGER NOT NULL REFERENCES periodos(id),fecha TEXT NOT NULL,titulo TEXT NOT NULL,nota TEXT NOT NULL DEFAULT '',eliminado INTEGER NOT NULL DEFAULT 0, UNIQUE(periodo,fecha,titulo));
 CREATE TABLE IF NOT EXISTS periodos(id INTEGER PRIMARY KEY, anio INTEGER, mes TEXT, cerrado INTEGER DEFAULT 0, eliminado INTEGER DEFAULT 0, UNIQUE(anio,mes));
 CREATE TABLE IF NOT EXISTS personal(id TEXT PRIMARY KEY, dni TEXT, apellidos TEXT,nombres TEXT);
 CREATE TABLE IF NOT EXISTS pagos(id TEXT PRIMARY KEY, periodo INTEGER REFERENCES periodos(id), persona TEXT REFERENCES personal(id), empresa TEXT, regimen TEXT, cargo TEXT, proyecto TEXT, sueldo TEXT, descuento TEXT, extra TEXT, monto TEXT, estado TEXT, datos TEXT, regla TEXT, eliminado INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS asistencia(id TEXT PRIMARY KEY,pago TEXT REFERENCES pagos(id),fecha TEXT,entrada TEXT,salida TEXT,refrigerio INTEGER,minutos INTEGER,estado TEXT,nota TEXT,eliminado INTEGER DEFAULT 0, UNIQUE(pago,fecha));
 CREATE TABLE IF NOT EXISTS documentos(id TEXT PRIMARY KEY,pago TEXT REFERENCES pagos(id),nombre TEXT,contenido BLOB,sha TEXT,ocr TEXT,confirmado INTEGER DEFAULT 0,eliminado INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS auditoria(id INTEGER PRIMARY KEY,fecha TEXT DEFAULT CURRENT_TIMESTAMP,accion TEXT,detalle TEXT);
 CREATE TABLE IF NOT EXISTS ajustes(id TEXT PRIMARY KEY,pago TEXT NOT NULL REFERENCES pagos(id),fecha TEXT NOT NULL,tipo TEXT NOT NULL,concepto TEXT, cantidad TEXT NOT NULL, tarifa TEXT, factor TEXT, nota TEXT, eliminado INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS configuracion(clave TEXT PRIMARY KEY,valor TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS relaciones(destino TEXT PRIMARY KEY REFERENCES pagos(id), origen TEXT NOT NULL REFERENCES pagos(id), total TEXT NOT NULL, CHECK(destino<>origen));
 CREATE TABLE IF NOT EXISTS calculos(id TEXT PRIMARY KEY,pago TEXT REFERENCES pagos(id),fecha TEXT DEFAULT CURRENT_TIMESTAMP,detalle TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS ix_pagos_periodo ON pagos(periodo,eliminado);
 CREATE INDEX IF NOT EXISTS ix_ajustes_pago ON ajustes(pago,eliminado);
 CREATE INDEX IF NOT EXISTS ix_pagos_persona_periodo ON pagos(persona,periodo,eliminado);
 CREATE INDEX IF NOT EXISTS ix_asistencia_pago ON asistencia(pago,eliminado);
 CREATE INDEX IF NOT EXISTS ix_justificaciones_pago ON justificaciones(pago,eliminado);
 CREATE INDEX IF NOT EXISTS ix_eventos_periodo ON eventos(periodo,eliminado);
 ''')
 additions={'pagos':{'vinculo':'TEXT','condicion':'TEXT DEFAULT \'\'','estado_laboral':'TEXT DEFAULT \'\'','importe_validado':'INTEGER DEFAULT 0'},'asistencia':{'marcas':'TEXT DEFAULT \'[]\'','esperados':'INTEGER','aprobado':'INTEGER DEFAULT 0','nocturno':'INTEGER DEFAULT 0','documento':'TEXT REFERENCES documentos(id)'},'documentos':{'periodo':'INTEGER REFERENCES periodos(id)','candidatos':'TEXT DEFAULT \'[]\''}}
 with c:
  for table,cols in additions.items():
   have={r[1] for r in c.execute(f'PRAGMA table_info({table})')}
   for k,v in cols.items():
    if k not in have:c.execute(f'ALTER TABLE {table} ADD COLUMN {k} {v}')
  c.execute('INSERT OR IGNORE INTO anios SELECT DISTINCT anio FROM periodos')
  c.execute('INSERT OR IGNORE INTO anios VALUES(2026)')
  c.execute('CREATE TRIGGER IF NOT EXISTS registrar_anio AFTER INSERT ON periodos BEGIN INSERT OR IGNORE INTO anios VALUES(NEW.anio); END')
  c.execute('UPDATE pagos SET vinculo=id WHERE vinculo IS NULL')
  c.execute('CREATE INDEX IF NOT EXISTS ix_documentos_periodo ON documentos(periodo,eliminado)')
  c.execute('UPDATE documentos SET periodo=(SELECT periodo FROM pagos WHERE id=documentos.pago) WHERE periodo IS NULL AND pago IS NOT NULL')
  c.execute("""CREATE TRIGGER IF NOT EXISTS proteger_origen BEFORE UPDATE OF monto,importe_validado,estado,eliminado ON pagos WHEN (OLD.monto IS NOT NEW.monto OR OLD.importe_validado IS NOT NEW.importe_validado OR OLD.estado IS NOT NEW.estado OR OLD.eliminado IS NOT NEW.eliminado) AND EXISTS(SELECT 1 FROM relaciones rel JOIN pagos p ON p.id=rel.destino WHERE rel.origen=OLD.id AND p.eliminado=0 AND UPPER(p.estado)='PAGADO') BEGIN SELECT RAISE(ABORT,'Reabrir primero el pago combinado dependiente'); END""")
  c.execute("""CREATE TRIGGER IF NOT EXISTS invalidar_dependiente AFTER UPDATE OF monto,importe_validado,estado,eliminado ON pagos WHEN OLD.monto IS NOT NEW.monto OR OLD.importe_validado IS NOT NEW.importe_validado OR OLD.estado IS NOT NEW.estado OR OLD.eliminado IS NOT NEW.eliminado BEGIN UPDATE pagos SET importe_validado=0 WHERE id IN (SELECT destino FROM relaciones WHERE origen=OLD.id); END""")
  c.execute(f'PRAGMA user_version={VERSION}')
 return c

def uid(): return uuid.uuid4().hex

def audit(c,a,d): c.execute('INSERT INTO auditoria(accion,detalle) VALUES(?,?)',(a,str(d)))
def get(c,k,default=''):
 r=c.execute('SELECT valor FROM configuracion WHERE clave=?',(k,)).fetchone();return r[0] if r else default

def setval(c,k,v): c.execute('INSERT INTO configuracion VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor',(k,str(v)))

def documento(c,pago,nombre,data,periodo=None):
 if pago:
  r=c.execute('SELECT periodo FROM pagos WHERE id=?',(pago,)).fetchone();periodo=r[0]
 sha=hashlib.sha256(data).hexdigest(); old=c.execute('SELECT id FROM documentos WHERE pago IS ? AND periodo IS ? AND sha=? AND eliminado=0',(pago,periodo,sha)).fetchone()
 if old:return old[0]
 i=uid(); c.execute('INSERT INTO documentos(id,pago,nombre,contenido,sha,ocr,periodo) VALUES(?,?,?,?,?,?,?)',(i,pago,nombre,data,sha,'',periodo));return i
