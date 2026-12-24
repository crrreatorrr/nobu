import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from '../player/nobuPrims.js';
// What a shared item puts on the raft (src/hub/sharedItems.js). Each is one hidden mesh on every raft, so
// putting it on or taking it off builds nothing, and it goes with the raft. Placeholders until there is art.
const boxAt=(w,h,d,x,y,z)=>new THREE.BoxGeometry(w,h,d).translate(x,y,z);
const part=(root,name,color,shapes)=>{const m=new THREE.Mesh(mergeGeometries(shapes),toon(color));for(const g of shapes)g.dispose();m.visible=false;root.add(m);root.userData[name]=m;};
function raftItems(root){
 // Racing Stripes: two bands from bow to stern, over both rims, and one along each side.
 const bands=[];
 for(const x of [-.2,.2]){bands.push(boxAt(.17,.02,1.24,x,.105,0));for(const z of [-.66,.66]){bands.push(boxAt(.17,.02,.14,x,.595,z),boxAt(.17,.53,.02,x,.33,z+Math.sign(z)*.075));}}
 for(const x of [-.81,.81])bands.push(boxAt(.02,.14,1.42,x,.3,0));
 part(root,'stripes',0xe74e5d,bands);
 // Marina Anchor: hung on the stern, where the camera sees it, while it can still save a fall.
 const tilt=(w,h,x,y,r)=>new THREE.BoxGeometry(w,h,.07).rotateZ(r).translate(x,y,0);
 const shapes=[new THREE.TorusGeometry(.085,.028,6,14).translate(0,.36,0),boxAt(.075,.6,.07,0,0,0),boxAt(.36,.065,.07,0,.2,0),
  new THREE.TorusGeometry(.26,.042,6,16,Math.PI*.8).rotateZ(Math.PI*1.1).translate(0,-.04,0),tilt(.15,.06,-.25,-.09,.75),tilt(.15,.06,.25,-.09,-.75)];
 part(root,'anchor',0xffc93c,shapes.map(g=>g.scale(1.15,1.15,1).translate(0,.4,-.79)));
}
/** Shows on this raft what is worn. Hidden meshes cost nothing to draw. */
export function dressRaft(root,stripes,anchor){const at=root?.userData;if(!at?.stripes)return;at.stripes.visible=stripes;at.anchor.visible=anchor;}
// Every resource here is procedural and owned by this root, never AssetStore.
export function raftBasketMesh() {
 const root=new THREE.Group(),blue=toon(0x5aa0e0),rim=toon(0x83c5f0),white=toon(0xeee8db);
 const box=(w,h,d,x,y,z,mat=blue)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);root.add(m);return m;};
 box(1.6,.09,1.4,0,.05,0);
 for(const x of [-.76,.76]){box(.08,.45,1.4,x,.3,0);box(.12,.07,1.48,x,.55,0,rim);}
 for(const z of [-.66,.66]){box(1.6,.45,.08,0,.3,z);box(1.6,.07,.12,0,.55,z,rim);}
 for(let x=-.6;x<=.61;x+=.3)for(const z of [-.71,.71])box(.05,.31,.02,x,.29,z,rim);
 for(const x of [-.5,.5]){const sock=new THREE.Mesh(new THREE.SphereGeometry(.14,8,6),white);sock.scale.set(1,1.6,1);sock.position.set(x,.56,-.48);root.add(sock);}
 raftItems(root);
 root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.geometry.userData.shared=true;}});
 return root;
}
export function disposeRaftMesh(root){
 if(!root||root.userData.raftDisposed)return;root.userData.raftDisposed=true;root.parent?.remove(root);
 const geometries=new Set(),materials=new Set();root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])if(m)materials.add(m);});
 for(const g of geometries)g.dispose();for(const m of materials)m.dispose();
}
