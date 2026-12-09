'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const css=fs.readFileSync(path.join(root,'src/index.css'),'utf8');
const required=['bg','surface','surface-subtle','text','muted','primary','primary-hover','primary-text','border','border-strong','button','hover','selected','success','warning','danger'];
function vars(block) {
  if(!block)throw Error('Falta un bloque de apariencia');
  return Object.fromEntries([...block.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)].map(m=>[m[1],m[2]]));
}
function palette() {
  const light=vars(css.match(/:root,\s*\[data-theme="light"\]\s*\{([^}]+)\}/)?.[1]);
  const dark=vars(css.match(/\[data-theme="dark"\]\s*\{([^}]+)\}/)?.[1]);
  const result={};
  for(const mode of ['light','dark'])for(const brand of ['unified','gpi','ercon','gps']){
    const block=css.match(new RegExp('\\[data-corporate="'+brand+'"\\]\\[data-theme="'+mode+'"\\]\\s*\\{([^}]+)\\}'))?.[1];
    const colors={...(mode==='dark'?dark:light),...vars(block)};
    for(const key of required)if(!colors[key])throw Error('Color ausente: '+mode+'/'+brand+'/'+key);
    result[mode+'/'+brand]=colors;
  }
  return result;
}
if(require.main===module)fs.writeFileSync(path.join(root,'launcher','appearance.generated.json'),JSON.stringify(palette(),null,2)+'\n');
module.exports={palette};
