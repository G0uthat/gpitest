'use strict';
const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const REQUIRED=['years','periods','people','profiles','pays','attendance','justifications','adjustments','documents','events','relations','calculations','audit'];
function validate(raw) {
  if(typeof raw!=='string' || Buffer.byteLength(raw)>256*1024*1024) throw new Error('Base de datos inválida o demasiado grande');
  const v=JSON.parse(raw);
  if(!v || typeof v.settings!=='object' || !v.settings || !REQUIRED.every(k=>Array.isArray(v[k]))) throw new Error('Estructura de base de datos inválida');
  return v;
}
function seal(key, text, label) {
  const iv=crypto.randomBytes(12); const c=crypto.createCipheriv('aes-256-gcm',key,iv); c.setAAD(Buffer.from(label));
  const body=Buffer.concat([c.update(text,'utf8'),c.final()]); return Buffer.concat([iv,c.getAuthTag(),body]);
}
function open(key, payload,label) {
  const b=Buffer.from(payload); if(b.length<28) throw new Error('Registro cifrado inválido');
  const c=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12)); c.setAAD(Buffer.from(label)); c.setAuthTag(b.subarray(12,28)); return Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8');
}
class SnapshotStore {
  constructor(filename,key) {
    if(!Buffer.isBuffer(key)||key.length!==32) throw new Error('Clave de almacenamiento inválida');
    this.key=key; this.db=new DatabaseSync(filename);
    this.db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS snapshots (name TEXT PRIMARY KEY, payload BLOB NOT NULL, updated TEXT NOT NULL)');
    this.get=this.db.prepare('SELECT payload FROM snapshots WHERE name=?');
    this.put=this.db.prepare('INSERT INTO snapshots(name,payload,updated) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET payload=excluded.payload,updated=excluded.updated');
  }
  read(name='current') { const row=this.get.get(name); if(!row)return null; const raw=open(this.key,row.payload,name); validate(raw); return raw; }
  migrate(raw) {
    validate(raw); if(this.read()!==null) throw new Error('La base SQLite ya existe');
    this.db.exec('BEGIN IMMEDIATE'); try { this.write('legacy-original',raw); this.write('current',raw); if(this.read()!==raw) throw new Error('Verificación de migración fallida'); this.db.exec('COMMIT'); } catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  write(name,raw) { validate(raw); this.put.run(name,seal(this.key,raw,name),new Date().toISOString()); }
  save(raw) { validate(raw); const previous=this.read(); if(previous===raw)return; this.db.exec('BEGIN IMMEDIATE'); try { if(previous!==null)this.write('previous',previous); this.write('current',raw); if(this.read()!==raw)throw new Error('Verificación de guardado fallida'); this.db.exec('COMMIT'); }catch(e){this.db.exec('ROLLBACK');throw e;} }
  close(){this.db.close();}
}
module.exports={SnapshotStore,validate};
