// SPDX-License-Identifier: Apache-2.0
// Mesh transforms follow measured samples. Camera interaction never changes the replay cursor.
import * as THREE from '../assets/vendor/three/three.module.js';
import {OrbitControls} from '../assets/vendor/three/OrbitControls.js';
import {posesAt, armGoalTargets} from './scene.js';

const modelBase=new URL('../assets/playground/models/',import.meta.url);
const models=new Map(),geometryCache=new Map();
const integer=value=>BigInt(value??0);
const element=(tag,className,text)=>{const node=document.createElement(tag);node.className=className;if(text)node.textContent=text;return node;};
async function json(file){const response=await fetch(new URL(file,modelBase));if(!response.ok)throw Error('Scene asset unavailable');return response.json();}
async function loadModel(kind){
  const key=kind==='manipulator'?'omx':'nav2';
  if(!models.has(key))models.set(key,json(`${key}.json`).then(async model=>{
    await Promise.all(Object.entries(model.meshes).map(async([id,entry])=>{
      const response=await fetch(new URL(entry.file,modelBase));if(!response.ok)throw Error('Mesh unavailable');
      const buffer=await response.arrayBuffer(),geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(buffer,0,entry.vertex_count*3),3));
      const Index=entry.index_component==='uint32'?Uint32Array:Uint16Array;
      geometry.setIndex(new THREE.BufferAttribute(new Index(buffer,entry.index_byte_offset,entry.index_count),1));
      geometry.computeVertexNormals();geometry.computeBoundingSphere();geometryCache.set(`${key}/${id}`,geometry);
    }));return {key,model};
  }).catch(error=>{models.delete(key);throw error;}));
  return models.get(key);
}
function transform(object,source){object.position.fromArray(source.position||[0,0,0]);object.quaternion.fromArray(source.quaternion||[0,0,0,1]);if(source.scale)object.scale.fromArray(source.scale);}
function disposeTree(root){
  const shared=new Set(geometryCache.values());root.traverse(object=>{if(object.geometry&&!shared.has(object.geometry))object.geometry.dispose();if(object.material){for(const material of [].concat(object.material)){material.map?.dispose();material.dispose();}}});root.clear();
}
export class RecordedWorld3D {
  constructor(container,{onFallback,onSelect}={}){
    this.container=container;this.onFallback=onFallback;this.onSelect=onSelect;this.ticket=0;
    this.canvas=element('canvas','rs-play-webgl-canvas');this.canvas.tabIndex=0;this.canvas.setAttribute('role','img');
    const context=this.canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'low-power'});
    if(!context)throw Error('Use the recorded projection');
    this.renderer=new THREE.WebGLRenderer({canvas:this.canvas,context,antialias:true});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.12;
    this.scene=new THREE.Scene();this.camera=new THREE.PerspectiveCamera(38,1,.001,100);this.camera.up.set(0,0,1);
    this.controls=new OrbitControls(this.camera,this.canvas);this.controls.enableDamping=false;this.controls.maxPolarAngle=Math.PI*.485;this.controls.screenSpacePanning=true;
    this.controls.addEventListener('change',()=>this.requestRender());
    this.scene.add(new THREE.HemisphereLight(0xffffff,0x7c828c,1.9));
    this.keyLight=new THREE.DirectionalLight(0xfff5e8,2.2);this.keyLight.position.set(2,-3,5);this.scene.add(this.keyLight);
    const fill=new THREE.DirectionalLight(0xc9ddff,.9);fill.position.set(-3,2,3);this.scene.add(fill);
    this.modelRoot=new THREE.Group();this.layers=new THREE.Group();this.scene.add(this.modelRoot,this.layers);
    this.hud=element('div','rs-play-world-hud');this.modelLabel=element('strong','','');this.planLabel=element('span','rs-play-plan-label');this.planLabel.hidden=true;this.hud.append(this.modelLabel,this.planLabel);
    this.help=element('div','rs-play-world-help','Drag to orbit · scroll to zoom');
    this.toolbar=element('div','rs-play-camera-tools');this.toolbar.setAttribute('role','group');this.toolbar.setAttribute('aria-label','3D camera');
    for(const[action,label,title]of [['zoom-in','+','Zoom in'],['zoom-out','−','Zoom out'],['reset-camera','Reset','Reset camera']]){
      const button=element('button','',label);button.type='button';button.dataset.action=action;button.setAttribute('aria-label',title);button.title=title;
      button.onclick=()=>action==='reset-camera'?this.resetCamera(false):this.zoom(action==='zoom-in'?.8:1.25);this.toolbar.append(button);
    }
    this.overview=element('button','','World');this.overview.type='button';this.overview.dataset.action='world-camera';this.overview.setAttribute('aria-label','Show whole recorded world');this.overview.onclick=()=>this.resetCamera(true);this.toolbar.append(this.overview);
    this.legend=element('div','rs-play-scene-legend');this.legend.setAttribute('aria-label','Physical scene legend');this.legend.innerHTML='<span class="rs-play-trail-key">Recorded trail</span><span class="rs-play-planned-key" hidden>Planned</span>';
    this.labels=element('div','rs-play-goal-labels');
    this.mapButton=element('button','rs-play-world-map');this.mapButton.type='button';this.mapButton.setAttribute('aria-label','Show whole recorded world');this.mapButton.onclick=()=>this.resetCamera(true);
    this.mapCanvas=element('canvas','');this.mapCanvas.width=160;this.mapCanvas.height=120;this.mapCanvas.setAttribute('aria-hidden','true');this.mapButton.append(this.mapCanvas,element('span','','WORLD'));
    container.replaceChildren(this.canvas,this.hud,this.labels,this.mapButton,this.legend,this.help,this.toolbar);
    this.canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();this.onFallback?.();});
    this.canvas.addEventListener('keydown',event=>{
      if(event.key==='Home'){event.preventDefault();event.stopPropagation();this.resetCamera();}
      if(['+','=','-'].includes(event.key)){event.preventDefault();event.stopPropagation();this.zoom(event.key==='-'?1.25:.8);}
    });
    this.canvas.addEventListener('dblclick',()=>this.onSelect?.(this.arm?'end_effector_link':'robot1'));
  }
  clear(){this.ticket++;this.physical=null;this.state=null;this.frameIndex=undefined;this.planId=null;disposeTree(this.modelRoot);disposeTree(this.layers);this.labels.replaceChildren();this.nodes=new Map();this.planLabel.hidden=true;}
  async setData(physical,variantId){
    this.clear();const ticket=this.ticket;this.arm=physical.kind==='manipulator';
    const {key,model}=await loadModel(physical.kind);let gripper=null;
    if(model.gripper_recordings?.[variantId])gripper=await json(model.gripper_recordings[variantId]);
    if(ticket!==this.ticket||this.destroyed)return;
    this.physical=physical;this.model=model;this.gripper=gripper;this.nodes=new Map();this.materials=[];
    for(const source of model.nodes){
      const group=new THREE.Group();group.name=source.id;transform(group,source);group.userData.source=source;
      this.nodes.set(source.id,group);(this.nodes.get(source.parent)||this.modelRoot).add(group);
      for(const visual of source.visuals){
        const geometry=visual.mesh?geometryCache.get(`${key}/${visual.mesh}`):new THREE.BoxGeometry(...visual.primitive.size);
        const [r,g,b,a]=visual.color||[.3,.3,.3,1],material=new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(r,g,b,THREE.SRGBColorSpace),roughness:.64,metalness:visual.mesh?.startsWith('link') ? .22 : .08,flatShading:!!visual.mesh});
        material.transparent=a<1;material.opacity=a;
        const mesh=new THREE.Mesh(geometry,material);mesh.name=`${source.id}/visual`;transform(mesh,visual);group.add(mesh);
        this.materials.push({material,id:source.id,mesh:visual.mesh});
        if(source.id.startsWith('obstacle')){const edges=new THREE.LineSegments(new THREE.EdgesGeometry(geometry),new THREE.LineBasicMaterial({transparent:true,opacity:.38,toneMapped:false}));edges.name=`${source.id}/edges`;mesh.add(edges);this.materials.push({material:edges.material,id:'outline'});}
      }
    }
    if(this.arm){
      const floor=new THREE.Mesh(new THREE.PlaneGeometry(20,20),new THREE.MeshStandardMaterial({roughness:1}));floor.name='floor';floor.position.z=model.floor.position[2];this.modelRoot.add(floor);this.materials.push({material:floor.material,id:'floor'});
    }
    if(!this.arm)this.nodes.get('floor/link').position.z+=model.floor.collision_surface_z;
    const size=this.arm?1:14,divisions=this.arm?20:28;
    this.grid=new THREE.GridHelper(size,divisions,0x888888,0x888888);this.grid.rotateX(Math.PI/2);this.grid.position.z=(this.arm?0:model.floor.collision_surface_z)+.0006;this.grid.material.transparent=true;this.grid.material.opacity=.15;this.modelRoot.add(this.grid);
    this.modelLabel.textContent=model.label;this.mapButton.hidden=this.arm;this.overview.hidden=this.arm;this.toolbar.querySelector('[data-action=reset-camera]').textContent=this.arm?'Reset':'Robot';
    this.buildLayers();this.themeKey=null;this.resetCamera(!this.arm);
  }
  buildLayers(){
    this.trail=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({vertexColors:true,depthTest:false,toneMapped:false,side:THREE.DoubleSide}));this.trail.name='recorded-trail';this.trail.renderOrder=3;this.layers.add(this.trail);
    this.plan=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineDashedMaterial({dashSize:this.arm ? .008 : .06,gapSize:this.arm ? .005 : .04,depthTest:false}));this.plan.name='planned-path';this.plan.renderOrder=4;this.layers.add(this.plan);
    this.goalMarkers=[];
    const targets=this.arm?armGoalTargets(this.physical):this.physical.goals||[];
    for(const [index,target]of targets.entries()){
      const group=new THREE.Group();group.name=target.id;group.position.set(target.x,target.y,this.arm?target.z:this.model.floor.collision_surface_z+.008);
      const radius=this.arm ? .006 : .075;
      const ring=new THREE.Mesh(new THREE.TorusGeometry(radius,radius*.13,6,32),new THREE.MeshBasicMaterial({depthTest:false}));group.add(ring);
      const center=new THREE.Mesh(new THREE.SphereGeometry(radius*.62,10,8),new THREE.MeshBasicMaterial({depthTest:false}));center.visible=false;group.add(center);
      const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-radius*1.5,0,0),new THREE.Vector3(radius*1.5,0,0),new THREE.Vector3(0,0,0),new THREE.Vector3(0,-radius*1.5,0),new THREE.Vector3(0,radius*1.5,0)]),new THREE.LineBasicMaterial({depthTest:false}));group.add(line);group.renderOrder=5;
      const label=element('span','rs-play-goal-label',this.arm?String(index+1):'Goal');this.labels.append(label);
      this.layers.add(group);this.goalMarkers.push({target,group,ring,center,line,label});
    }
  }
  resetCamera(world=!this.arm){
    if(!this.physical)return;this.followRobot=!this.arm&&!world;
    if(this.arm){this.cameraNarrow=this.container.clientWidth/this.container.clientHeight<1.1;if(this.cameraNarrow)this.camera.position.set(.58,-.74,.46);else this.camera.position.set(.46,-.56,.39);this.controls.target.set(.12,0,.11);this.controls.minDistance=.18;this.controls.maxDistance=1.8;this.camera.near=.001;}
    else if(world){this.controls.target.set(0,0,.05);this.controls.minDistance=.25;this.controls.maxDistance=30;this.camera.near=.01;this.fitWorld();}
    else{
      const frame=this.state?.frame||this.physical.frames[0],pose=posesAt(this.physical,frame).find(p=>p.id===this.model.recorded_pose_node);
      const center=new THREE.Vector3(pose.x,pose.y,.07);
      this.controls.target.copy(center);this.camera.position.copy(center).add(new THREE.Vector3(.65,-.85,.72));this.controls.minDistance=.25;this.controls.maxDistance=22;this.camera.near=.01;
    }
    this.help.textContent=this.followRobot?'Following recorded pose · drag to orbit':'Drag to orbit · scroll to zoom';
    this.overview.setAttribute('aria-pressed',String(!this.arm&&world));this.toolbar.querySelector('[data-action=reset-camera]').setAttribute('aria-pressed',String(this.followRobot));this.mapButton.hidden=this.arm;this.container.dataset.camera=this.arm?'arm':world?'world':'robot';
    this.camera.updateProjectionMatrix();this.controls.update();this.requestRender();
  }
  fitWorld(){
    const b=this.physical.bounds,width=this.container.clientWidth||720,height=this.container.clientHeight||470;
    this.camera.aspect=width/height;this.camera.updateProjectionMatrix();
    const direction=new THREE.Vector3(5.4,-7.6,7.8).normalize(),target=this.controls.target;
    this.camera.position.copy(target).add(direction);this.camera.lookAt(target);this.camera.updateMatrixWorld();
    const right=new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld,0),up=new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld,1),tan=Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2));
    let distance=0;
    for(const x of [b.min_x,b.max_x])for(const y of [b.min_y,b.max_y])for(const z of [this.model.floor.collision_surface_z,.8]){
      const offset=new THREE.Vector3(x,y,z).sub(target),depth=offset.dot(direction);
      distance=Math.max(distance,depth+Math.abs(offset.dot(right))/(tan*this.camera.aspect*.82),depth+Math.abs(offset.dot(up))/(tan*.78));
    }
    this.camera.position.copy(target).addScaledVector(direction,distance);this.camera.lookAt(target);
  }
  zoom(factor){const delta=this.camera.position.clone().sub(this.controls.target);delta.multiplyScalar(factor);delta.clampLength(this.controls.minDistance,this.controls.maxDistance);this.camera.position.copy(this.controls.target).add(delta);this.controls.update();this.requestRender();}
  theme(){
    const style=getComputedStyle(this.container),get=name=>style.getPropertyValue('--'+name).trim(),key=[get('surface'),get('line'),get('ink')].join('|');if(key===this.themeKey)return false;this.themeKey=key;
    this.palette={surface:new THREE.Color(get('surface')),line:new THREE.Color(get('line')),blue:new THREE.Color(get('chart-blue')),green:new THREE.Color(get('chart-green')),accent:new THREE.Color(get('accent')),muted:new THREE.Color(get('muted')),floor:new THREE.Color(get('rs-scene-floor')),wall:new THREE.Color(get('rs-scene-wall')),trail:new THREE.Color(get('rs-scene-trail')),planned:new THREE.Color(get('rs-scene-planned'))};
    this.scene.background=this.palette.surface;
    for(const {material,id}of this.materials||[]){if(id.startsWith('floor'))material.color.copy(this.palette.floor);else if(id==='outline')material.color.copy(this.palette.muted);else if(id.startsWith('obstacle'))material.color.copy(id.startsWith('obstacle4')||id.startsWith('obstacle5')?this.palette.blue:this.palette.wall);}
    this.grid?.material.color.copy(this.palette.muted);this.plan?.material.color.copy(this.palette.planned);return true;
  }
  update({state,cursor,goalProgress,selected}){
    if(!this.physical)return;this.state=state;this.cursor=cursor;this.goalProgress=goalProgress;
    const themeChanged=this.theme(),frameChanged=this.frameIndex!==state.index;this.frameIndex=state.index;
    if(frameChanged){
      const joints=new Map((state.frame?.joints||[]).map(joint=>[joint.name,joint.position]));
      const finger=this.gripper?.frames?.[state.index];if(finger&&finger.source_index===state.frame?.source_index&&finger.time_ns===state.frame?.time_ns){joints.set('gripper_left_joint',finger.left);joints.set('gripper_right_joint',finger.right);}
      for(const source of this.model.nodes){
        const group=this.nodes.get(source.id);if(this.arm){if(!source.parent)group.visible=!!state.frame;transform(group,source);const joint=source.joint;
          if(joint&&joints.has(joint.name)){const value=joints.get(joint.name)-(joint.reference||0),axis=new THREE.Vector3(...joint.axis);if(joint.type==='slide')group.position.add(axis.multiplyScalar(value).applyQuaternion(group.quaternion));else{
            const rotation=new THREE.Quaternion().setFromAxisAngle(axis,value),anchor=new THREE.Vector3(...joint.position);group.position.add(anchor.clone().sub(anchor.clone().applyQuaternion(rotation)).applyQuaternion(group.quaternion));group.quaternion.multiply(rotation);
          }}
        }
      }
      if(!this.arm){const robot=this.nodes.get(this.model.recorded_pose_node),pose=posesAt(this.physical,state.frame).find(pose=>pose.id===this.model.recorded_pose_node);robot.visible=!!pose;if(pose){robot.position.set(pose.x,pose.y,pose.z);robot.quaternion.fromArray(pose.quaternion);if(this.followRobot){const target=new THREE.Vector3(pose.x,pose.y,.07),delta=target.clone().sub(this.controls.target);this.camera.position.add(delta);this.controls.target.copy(target);this.controls.update();}}}
      this.canvas.dataset.frameIndex=state.index;this.canvas.dataset.frameTime=state.frame?.time_ns||'';this.canvas.dataset.jointPositions=JSON.stringify(Object.fromEntries(joints));
    }
    if(frameChanged||themeChanged)this.updateTrail();if(!this.arm)this.drawMap();
    const plan=(this.physical.planned_paths||[]).filter(path=>integer(path.time_ns)<integer(cursor)).at(-1);
    if(plan?.id!==this.planId){this.planId=plan?.id;this.plan.visible=!!plan;this.planLabel.hidden=!plan;this.legend.querySelector('.rs-play-planned-key').hidden=!plan;this.planLabel.textContent=plan?.label||'';if(plan){this.plan.geometry.dispose();this.plan.geometry=new THREE.BufferGeometry().setFromPoints(plan.points.map(p=>new THREE.Vector3(p.x,p.y,p.z??.008)));this.plan.computeLineDistances();}}
    const states=new Map(goalProgress.map(goal=>[goal.goal_id,goal.status]));
    for(const marker of this.goalMarkers){
      const status=states.get(marker.target.id)||'pending',visible=this.arm?!!state.frame:integer(marker.target.time_ns)<integer(cursor);marker.group.visible=visible;marker.label.hidden=!visible;
      marker.center.visible=status==='succeeded';const color=status==='succeeded'?this.palette.green:status==='executing'?this.palette.blue:this.palette.planned;
      marker.ring.material.color.copy(color);marker.center.material.color.copy(color);marker.line.material.color.copy(color);marker.label.dataset.state=status;
    }
    this.canvas.setAttribute('aria-label',`${this.model.label}, 3D recorded physical scene. Measured pose ${state.index+1} of ${this.physical.frames.length}. Drag to orbit, use plus or minus to zoom, Home to reset.`);
    this.requestRender();
  }
  updateTrail(){
    const positions=[],colors=[],id=this.arm?'end_effector_link':this.model.recorded_pose_node,radius=this.arm ? .0016 : .025;let previous=null;
    for(let index=0;index<=this.state.index;index++){
      const frame=this.physical.frames[index],pose=posesAt(this.physical,frame).find(pose=>pose.id===id);if(!pose)continue;
      const current=new THREE.Vector3(pose.x,pose.y,this.arm?pose.z:this.model.floor.collision_surface_z+.004);
      if(previous&&current.distanceToSquared(previous)>1e-14){
        const axis=current.clone().sub(previous).normalize(),u=new THREE.Vector3(0,0,1);if(Math.abs(axis.z)>.95)u.set(0,1,0);u.cross(axis).normalize().multiplyScalar(radius);const v=axis.clone().cross(u);
        const age=Number(integer(this.state.frame.time_ns)-integer(frame.time_ns))/1e9,color=this.palette.floor.clone().lerp(this.palette.trail,Math.max(this.arm ? .55 : .8,Math.exp(-age/5)));
        for(let side=0;side<6;side++){
          const a=side*Math.PI/3,b=(side+1)*Math.PI/3,offsetA=u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v,Math.sin(a)),offsetB=u.clone().multiplyScalar(Math.cos(b)).addScaledVector(v,Math.sin(b));
          const quad=[previous.clone().add(offsetA),current.clone().add(offsetB),current.clone().add(offsetA),previous.clone().add(offsetA),previous.clone().add(offsetB),current.clone().add(offsetB)];
          for(const point of quad){positions.push(point.x,point.y,point.z);colors.push(color.r,color.g,color.b);}
        }
      }previous=current;
    }
    this.trail.geometry.dispose();this.trail.geometry=new THREE.BufferGeometry();this.trail.geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));this.trail.geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  }
  drawMap(){
    const ctx=this.mapCanvas.getContext('2d'),style=getComputedStyle(this.container),color=name=>style.getPropertyValue('--'+name).trim(),b=this.physical.bounds;
    const scale=Math.min(146/(b.max_x-b.min_x),106/(b.max_y-b.min_y)),point=p=>({x:80+(p.x-(b.min_x+b.max_x)/2)*scale,y:60-(p.y-(b.min_y+b.max_y)/2)*scale});
    ctx.fillStyle=color('paper');ctx.fillRect(0,0,160,120);const poses=posesAt(this.physical,this.state.frame);
    for(const object of this.physical.objects){const pose=poses.find(p=>p.id===object.id);if(!pose||object.kind!=='obstacle')continue;const p=point(pose);ctx.fillStyle=color('line');ctx.fillRect(p.x-object.size[0]*scale/2,p.y-object.size[1]*scale/2,object.size[0]*scale,object.size[1]*scale);}
    ctx.strokeStyle=color('chart-green');ctx.lineWidth=1.5;ctx.beginPath();
    for(let i=0;i<=this.state.index;i++){const pose=posesAt(this.physical,this.physical.frames[i]).find(p=>p.id===this.model.recorded_pose_node);if(!pose)continue;const p=point(pose);i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);}ctx.stroke();
    for(const goal of this.physical.goals||[]){if(integer(goal.time_ns)>=integer(this.cursor))continue;const p=point(goal);ctx.strokeStyle=color('accent');ctx.lineWidth=1;ctx.beginPath();ctx.arc(p.x,p.y,3,0,Math.PI*2);ctx.stroke();}
    const robot=poses.find(p=>p.id===this.model.recorded_pose_node);if(robot){const p=point(robot);ctx.fillStyle=color('chart-blue');ctx.beginPath();ctx.arc(p.x,p.y,3,0,Math.PI*2);ctx.fill();ctx.strokeStyle=color('chart-blue');ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+Math.cos(robot.yaw)*7,p.y-Math.sin(robot.yaw)*7);ctx.stroke();}
  }
  resize(){const width=this.container.clientWidth,height=this.container.clientHeight;if(!width||!height)return;if(this.width!==width||this.height!==height){this.width=width;this.height=height;this.renderer.setSize(width,height,false);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();if(this.arm&&this.cameraNarrow!==(width/height<1.1))this.resetCamera();else if(!this.arm&&!this.followRobot){this.fitWorld();this.controls.update();}this.requestRender();}}
  requestRender(){if(this.scheduled||this.destroyed)return;this.scheduled=requestAnimationFrame(()=>{this.scheduled=null;if(this.destroyed||this.container.hidden)return;this.resize();this.renderer.render(this.scene,this.camera);this.positionLabels();});}
  positionLabels(){
    const occupied=[];
    for(const marker of this.goalMarkers||[]){
      if(!marker.group.visible)continue;const p=marker.group.position.clone().project(this.camera);
      if(p.z>1||p.z< -1||Math.abs(p.x)>1.1||Math.abs(p.y)>1.1){marker.label.hidden=true;continue;}
      const width=Math.max(21,marker.label.offsetWidth),anchor={x:(p.x+1)*this.width/2+9,y:(1-p.y)*this.height/2-26};
      let position;
      const candidates=[[0,0],[0,-25],[-25,0],[25,0],[0,25],[-25,-25],[25,-25],[-25,25],[25,25],[0,-50]];
      for(const [dx,dy]of candidates){const x=Math.max(8,Math.min(this.width-width-8,anchor.x+dx)),y=Math.max(62,Math.min(this.height-74,anchor.y+dy));if(!occupied.some(a=>Math.abs(a.x-x)<Math.max(a.width,width)+3&&Math.abs(a.y-y)<24)){position={x,y,width};break;}}
      if(!position)position={x:8,y:65+occupied.length*25,width};occupied.push(position);marker.label.hidden=false;marker.label.style.transform=`translate(${position.x}px,${position.y}px)`;
    }
  }
  destroy(){this.destroyed=true;this.clear();cancelAnimationFrame(this.scheduled);this.controls.dispose();this.renderer.dispose();this.container.replaceChildren();}
}
