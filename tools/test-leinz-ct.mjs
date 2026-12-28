import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { encodeDocument, decodeDocument, flattenExtra, inflateExtra } from '../server/relational.mjs';
import { validateState } from '../server/validation.mjs';

const require=createRequire(import.meta.url);
const model=require('../dist/catalog-model.js');
const Optics=require('../dist/lens-optics.js');
require('../dist/admin-manager.js');
const catalogs=()=>Object.fromEntries(['materials','shapes','tints'].map(key=>[key,JSON.parse(readFileSync(new URL('../dist/assets/'+key+'.json',import.meta.url),'utf8'))]));
const circle=Array.from({length:128},(_,i)=>[25*Math.cos(i*Math.PI/64),25*Math.sin(i*Math.PI/64)]);
const solve=(index,profile,sph=-6)=>Optics.create({index:Number(index),profile,sph,cyl:0,axis:180,contour:circle,opticalCenter:{x:0,y:0}});
const roundtrip=(scope,key,value)=>{
  const plan=encodeDocument(scope,key,value);
  for(const record of plan.records)record.extra=inflateExtra(flattenExtra(record.extra));
  return decodeDocument(scope,key,plan);
};

test('Leinz CT defaults are bound to indices; disabled mode preserves every existing optical result',()=>{
  const materials={},before=structuredClone(materials);
  assert.deepEqual(model.leinzCtRules(materials),{'1.50':1.7,'1.60':1.5,'1.67':1,'1.74':1});
  for(const index of model.SIMULATOR_INDICES){
    for(const original of [{...Optics.DEFAULT_PROFILE},{...Optics.DEFAULT_PROFILE,minCenterMm:2.2,frontRadiusMm:132.5}]){
      const profile=model.applyLeinzCt(original,index,materials,false);
      assert.deepEqual(profile,original);
      for(const sph of [-8,0,6])assert.deepEqual(solve(index,profile,sph).metrics,solve(index,original,sph).metrics);
    }
  }
  assert.deepEqual(materials,before);
});

test('enabled mode changes only the minimum CT input, keeps the ET solver, and can lower high-index CT',()=>{
  const original={...Optics.DEFAULT_PROFILE},before=structuredClone(original);
  for(const [index,minimum]of Object.entries(model.leinzCtRules({}))){
    const profile=model.applyLeinzCt(original,index,{},true);
    assert.deepEqual(profile,{...original,minCenterMm:minimum});
    const minus=solve(index,profile);
    assert.equal(minus.valid,true);
    assert.ok(Math.abs(minus.metrics.centerThicknessMm-minimum)<1e-8);
    assert.ok(minus.metrics.edgeMinMm>=original.minEdgeMm-1e-8);
    const plus=solve(index,profile,6);
    assert.equal(plus.valid,true);
    assert.ok(plus.metrics.centerThicknessMm>minimum,'CT must grow when the original ET constraint requires it.');
    assert.ok(plus.metrics.edgeMinMm>=original.minEdgeMm-1e-8);
  }
  for(const index of ['1.56','1.57'])assert.deepEqual(model.applyLeinzCt(original,index,{},true),original);
  assert.deepEqual(model.applyLeinzCt(original,'1.74',{leinzCtRules:{}},true),original);
  assert.equal(model.applyLeinzCt(original,1.74,{leinzCtRules:{'1.74':1.25}},true).minCenterMm,1.25);
  assert.deepEqual(original,before);
});

test('invalid CT settings fail validation and shared settings survive the MySQL relational format',()=>{
  for(const rules of [null,[],1,{'1.5':1.7},{'1.61':1},{'1.74':null},{'1.74':'1'},{'1.74':.49},{'1.74':10.01},{'1.74':1.001},{'1.74':NaN}]){
    assert.equal(model.validateLeinzCtRules(rules).ok,false);
    const value=catalogs();value.materials.leinzCtRules=rules;
    assert.equal(model.validateCatalogBundle(value).ok,false);
  }
  const value=catalogs();value.materials.leinzCtRules={'1.50':1.85,'1.74':1.15};
  assert.equal(model.validateCatalogBundle(value).ok,true);
  assert.deepEqual(roundtrip('catalog','materials',value.materials),value.materials);
  value.materials.leinzCtRules={};assert.equal(model.validateCatalogBundle(value).ok,true);
});

function appFixture(){
  const context={window:{},LeinzCatalogModel:model};
  const source=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8').replace(/  init\(\);\s*\}\)\(\);\s*$/,
    '  window.testCt={freshState,normalizeState,opticalProfileFor,setData:value=>{data=value;rebuildMasterMaps();},setState:value=>state=value};\n})();');
  vm.runInNewContext(source,context);
  return context.window.testCt;
}

test('Studio applies CT per A/B index and per eye without losing blank/product/consultation profile precedence',()=>{
  const app=appFixture(),data=catalogs();app.setData(data);
  const state=app.freshState();assert.equal(state.optics.useLeinzCt,false);
  app.setState(state);
  const product=data.materials.products.find(p=>p.id===state.a.productId);
  const blank=data.materials.blanks.find(b=>b.productId===product.id);
  product.opticalProfile={minCenterMm:2,frontPowerD:3};
  blank.opticalProfile={minCenterMm:2.1,frontPowerD:2};
  state.a.blankIdR=blank.id;app.setData(data);
  assert.equal(app.opticalProfileFor('a','R').minCenterMm,2.1);
  assert.equal(app.opticalProfileFor('a','L').minCenterMm,2);
  state.optics.useLeinzCt=true;
  for(const eye of ['R','L']){
    assert.equal(app.opticalProfileFor('a',eye).minCenterMm,1);
    assert.equal(app.opticalProfileFor('b',eye).minCenterMm,1.7);
  }
  assert.equal(app.opticalProfileFor('a','R').frontPowerD,2);
  assert.equal(app.opticalProfileFor('a','L').frontPowerD,3);
  state.optics.useOverride=true;state.optics.profile={...Optics.DEFAULT_PROFILE,minCenterMm:2.5};
  assert.equal(app.opticalProfileFor('a','R').minCenterMm,1);
  state.a.index='1.60';assert.equal(app.opticalProfileFor('a','R').minCenterMm,1.5);
  state.optics.useLeinzCt=false;
  for(const eye of ['R','L'])assert.equal(app.opticalProfileFor('a',eye).minCenterMm,2.5);
  const normalized=app.normalizeState({...state,optics:{...state.optics,useLeinzCt:true}});
  assert.equal(normalized.optics.useLeinzCt,true);
  assert.equal(app.normalizeState({...state,optics:undefined}).optics.useLeinzCt,false);
  assert.equal(validateState(normalized,data).optics.useLeinzCt,true);
  assert.deepEqual(roundtrip('user','state',JSON.parse(JSON.stringify(normalized))),JSON.parse(JSON.stringify(normalized)));
  assert.throws(()=>validateState({...normalized,optics:{...normalized.optics,useLeinzCt:'true'}},data),/CT Leinz/);
});

test('CT management saves the full current rules only after acknowledgement and retains drafts on failure',async()=>{
  const value=catalogs(),before=structuredClone(value),notices=[];
  const root={addEventListener(){},setAttribute(){},querySelectorAll:()=>[],contains:()=>true};
  let resolve,submitted,accepted;
  const manager=new globalThis.LeinzAdminManager({root,storage:{saveCatalogs:next=>{submitted=next;return new Promise(r=>resolve=r);}},getCatalogs:()=>value,onCatalogs:next=>{accepted=next;}});
  manager.render=()=>{};manager.message=(message,error)=>notices.push({message,error});manager.dirty=true;
  assert.match(manager.leinzCtHtml(),/name="ct-1\.50"[^>]*value="1\.7"/);
  const pending=manager.saveLeinzCtRules({'1.50':1.8,'1.74':1.1});
  assert.equal(manager.busy,true);assert.equal(manager.dirty,true);assert.equal(accepted,undefined);
  assert.deepEqual(value,before);
  assert.deepEqual(submitted,{...before,materials:{...before.materials,leinzCtRules:{'1.50':1.8,'1.74':1.1}}});
  resolve(submitted);await pending;
  assert.deepEqual(accepted,submitted);assert.equal(manager.dirty,false);assert.equal(manager.busy,false);
  manager.dirty=true;accepted=null;manager.storage.saveCatalogs=async()=>{throw Error('Conflict: reload masters');};
  await manager.saveLeinzCtRules({'1.50':2});
  assert.equal(manager.dirty,true);assert.equal(manager.busy,false);assert.equal(accepted,null);
  assert.equal(notices.at(-1).error,true);assert.deepEqual(value,before);
});
