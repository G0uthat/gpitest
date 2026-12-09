'use strict';
const fs=require('node:fs'); const path=require('node:path'); const crypto=require('node:crypto');
const {SnapshotStore}=require('./snapshot.cjs');
function openDesktopStore(app,safeStorage) {
  if(!safeStorage.isEncryptionAvailable()) throw new Error('Windows no ofrece almacenamiento seguro. No se abrirá la base.');
  const dir=path.join(app.getPath('userData'),'administrative-v55'); fs.mkdirSync(dir,{recursive:true});
  const filename=path.join(dir,'data.sqlite'); const keyfile=path.join(dir,'key.dpapi');
  let key;
  if(fs.existsSync(keyfile)) key=Buffer.from(safeStorage.decryptString(fs.readFileSync(keyfile)),'base64');
  else {
    if(fs.existsSync(filename))throw new Error('Falta la clave de la base existente; no se creará una nueva.');
    key=crypto.randomBytes(32); const encrypted=safeStorage.encryptString(key.toString('base64')); fs.writeFileSync(keyfile,encrypted,{flag:'wx',mode:0o600});
  }
  return new SnapshotStore(filename,key);
}
module.exports={openDesktopStore};
