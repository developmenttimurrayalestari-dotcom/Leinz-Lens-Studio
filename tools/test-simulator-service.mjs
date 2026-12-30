import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createApp } from '../server/app.mjs';
import { MysqlStore } from '../server/db.mjs';
const require=createRequire(import.meta.url);
const {LeinzStorage}=require('../dist/storage-client.js');
const copy=value=>structuredClone(value);
const snapshot={catalogs:{materials:{products:[],blanks:[],rules:[]},shapes:{items:[]},tints:{items:[]}},catalogRevision:5,skus:{value:{schema:'trl-sku-catalog/1.0',skus:[]},revision:2}};

test('public simulator serves the portal and live master but never creates a session or exposes private documents',async()=>{
  let boots=0,sessions=0;
  const store={simulatorBootstrap:async()=>{boots++;return copy(snapshot);},getSession:async()=>{sessions++;return null;},getCatalogs:async()=>({value:snapshot.catalogs,revision:5})};
  const config={origin:'http://127.0.0.1',bodyLimit:1024*1024};
  const server=createApp({store,config,logger:{error:assert.fail}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  config.origin='http://127.0.0.1:'+server.address().port;
  const get=path=>fetch(config.origin+path);
  try{
    const redirect=await fetch(config.origin+'/simulator',{redirect:'manual'});assert.equal(redirect.status,308);assert.equal(redirect.headers.get('location'),'/simulator/');
    assert.match(await (await get('/simulator/')).text(),/id="canvas-a"/);
    assert.match(await (await get('/simulator/runtime-config.js')).text(),/"mode":"simulator".*"apiBase":"\/api\/simulator"/);
    assert.match(await (await get('/runtime-config.js')).text(),/"mode":"mysql"/);
    assert.equal((await get('/simulator/app.js')).status,200);
    assert.deepEqual(await (await get('/simulator/assets/tints.json')).json(),snapshot.catalogs.tints);
    const response=await get('/api/simulator/bootstrap');
    assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('set-cookie'),null);
    assert.deepEqual(await response.json(),snapshot);assert.equal(boots,1);assert.equal(sessions,0);
    for(const path of ['/api/simulator/session','/api/simulator/users','/api/simulator/documents/state','/api/simulator/documents/saved','/api/simulator/catalogs'])assert.equal((await get(path)).status,404);
    for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal((await fetch(config.origin+'/api/simulator/bootstrap',{method,headers:{Origin:config.origin}})).status,405);
    for(const path of ['/api/users','/api/bootstrap','/api/documents/state','/api/documents/saved','/assets/tints.json'])assert.equal((await get(path)).status,401);
    for(const path of ['/simulator/api/users','/simulator/api/documents/state','/simulator/.env'])assert.equal((await get(path)).status,404);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('WebView storage keeps consultations separate, reads live SKU and rejects all master writes',async()=>{
  const values=new Map([['leinz-lens-studio-state-v1','{"privateAdminDraft":true}']]),requests=[];
  let data=copy(snapshot);
  const storage=new LeinzStorage({runtime:{mode:'simulator'},localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},fetchImpl:async(path,options)=>{
    requests.push({path,method:options.method});assert.equal(path,'/api/simulator/bootstrap');assert.equal(options.method,'GET');
    return {ok:true,status:200,json:async()=>copy(data)};
  }});
  assert.equal((await storage.connect()).user.role,'user');assert.equal(requests.length,0);
  assert.deepEqual(await storage.load(),snapshot.catalogs);
  assert.equal(storage.getItem('leinz-lens-studio-state-v1'),null);
  await storage.setItem('leinz-lens-studio-state-v1','{"active":"a"}');
  await storage.setItem('leinz-lens-studio-saved-v1','[]');
  assert.equal(storage.getItem('leinz-lens-studio-state-v1'),'{"active":"a"}');
  assert.equal(values.get('leinz-lens-studio-state-v1'),'{"privateAdminDraft":true}');
  assert.deepEqual(JSON.parse(storage.getItem('leinz-sku-catalog-v1')),snapshot.skus.value);
  for(const key of ['leinz-sku-catalog-v1','leinz-master-catalogs-v1','unknown'])await assert.rejects(storage.setItem(key,'{}'),error=>error.code==='READ_ONLY');
  await assert.rejects(storage.saveCatalogs(snapshot.catalogs),error=>error.code==='READ_ONLY');
  data.catalogs.tints.items.push({code:'LATEST'});data.catalogRevision++;
  assert.equal((await storage.refreshCatalogs()).tints.items[0].code,'LATEST');
  assert.equal(storage.getItem('leinz-lens-studio-state-v1'),'{"active":"a"}');
  assert.equal(requests.length,2);
});

test('simulator snapshot uses a consistent transaction and only reads shared catalog and SKU',async()=>{
  const calls=[],connection={query:async()=>{},beginTransaction:async()=>calls.push('begin'),commit:async()=>calls.push('commit'),rollback:async()=>assert.fail('Unexpected rollback'),release:()=>calls.push('release')};
  const store=new MysqlStore({getConnection:async()=>connection},{});
  store.getCatalogs=async tx=>{assert.equal(tx,connection);return {value:snapshot.catalogs,revision:5};};
  store.getDocument=async(userId,key,tx)=>{assert.equal(userId,null);assert.equal(key,'skus');assert.equal(tx,connection);return snapshot.skus;};
  assert.deepEqual(await store.simulatorBootstrap(),snapshot);
  assert.deepEqual(calls,['begin','commit','release']);
});
