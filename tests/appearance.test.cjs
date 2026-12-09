'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {palette}=require('../scripts/generate-appearance.cjs');
test('apariencia compartida: cuatro temas en claro y oscuro',()=>{
  const p=palette();
  assert.equal(Object.keys(p).length,8);
  for(const mode of ['light','dark'])for(const brand of ['unified','gpi','ercon','gps']){
    const c=p[mode+'/'+brand];
    for(const key of ['bg','surface','surface-subtle','text','muted','primary','primary-hover','primary-text','border','border-strong','button','hover','selected','success','warning','danger']) assert.match(c[key],/^#[0-9a-f]{6}$/i);
  }
});
test('apariencia compartida: temas corporativos conservan color propio',()=>{
  const p=palette();
  for(const mode of ['light','dark']) assert.equal(new Set(['unified','gpi','ercon','gps'].map(b=>p[mode+'/'+b].primary)).size,4);
});
