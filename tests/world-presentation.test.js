const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function harness(ok3d=true) {
  class Color {set(v){this.value=v;return this;}copy(v){this.value=v.value;return this;}multiplyScalar(v){this.scale=v;return this;}}
  class Group {constructor(){this.children=[];this.userData={};}add(...items){this.children.push(...items);}}
  class Material {constructor(values){Object.assign(this,values);}}
  class Mesh {constructor(geometry,material){this.geometry=geometry;this.material=material;this.position={};}}
  const classes=new Set();const scene={background:new Color(),fog:{color:new Color()},add(o){this.cover=o;}};
  const material={color:new Color()};
  const ctx={ok3d,scene,groups:[{userData:{building:{color:123},avg:80,body:{material}}}],
    document:{body:{classList:{toggle(name,on){on?classes.add(name):classes.delete(name);}}}},
    THREE:{Group,BoxGeometry:class{},EdgesGeometry:class{},LineSegments:Mesh,LineBasicMaterial:Material,Mesh,MeshBasicMaterial:Material,DoubleSide:2}};
  vm.createContext(ctx);
  const source=fs.readFileSync('src/world.js','utf8').split('// World-side presentation controls:')[1].split('\n').slice(1).join('\n');
  vm.runInContext(source,ctx);return {ctx,scene,classes,material};
}
test('day and night update background, fog and day mastery saturation',()=>{
 const {ctx,scene,classes,material}=harness();assert.ok(classes.has('world-day'));assert.equal(scene.background.value,0xabcde3);assert.equal(scene.fog.color.value,0xabcde3);assert.ok(material.color.scale>.65);
 ctx.setWorldDay(false);assert.equal(scene.background.value,0x070b12);assert.ok(!classes.has('world-day'));
});
test('cover toggles reuse geometry and change actual glass transparency',()=>{
 const {ctx,scene}=harness();ctx.setWorldCover(true,true);const first=scene.cover;assert.equal(first.visible,true);assert.equal(first.userData.glass.material.opacity,.025);
 ctx.setWorldCover(true,false);assert.equal(scene.cover,first);assert.equal(first.userData.glass.material.opacity,.16);ctx.setWorldCover(false,true);assert.equal(first.visible,false);
});
test('world controls tolerate WebGL fallback without creating scene geometry',()=>{const {ctx,scene}=harness(false);assert.doesNotThrow(()=>ctx.setWorldDay(false));assert.doesNotThrow(()=>ctx.setWorldCover(true,true));assert.equal(scene.cover,undefined);});
