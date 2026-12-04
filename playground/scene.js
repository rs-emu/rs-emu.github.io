// SPDX-License-Identifier: Apache-2.0
// Coordinates are sampled from recorded plant frames, never integrated here.
const integer = value => {try{return BigInt(value ?? 0);}catch{return 0n;}};
export function sceneAt(physical, cursor, sourceSeq) {
  const frames = physical?.frames || [], time = integer(cursor);
  if (!frames.length || time < integer(frames[0].time_ns)) return {index:-1,frame:null,status:'before',age_ns:null};
  let low = 0, high = frames.length - 1;
  while (low < high) {const middle = Math.ceil((low+high)/2);if(integer(frames[middle].time_ns) <= time)low=middle;else high=middle-1;}
  while(low>=0&&integer(frames[low].time_ns)===time&&!(frames[low].source_seq!==undefined&&sourceSeq!==undefined&&integer(frames[low].source_seq)<=integer(sourceSeq)))low--;
  if(low<0)return {index:-1,frame:null,status:'before',age_ns:null};
  const frame = frames[low];
  return {index:low,frame,status:time>integer(frames.at(-1).time_ns)?'after':'sampled',age_ns:String(time-integer(frame.time_ns))};
}
export function posesAt(physical, frame) {
  if (!frame) return [];
  const poses=Array.isArray(frame.poses)?frame.poses:(frame.transforms || []).map((transform,index) => ({id:physical.objects[index]?.id,x:transform[0],y:transform[1],z:transform[2],quaternion:transform.slice(3,7)}));
  return poses.concat((physical.objects||[]).filter(object=>object.pose&&!poses.some(pose=>pose.id===object.id)).map(object=>({...object.pose,id:object.id})));
}
// Target markers use the recorded task's planned endpoints, separate from measured poses.
export function armGoalTargets(physical) {
  return (physical?.planned_paths||[]).filter(path=>path.points?.length).map((path,index)=>({...path.points.at(-1),id:`goal${index+1}`,number:index+1}));
}
// Projection changes the view of supplied world coordinates, never the pose.
export function projectPoint(pose, view='top') {
  if(!Number.isFinite(pose?.x)||!Number.isFinite(pose?.y))return null;
  if(view==='top')return {x:pose.x,y:pose.y,depth:pose.z??0};
  if(!Number.isFinite(pose.z))return null;
  if(view==='side')return {x:pose.x,y:pose.z,depth:-pose.y};
  const across=(pose.x-pose.y)/Math.SQRT2,away=(pose.x+pose.y)/Math.SQRT2;
  return {x:across,y:pose.z*Math.sqrt(3)/2-away/2,depth:away*Math.sqrt(3)/2+pose.z/2};
}
export function boxCorners(pose,size) {
  if(!Array.isArray(size)||size.length!==3||!size.every(value=>Number.isFinite(value)&&value>0)||!pose?.quaternion)return [];
  const [qx,qy,qz,qw]=pose.quaternion,points=[];
  for(const x of [-size[0]/2,size[0]/2])for(const y of [-size[1]/2,size[1]/2])for(const z of [-size[2]/2,size[2]/2]){
    const tx=2*(qy*z-qz*y),ty=2*(qz*x-qx*z),tz=2*(qx*y-qy*x);
    points.push({x:pose.x+x+qw*tx+qy*tz-qz*ty,y:pose.y+y+qw*ty+qz*tx-qx*tz,z:pose.z+z+qw*tz+qx*ty-qy*tx});
  }
  return points;
}
function projectedBounds(physical,view) {
  let min_x=Infinity,max_x=-Infinity,min_y=Infinity,max_y=-Infinity;
  for(const frame of physical?.frames||[])for(const pose of posesAt(physical,frame)){
    const object=physical.objects.find(item=>item.id===pose.id),points=[pose,...boxCorners(pose,object?.size)];
    for(const source of points){const point=projectPoint(source,view);if(!point)continue;min_x=Math.min(min_x,point.x);max_x=Math.max(max_x,point.x);min_y=Math.min(min_y,point.y);max_y=Math.max(max_y,point.y);}
  }
  for(const path of physical?.planned_paths||[])for(const pose of path.points){const point=projectPoint(pose,view);if(point){min_x=Math.min(min_x,point.x);max_x=Math.max(max_x,point.x);min_y=Math.min(min_y,point.y);max_y=Math.max(max_y,point.y);}}
  if(!Number.isFinite(min_x))return {min_x:-.25,max_x:.25,min_y:-.25,max_y:.25};
  const pad=Math.max(max_x-min_x,max_y-min_y,.1)*.18;
  return {min_x:min_x-pad,max_x:max_x+pad,min_y:min_y-pad,max_y:max_y+pad};
}
function heading(pose) {
  if(Number.isFinite(pose.yaw))return pose.yaw;
  if(pose.quaternion?.length===4){const [x,y,z,w]=pose.quaternion;return Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z));}
  return null;
}
const element = (tag,className,text) => {const e=document.createElement(tag);e.className=className;if(text!==undefined)e.textContent=text;return e;};
export class RecordedScene {
  constructor(container,{onSelect,reducedMotion=false}={}) {
    this.container=container;this.onSelect=onSelect;this.reducedMotion=reducedMotion;this.cursor='0';this.selected=null;this.hits=[];this.mode='flat';this.near=false;this.loadTicket=0;
    this.canvas=element('canvas','rs-play-world-canvas');this.canvas.tabIndex=0;this.canvas.setAttribute('role','img');this.canvas.setAttribute('aria-label','Recorded physical scene, top view');
    this.views=element('div','rs-play-world-views');this.views.hidden=true;this.views.setAttribute('role','group');this.views.setAttribute('aria-label','Physical scene view');
    for(const [view,label]of [['3d','3D'],['side','Side · X/Z'],['top','Top · X/Y']]){const button=element('button','',label);button.type='button';button.dataset.view=view;button.onclick=()=>this.setView(view,true);this.views.append(button);}
    this.readout=element('div','rs-play-world-readout');this.objects=element('div','rs-play-world-objects');this.joints=element('div','rs-play-world-joints');this.joints.hidden=true;
    this.viewport=element('div','rs-play-world-viewport');this.glHost=element('div','rs-play-world-3d');this.glHost.hidden=true;
    this.viewport.append(this.canvas,this.glHost);container.replaceChildren(this.views,this.viewport,this.readout,this.objects,this.joints);
    this.visibility=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){this.near=true;this.visibility.disconnect();this.ensure3D();}},{rootMargin:'300px'});this.visibility.observe(container);
    this.small=matchMedia('(max-width: 340px)');this.sizeChange=()=>{if(!this.userView){this.mode=this.small.matches?'flat':'3d';this.ensure3D();this.draw();}};this.small.addEventListener('change',this.sizeChange);
    this.resize=new ResizeObserver(()=>this.draw());this.resize.observe(container);
    this.canvas.addEventListener('click',event=>{const rect=this.canvas.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;const hit=this.hits.find(item=>Math.hypot(item.x-x,item.y-y)<Math.max(item.radius,20));if(hit)this.select(hit.id);});
    this.media=matchMedia('(prefers-color-scheme: dark)');this.themeChange=()=>this.draw();this.media.addEventListener('change',this.themeChange);
    this.themeObserver=new MutationObserver(()=>this.draw());this.themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }
  setData(physical,variantId) {
    this.physical=physical;this.variantId=variantId;this.loadTicket++;this.webgl?.clear();this.loadedPhysical=null;this.userView=false;this.mode=this.small.matches?'flat':'3d';this.goalProgress=[];this.selected=null;this.objects.replaceChildren();this.view=physical?.kind==='manipulator'?'side':'top';this.views.hidden=!physical;this.views.querySelector('[data-view=side]').hidden=physical?.kind!=='manipulator';this.joints.hidden=true;this.joints.replaceChildren();
    for(const object of physical?.objects || []) {
      if(object.kind==='obstacle'||object.kind==='body'&&physical?.kind!=='manipulator')continue;
      const button=element('button','',object.label||object.id);button.type='button';button.dataset.sceneObject=object.id;button.setAttribute('aria-pressed','false');button.onclick=()=>this.select(object.id);this.objects.append(button);
    }
    this.bounds=this.getBounds();this.ensure3D();this.draw();
  }
  select(id){this.selected=this.selected===id?null:id;for(const button of this.objects.children)button.setAttribute('aria-pressed',String(button.dataset.sceneObject===this.selected));this.onSelect?.(this.physical?.objects.find(item=>item.id===this.selected)||null);this.draw();}
  getBounds() {
    if(this.physical?.kind==='manipulator')return projectedBounds(this.physical,this.view);
    const b=this.physical?.bounds;if(b && [b.min_x,b.max_x,b.min_y,b.max_y].every(Number.isFinite))return b;
    let min_x=Infinity,max_x=-Infinity,min_y=Infinity,max_y=-Infinity;
    for(const frame of this.physical?.frames || [])for(const pose of posesAt(this.physical,frame))if(Number.isFinite(pose.x)&&Number.isFinite(pose.y)){const object=this.physical.objects.find(item=>item.id===pose.id),r=Array.isArray(object?.size)?Math.max(object.size[0]||0,object.size[1]||0)/2:object?.radius||0;min_x=Math.min(min_x,pose.x-r);max_x=Math.max(max_x,pose.x+r);min_y=Math.min(min_y,pose.y-r);max_y=Math.max(max_y,pose.y+r);}
    if(!Number.isFinite(min_x))return {min_x:-1,max_x:1,min_y:-1,max_y:1};
    const span=Math.max(max_x-min_x,max_y-min_y,.5),pad=span*.2;
    return {min_x:min_x-pad,max_x:max_x+pad,min_y:min_y-pad,max_y:max_y+pad};
  }
  update(cursor,activeHost,sourceSeq,goalProgress=[]) {this.cursor=String(cursor);this.activeHost=activeHost;this.sourceSeq=sourceSeq;this.goalProgress=goalProgress;this.draw();}
  setView(view,user=false){
    this.userView=user;if(view==='3d'){this.mode='3d';this.ensure3D();}else{this.mode='flat';this.view=view;this.bounds=this.getBounds();}this.draw();
  }
  async ensure3D(){
    if(!this.near||!this.physical||this.mode!=='3d'||this.failed3D||this.loading3D||this.loadedPhysical===this.physical)return;
    const ticket=this.loadTicket;this.loading3D=true;this.container.dataset.sceneLoading='true';
    try{
      if(!this.webgl){const {RecordedWorld3D}=await import('./scene-webgl.js');if(this.destroyed)return;this.webgl=new RecordedWorld3D(this.glHost,{onFallback:()=>this.fallback3D(),onSelect:id=>this.select(id)});}
      if(ticket!==this.loadTicket)return;
      await this.webgl.setData(this.physical,this.variantId);
      if(ticket===this.loadTicket)this.loadedPhysical=this.physical;
    }catch(_){this.fallback3D();}
    finally{this.loading3D=false;delete this.container.dataset.sceneLoading;if(!this.destroyed){this.draw();if(ticket!==this.loadTicket)this.ensure3D();}}
  }
  fallback3D(){this.failed3D=true;this.mode='flat';this.views.querySelector('[data-view="3d"]').hidden=true;this.draw();}
  draw(){
    this.drawFlat();if(!this.state)return;
    const active=this.mode==='3d'&&this.loadedPhysical===this.physical&&!this.failed3D;
    this.canvas.hidden=active;this.glHost.hidden=!active;
    this.container.dataset.renderer=active?'webgl':'canvas';this.container.dataset.projection=active?'3d':this.view;
    for(const button of this.views.children)button.setAttribute('aria-pressed',String(button.dataset.view===(active?'3d':this.view)));
    if(active){this.webgl.update({state:this.state,cursor:this.cursor,goalProgress:this.goalProgress,selected:this.selected});this.webgl.resize();}
  }
  drawFlat() {
    if(!this.canvas?.isConnected)return;
    const width=this.container.clientWidth;if(!width)return;
    const height=width<450?360:470,dpr=Math.min(devicePixelRatio||1,2),canvas=this.canvas;
    if(canvas.width!==Math.round(width*dpr)||canvas.height!==height*dpr){canvas.width=Math.round(width*dpr);canvas.height=height*dpr;}
    const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
    const style=getComputedStyle(this.container),color=name=>style.getPropertyValue('--'+name).trim();
    const palette=['chart-blue','chart-orange','chart-green','chart-purple'].map(color),ink=color('ink'),muted=color('muted'),line=color('line');
    ctx.fillStyle=color('surface');ctx.fillRect(0,0,width,height);ctx.font='11px '+(style.getPropertyValue('--font-mono')||'monospace');
    const state=sceneAt(this.physical,this.cursor,this.sourceSeq);this.state=state;this.hits=[];
    const arm=this.physical?.kind==='manipulator',viewLabel=arm?(this.view==='oblique'?'projected 3D':this.view==='side'?'side view':'top view'):'top view';
    this.container.dataset.projection=arm?this.view:'top';for(const button of this.views.children)button.setAttribute('aria-pressed',String(button.dataset.view===this.view));
    this.container.dataset.goalStates=(this.goalProgress||[]).map(goal=>goal.status).join(',');this.container.dataset.visibleGoals='0';this.container.dataset.succeededGoals='0';
    this.container.dataset.frameIndex=state.index;this.container.dataset.frameTime=state.frame?.time_ns||'';this.container.dataset.frameStatus=state.status;
    if(!state.frame){const message=this.physical?.frames?.length?'The first physical sample has not been reached.':'No physical samples in this recording.';ctx.fillStyle=muted;ctx.textAlign='center';ctx.fillText(message,width/2,height/2);this.readout.textContent='Recorded coordinates appear when their sample time is reached.';this.joints.hidden=true;this.joints.replaceChildren();canvas.setAttribute('aria-label',`Recorded physical scene, ${viewLabel}. ${message}`);return;}
    if(arm){this.drawArm(ctx,{width,height,state,color,palette,ink,muted,line,viewLabel});return;}
    const b=this.bounds||this.getBounds(),pad=38,scale=Math.min((width-2*pad)/Math.max(b.max_x-b.min_x,.001),(height-2*pad)/Math.max(b.max_y-b.min_y,.001));
    const centerX=(b.min_x+b.max_x)/2,centerY=(b.min_y+b.max_y)/2,point=pose=>({x:width/2+(pose.x-centerX)*scale,y:height/2-(pose.y-centerY)*scale});
    const target=Math.max((b.max_x-b.min_x)/7,(b.max_y-b.min_y)/7),power=10**Math.floor(Math.log10(target||1)),grid=[1,2,5,10].map(value=>value*power).find(value=>value>=target)||power;
    ctx.strokeStyle=line;ctx.lineWidth=1;ctx.fillStyle=muted;ctx.textAlign='center';
    for(let x=Math.ceil(b.min_x/grid)*grid;x<=b.max_x;x+=grid){const p=point({x,y:0});ctx.beginPath();ctx.moveTo(p.x,pad/2);ctx.lineTo(p.x,height-pad/2);ctx.stroke();ctx.fillText(String(Number(x.toFixed(3))),p.x,height-8);}
    ctx.textAlign='left';for(let y=Math.ceil(b.min_y/grid)*grid;y<=b.max_y;y+=grid){const p=point({x:0,y});ctx.beginPath();ctx.moveTo(pad/2,p.y);ctx.lineTo(width-pad/2,p.y);ctx.stroke();ctx.fillText(String(Number(y.toFixed(3))),5,p.y-4);}
    const objects=this.physical.objects||[],poses=posesAt(this.physical,state.frame),byId=new Map(poses.map(p=>[p.id,p]));
    // Trail opacity follows the age of past measured poses at this cursor.
    for(const object of objects){
      if(object.kind!=='robot')continue;
      let previous=null;
      for(let i=0;i<=state.index;i++){
        const frame=this.physical.frames[i],pose=posesAt(this.physical,frame).find(item=>item.id===object.id);
        if(!pose)continue;const p=point(pose),age=Number(integer(this.cursor)-integer(frame.time_ns))/1e9;
        if(previous){ctx.globalAlpha=Math.max(.1,.85*Math.exp(-Math.max(0,age)/5));ctx.strokeStyle=palette[0];ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(previous.x,previous.y);ctx.lineTo(p.x,p.y);ctx.stroke();}previous=p;
      }
      ctx.globalAlpha=1;
    }
    const goals=(this.physical.goals||[]).filter(goal=>integer(goal.time_ns)<integer(this.cursor));this.container.dataset.visibleGoals=goals.length;
    for(const goal of goals){const p=point(goal);ctx.strokeStyle=color('accent');ctx.fillStyle=color('paper');ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,8,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(p.x-13,p.y);ctx.lineTo(p.x+13,p.y);ctx.moveTo(p.x,p.y-13);ctx.lineTo(p.x,p.y+13);ctx.stroke();ctx.fillStyle=color('accent');ctx.textAlign='left';ctx.fillText(goal.label||'Goal',p.x+14,p.y-11);}
    for(const [index,object]of objects.entries()){
      const pose=byId.get(object.id);if(!pose||!Number.isFinite(pose.x)||!Number.isFinite(pose.y))continue;
      const p=point(pose),angle=heading(pose),active=object.id===this.selected||!!object.host&&object.host===this.activeHost,c=palette[index%palette.length];
      const radius=Number.isFinite(object.radius)?Math.max(4,object.radius*scale):7;
      ctx.save();ctx.translate(p.x,p.y);if(angle!==null)ctx.rotate(-angle);
      ctx.fillStyle=object.kind==='obstacle'?color('line'):c;ctx.strokeStyle=active?color('accent'):ink;ctx.lineWidth=active?2.5:1;
      if(object.kind==='robot'&&object.source_collision_size){const [w,h]=object.source_collision_size,offset=object.source_collision_pose||[0,0];ctx.fillRect((offset[0]-w/2)*scale,-(offset[1]+h/2)*scale,w*scale,h*scale);ctx.strokeRect((offset[0]-w/2)*scale,-(offset[1]+h/2)*scale,w*scale,h*scale);ctx.beginPath();ctx.arc(0,0,Math.max(radius,8),0,Math.PI*2);ctx.stroke();}
      else if(Array.isArray(object.size)&&Number.isFinite(object.size[0])&&Number.isFinite(object.size[1])){const w=object.size[0]*scale,h=object.size[1]*scale;ctx.fillRect(-w/2,-h/2,w,h);ctx.strokeRect(-w/2,-h/2,w,h);}else {ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fill();ctx.stroke();}
      if(angle!==null && object.kind!=='obstacle'){ctx.strokeStyle=ink;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(Math.max(radius,8)+10,0);ctx.lineTo(Math.max(radius,8)+5,-4);ctx.moveTo(Math.max(radius,8)+10,0);ctx.lineTo(Math.max(radius,8)+5,4);ctx.stroke();}
      ctx.restore();
      if(active){ctx.strokeStyle=color('accent');ctx.lineWidth=1;ctx.beginPath();ctx.arc(p.x,p.y,radius+7,0,Math.PI*2);ctx.stroke();}
      if(object.kind!=='obstacle'){ctx.fillStyle=ink;ctx.textAlign='center';ctx.fillText(object.label||object.id,p.x,Math.max(16,p.y-Math.max(radius,8)-17));}
      this.hits.push({id:object.id,x:p.x,y:p.y,radius});
      if(object.parent&&byId.has(object.parent)){const parent=point(byId.get(object.parent));ctx.strokeStyle=c;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(parent.x,parent.y);ctx.stroke();}
    }
    ctx.fillStyle=muted;ctx.textAlign='right';ctx.fillText(this.physical.units?`World coordinates (${this.physical.units})`:'Recorded world coordinates',width-12,16);
    const age=Number(integer(state.age_ns))/1000000;
    this.readout.textContent=`Measured pose ${state.index+1} / ${this.physical.frames.length} · ${age.toFixed(1)} ms before cursor`;this.readout.title=`Source sample ${state.frame.source_index} · ${state.frame.time_ns} ns`;
    canvas.setAttribute('aria-label',`Recorded physical scene, top view. ${this.readout.textContent}. ${poses.map(p=>`${objects.find(o=>o.id===p.id)?.label||p.id}: x ${p.x}, y ${p.y}`).join('; ')}`);
  }
  drawArm(ctx,{width,height,state,color,palette,ink,muted,line,viewLabel}) {
    const b=this.bounds,pad=42,scale=Math.min((width-2*pad)/Math.max(b.max_x-b.min_x,.001),(height-2*pad)/Math.max(b.max_y-b.min_y,.001));
    const centerX=(b.min_x+b.max_x)/2,centerY=(b.min_y+b.max_y)/2;
    const screen=projected=>({x:width/2+(projected.x-centerX)*scale,y:height/2-(projected.y-centerY)*scale}),point=pose=>{const projected=projectPoint(pose,this.view);return projected?{...screen(projected),depth:projected.depth}:null;};
    const target=Math.max((b.max_x-b.min_x)/5,(b.max_y-b.min_y)/5),power=10**Math.floor(Math.log10(target||1)),grid=[1,2,5,10].map(value=>value*power).find(value=>value>=target)||power;
    ctx.strokeStyle=line;ctx.lineWidth=1;ctx.fillStyle=muted;ctx.textAlign='center';
    for(let x=Math.ceil(b.min_x/grid)*grid;x<=b.max_x;x+=grid){const p=screen({x,y:0});ctx.beginPath();ctx.moveTo(p.x,28);ctx.lineTo(p.x,height-25);ctx.stroke();ctx.fillText(String(Number(x.toFixed(3))),p.x,height-9);}
    ctx.textAlign='left';for(let y=Math.ceil(b.min_y/grid)*grid;y<=b.max_y;y+=grid){const p=screen({x:0,y});ctx.beginPath();ctx.moveTo(24,p.y);ctx.lineTo(width-20,p.y);ctx.stroke();ctx.fillText(String(Number(y.toFixed(3))),5,p.y-4);}
    if(this.view!=='top'){
      const left=point({x:-.075,y:0,z:0}),right=point({x:.4,y:0,z:0});
      ctx.strokeStyle=muted;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(left.x,left.y+2);ctx.lineTo(right.x,right.y+2);ctx.stroke();
      ctx.fillStyle=muted;ctx.textAlign='left';ctx.fillText('Floor · z = 0 m',Math.max(12,left.x),Math.min(height-18,left.y+22));
    }
    const objects=this.physical.objects||[],poses=posesAt(this.physical,state.frame),byId=new Map(poses.map(pose=>[pose.id,pose])),parents=new Set(objects.map(object=>object.parent).filter(Boolean)),tips=objects.filter(object=>object.parent&&!parents.has(object.id));
    const plan=(this.physical.planned_paths||[]).filter(path=>integer(path.time_ns)<integer(this.cursor)).at(-1);
    this.container.dataset.planId=plan?.id||'';
    if(plan){ctx.strokeStyle=palette[1];ctx.lineWidth=1.5;ctx.setLineDash([5,5]);ctx.beginPath();let begun=false;for(const pose of plan.points){const p=point(pose);if(!p)continue;if(begun)ctx.lineTo(p.x,p.y);else{ctx.moveTo(p.x,p.y);begun=true;}}ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=palette[1];ctx.textAlign='right';ctx.fillText(plan.label,width-15,width<450?38:20);}
    for(const tip of tips){
      let previous=null;
      for(let i=0;i<=state.index;i++){const frame=this.physical.frames[i],pose=posesAt(this.physical,frame).find(item=>item.id===tip.id),p=pose&&point(pose);if(!p)continue;const age=Number(integer(this.cursor)-integer(frame.time_ns))/1e9;if(previous){ctx.strokeStyle=palette[2];ctx.globalAlpha=Math.max(.08,.7*Math.exp(-Math.max(0,age)/4));ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(previous.x,previous.y);ctx.lineTo(p.x,p.y);ctx.stroke();}previous=p;}
      ctx.globalAlpha=1;
    }
    const targets=armGoalTargets(this.physical),groups=[],states=new Map((this.goalProgress||[]).map(goal=>[goal.goal_id,goal.status]));
    this.container.dataset.visibleGoals=targets.length;this.container.dataset.succeededGoals=targets.filter(goal=>states.get(goal.id)==='succeeded').length;
    for(const target of targets){const anchor=point(target);if(!anchor)continue;const group=groups.find(group=>Math.hypot(group.anchor.x-anchor.x,group.anchor.y-anchor.y)<12);if(group)group.targets.push(target);else groups.push({anchor,targets:[target]});}
    for(const group of groups){
      const {anchor}=group;ctx.strokeStyle=muted;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(anchor.x-3,anchor.y);ctx.lineTo(anchor.x+3,anchor.y);ctx.moveTo(anchor.x,anchor.y-3);ctx.lineTo(anchor.x,anchor.y+3);ctx.stroke();
      for(const [index,goal]of group.targets.entries()){
        const status=states.get(goal.id)||'pending',x=Math.max(12,Math.min(width-12,anchor.x+22+(index-(group.targets.length-1)/2)*23)),y=Math.max(45,anchor.y-28);
        ctx.globalAlpha=.55;ctx.strokeStyle=line;ctx.beginPath();ctx.moveTo(anchor.x,anchor.y);ctx.lineTo(x,y+9);ctx.stroke();ctx.globalAlpha=1;
        ctx.strokeStyle=status==='succeeded'?palette[2]:status==='executing'?palette[0]:muted;ctx.fillStyle=status==='succeeded'?palette[2]:color('paper');ctx.lineWidth=status==='executing'?2.5:1.5;
        ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle=status==='succeeded'?color('paper'):status==='executing'?palette[0]:muted;ctx.textAlign='center';ctx.fillText(String(goal.number),x,y+4);
      }
    }
    const segments=[];
    for(const object of objects){const pose=byId.get(object.id),parent=byId.get(object.parent),p=pose&&point(pose),q=parent&&point(parent);if(p&&q)segments.push({object,p,q,depth:(p.depth+q.depth)/2});}
    segments.sort((a,b)=>a.depth-b.depth);
    for(const {object,p,q}of segments){ctx.strokeStyle=object.id===this.selected||object.host&&object.host===this.activeHost?color('accent'):palette[0];ctx.lineWidth=8;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(p.x,p.y);ctx.stroke();}
    const ordered=objects.map(object=>({object,pose:byId.get(object.id),p:point(byId.get(object.id))})).filter(item=>item.p).sort((a,b)=>a.p.depth-b.p.depth);
    for(const {object,pose,p}of ordered){
      const active=object.id===this.selected||!!object.host&&object.host===this.activeHost,tip=tips.includes(object),corners=boxCorners(pose,object.size).map(point);
      ctx.strokeStyle=active?color('accent'):ink;ctx.fillStyle=tip?palette[2]:color('paper');ctx.lineWidth=active?2:1.5;
      if(corners.length===8&&corners.every(Boolean)){for(let a=0;a<8;a++)for(let axis=0;axis<3;axis++){const other=a^(1<<axis);if(other>a){ctx.beginPath();ctx.moveTo(corners[a].x,corners[a].y);ctx.lineTo(corners[other].x,corners[other].y);ctx.stroke();}}}
      ctx.beginPath();ctx.arc(p.x,p.y,tip?5:7,0,Math.PI*2);ctx.fill();ctx.stroke();
      if(!tip){ctx.fillStyle=palette[0];ctx.beginPath();ctx.arc(p.x,p.y,2,0,Math.PI*2);ctx.fill();}
      if(tip&&pose.quaternion){
        const [qx,qy,qz,qw]=pose.quaternion,end=point({x:pose.x+.02*(1-2*(qy*qy+qz*qz)),y:pose.y+.02*2*(qx*qy+qw*qz),z:pose.z+.02*2*(qx*qz-qw*qy)}),length=Math.hypot(end.x-p.x,end.y-p.y),dx=length>1e-6?(end.x-p.x)/length:1,dy=length>1e-6?(end.y-p.y)/length:0;
        const jaw=(along,across)=>({x:p.x+along*dx-across*dy,y:p.y+along*dy+across*dx});
        ctx.strokeStyle=ink;ctx.lineWidth=2.5;ctx.lineCap='square';ctx.beginPath();ctx.moveTo(p.x,p.y);const stem=jaw(7,0);ctx.lineTo(stem.x,stem.y);ctx.stroke();
        const a=jaw(7,-7),b=jaw(7,7),c=jaw(19,-7),d=jaw(19,7);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.moveTo(a.x,a.y);ctx.lineTo(c.x,c.y);ctx.moveTo(b.x,b.y);ctx.lineTo(d.x,d.y);ctx.stroke();
      }
      if(object.id===this.selected){ctx.strokeStyle=color('accent');ctx.beginPath();ctx.arc(p.x,p.y,11,0,Math.PI*2);ctx.stroke();}
      if(!object.parent||tip&&width>=450||object.id===this.selected){const label=object.label||object.id,labelWidth=ctx.measureText(label).width;ctx.fillStyle=ink;ctx.textAlign='left';const x=Math.max(8,Math.min(width-8-labelWidth,p.x+(tip?24:-12-labelWidth)));ctx.fillText(label,x,Math.max(34,Math.min(height-30,p.y-11)));}
      this.hits.push({id:object.id,x:p.x,y:p.y,radius:6});
    }
    // These axes are a projection key, not additional scene geometry.
    const origin={x:width-43,y:height-46};ctx.lineWidth=1.3;ctx.textAlign='center';
    for(const [axis,vector,c]of [['X',{x:1,y:0,z:0},palette[1]],['Y',{x:0,y:1,z:0},palette[2]],['Z',{x:0,y:0,z:1},palette[0]]]){const p=projectPoint(vector,this.view);if(!p||Math.hypot(p.x,p.y)<.01)continue;ctx.strokeStyle=c;ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(origin.x,origin.y);ctx.lineTo(origin.x+p.x*19,origin.y-p.y*19);ctx.stroke();ctx.fillText(axis,origin.x+p.x*29,origin.y-p.y*29+3);}
    ctx.fillStyle=muted;ctx.textAlign='left';ctx.fillText('Measured arm · tool trail',12,20);
    const age=Number(integer(state.age_ns))/1000000;
    this.readout.textContent=`Measured pose ${state.index+1} / ${this.physical.frames.length} · ${age.toFixed(1)} ms before cursor`;this.readout.title=`Source sample ${state.frame.source_index} · grant ${state.frame.time_ns} ns · plant ${state.frame.engine_ns} ns`;
    this.joints.replaceChildren();const joints=Array.isArray(state.frame.joints)?state.frame.joints.filter(joint=>Number.isFinite(joint.position)):[];this.joints.hidden=!joints.length;
    if(joints.length){this.joints.append(element('p','rs-play-label','MEASURED JOINT POSITIONS'));const values=element('dl','');for(const joint of joints){const value=element('dd','',`${joint.position.toFixed(5)} ${joint.unit||''}`);value.title=String(joint.position);values.append(element('dt','',joint.name),value);}this.joints.append(values);}
    this.canvas.setAttribute('aria-label',`Recorded physical scene, ${viewLabel}. Arm pose from measured joints. Gripper icon at the tool frame. Six task goals: ${(this.goalProgress||[]).map(goal=>`${goal.label} ${goal.status}`).join(', ')}. ${this.readout.textContent}. ${poses.map(pose=>`${objects.find(object=>object.id===pose.id)?.label||pose.id}: x ${pose.x}, y ${pose.y}, z ${pose.z}`).join('; ')}`);
  }
  destroy(){this.destroyed=true;this.visibility.disconnect();this.small.removeEventListener('change',this.sizeChange);this.webgl?.destroy();this.resize.disconnect();this.themeObserver.disconnect();this.media.removeEventListener('change',this.themeChange);}
}
