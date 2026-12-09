'use strict';
const releaseUrl='https://github.com/G0uthat/gpitest/releases';
function version(value){const m=/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(value);return m?{parts:m.slice(1,4).map(Number),pre:m[4]||''}:null;}
function newer(candidate,installed){const a=version(candidate),b=version(installed);if(!a||!b||a.pre)return false;for(let i=0;i<3;i++){if(a.parts[i]!==b.parts[i])return a.parts[i]>b.parts[i];}return !!b.pre;}
async function check(installed,fetcher=fetch){let response;try{response=await fetcher('https://api.github.com/repos/G0uthat/gpitest/releases/latest',{headers:{Accept:'application/vnd.github+json','User-Agent':'GPI-ERCON-GPS'},signal:AbortSignal.timeout(10000),redirect:'error'});}catch{ return {state:'unavailable',installed,releaseUrl}; }
if(!response.ok)return {state:'unavailable',installed,releaseUrl};const data=await response.json();if(data.draft||data.prerelease||typeof data.tag_name!=='string'||!version(data.tag_name))return {state:'unavailable',installed,releaseUrl};return {state:newer(data.tag_name,installed)?'available':'current',installed,latest:data.tag_name.replace(/^v/,''),releaseUrl};}
module.exports={check,newer};
