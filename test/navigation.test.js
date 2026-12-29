import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {createSiteServer} from '../server.mjs';

const origin='https://otklikpodelu.ru';
const read=path=>readFile(new URL('../public/'+path,import.meta.url),'utf8');

test('one crawlable URL per article, with direct navigation to the index and local checklist',async()=>{
  const files=await readdir(new URL('../public/blog/',import.meta.url),{withFileTypes:true});
  const paths=files.filter(f=>f.isDirectory()).map(f=>'/blog/'+f.name+'/');
  const xml=await read('sitemap.xml');
  assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]).sort(),
    ['/', '/blog/', ...paths].map(p=>origin+p).sort());
  assert.match(await read('robots.txt'),/^User-agent: \*\s+Allow: \/\s+Sitemap: https:\/\/otklikpodelu\.ru\/sitemap\.xml\s*$/);
  const index=await read('blog/index.html');
  for(const path of paths){
    assert.ok(index.includes('href="'+path+'"'),path);
    const html=await read(path.slice(1)+'index.html');
    const header=html.match(/<header>(.*?)<\/header>/s)?.[1];
    for(const to of ['/','/blog/','/#checklist']){
      assert.equal(header.split('href="'+to+'"').length,2,path+' → '+to);
    }
    assert.ok(html.includes('rel="canonical" href="'+origin+path+'"'));
  }
});

test('early access resolves to visible standby information without accepting submissions',async t=>{
  const site=createSiteServer().listen(0,'127.0.0.1');
  t.after(()=>site.close());
  await once(site,'listening');
  const base='http://127.0.0.1:'+site.address().port;
  for(const path of ['/early-access','/early-access/','/early-access?from=blog']){
    for(const method of ['GET','HEAD','POST']){
      const r=await fetch(base+path,{method,redirect:'manual'});
      if(method==='POST'){
        assert.equal(r.status,405);
        assert.equal(r.headers.get('location'),null);
      }else{
        assert.equal(r.status,302);
        assert.equal(r.headers.get('location'),'/#access');
        assert.equal(r.headers.get('cache-control'),'no-store');
      }
    }
  }
  const html=await read('landing.html');
  const info=html.match(/<details id="access" open>(.*?)<\/details>/s)?.[1];
  assert.match(info,/заявки на ранний доступ не принимаем/);
  assert.match(info,/href="#checklist"/);
  for(const path of ['/early-access-consent','/v1/early-access','/admin'])
    assert.equal((await fetch(base+path)).status,404);
});
