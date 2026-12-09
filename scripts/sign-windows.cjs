'use strict';
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');

function sign(file) {
  if(process.platform!=='win32') throw new Error('Authenticode requiere Windows');
  const alias=process.env.GPI_SIGNING_KEY_ALIAS;
  if(!alias || !/^[A-Za-z0-9_.-]{1,160}$/.test(alias)) throw new Error('Falta un alias autorizado de firma');
  const target=path.resolve(String(file));
  if(!fs.statSync(target).isFile() || !/\.exe$/i.test(target)) throw new Error('Archivo de firma no admitido');
  const result=spawnSync('smctl',['sign','--keypair-alias='+alias,'--input',target],{shell:false,stdio:'inherit'});
  if(result.error || result.status!==0) throw new Error('La firma Authenticode falló');
}

exports.default=async function(configuration){sign(configuration.path);};
if(require.main===module)sign(process.argv[2]);
