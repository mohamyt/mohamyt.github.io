/* Equation-based visual adaptation of Godfrey & Swindale (2007),
 * PLoS Computational Biology 3(11):e245, doi:10.1371/journal.pcbi.0030245.
 * Implements Eqs. 1-3 on a periodic triangular lattice. Browser sampling,
 * time compression and the display treatment are not biologically calibrated.
 * Independently written from the published equations; no source-code port.
 */
'use strict';
importScripts('retinal-optical-flow-v3.js');
let w,h,exc,threshold,timer,decay,signal,inputs,kernels,grain,canvas,ctx,image;
let view='waves',flowEstimator,flowCanvas,flowContext,flowImage;
let speed=1,paused=false,scheduled=null,dt=.05,modelTime=0,totalFired=0;
let seed=123456789, nextBurst=0;
let randomEnabled=true, randomBursts=0;
let ready=false, manualActivations=0, lastActivation=null, pendingStimuli=[];
function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;}
function normal(){return Math.sqrt(-2*Math.log(Math.max(1e-8,random())))*Math.cos(6.283185*random());}
const H1=4,H2=.25,D=1.3,K=.25,P=43;
function initialize(data,state){
 w=data.width;h=data.height+(data.height%2);seed=data.seed||123456789;
 exc=new Float32Array(w*h);threshold=new Float32Array(w*h);timer=new Float32Array(w*h);
 decay=new Float32Array(w*h);signal=new Float32Array(w*h);inputs=new Float32Array(w*h);
 grain=new Float32Array(w*h*4);for(let i=0;i<grain.length;i++)grain[i]=random();
 kernels=[[],[]];
 // Circle-overlap weights, dendritic radius 85 um, lattice spacing 34 um.
 for(let parity=0;parity<2;parity++)for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++){
  if(dx===0&&dy===0)continue;
  const xx=dx+(((parity+dy+20)%2)-parity)*.5;
  const distance=Math.hypot(xx,dy*Math.sqrt(3)/2)*34;
  if(distance>=170)continue;
  const z=distance/170;
  const weight=(2*Math.acos(z)-2*z*Math.sqrt(1-z*z))/Math.PI;
  kernels[parity].push([dx,dy,weight]);
 }
 const sum=kernels[0].reduce((s,k)=>s+k[2],0);
 // Initial history is randomized, then evolved; there are no forced rings or swirl seeds.
 for(let i=0;i<w*h;i++){
  threshold[i]=random()*(H1+sum*H2)*1.15;
  decay[i]=H1/P*Math.max(.45,1+normal()*.2);
 }
 canvas=new OffscreenCanvas(w*2,h*2);ctx=canvas.getContext('2d',{alpha:false});image=ctx.createImageData(w*2,h*2);
 flowEstimator=new RetinalFlow.Estimator(w,h,data.flowQuality);
 flowCanvas=new OffscreenCanvas(flowEstimator.w,flowEstimator.h);
 flowContext=flowCanvas.getContext('2d',{alpha:false});
 flowImage=flowContext.createImageData(flowEstimator.w,flowEstimator.h);
 modelTime=0;totalFired=0;randomBursts=0;
 // Accelerated startup lets local interactions form before the first displayed frame.
 if(state && randomEnabled){
  const header=new DataView(state),sw=header.getUint32(0,true),sh=header.getUint32(4,true),count=sw*sh;
  const arrays=[exc,threshold,timer,decay,signal],shiftX=Math.floor(random()*sw),shiftY=Math.floor(random()*sh);
  for(let n=0;n<arrays.length;n++){
   const src=new Float32Array(state,8+n*count*4,count);
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const xx=(Math.floor(x*sw/w)+shiftX)%sw, yy=(Math.floor(y*sh/h)+shiftY)%sh;
    arrays[n][y*w+x]=src[yy*sw+xx];
   }
  }
 }
 if(randomEnabled){spontaneousDomain();spontaneousDomain();randomBursts+=2;} nextBurst=0;
 for(let i=0;i<65;i++)step();
 paint();
}
// Artistic addition: local changes in excitability initiate irregular finite
// domains more often than the biological timing. Equations 1-3 still govern
// recruitment and activity-dependent recovery within each domain.
function spontaneousDomain(centerX,centerY,radius){
 const cx=Number.isFinite(centerX)?centerX:12+random()*(w-24);
 const cy=Number.isFinite(centerY)?centerY:12+random()*(h-24);
 // Most domains are now large enough to carry a front to a viewport edge.
 // Retain occasional local bursts and the existing irregular boundary shape.
 const r=Number.isFinite(radius)?radius:(random()<.72 ? Math.max(w-32,h-32)*(.36+random()*.29) : 19+random()*29);
 const angle=random()*Math.PI*2,c=Math.cos(angle),s=Math.sin(angle),stretch=.6+random()*.8;
 const phases=[random()*6.28,random()*6.28,random()*6.28];
 for(let y=Math.max(0,Math.floor(cy-r*1.8));y<Math.min(h,cy+r*1.8);y++)for(let x=Math.max(0,Math.floor(cx-r*1.8));x<Math.min(w,cx+r*1.8);x++){
  const dx=x-cx,dy=y-cy,xx=(dx*c+dy*s)/stretch,yy=(-dx*s+dy*c)*stretch;
  const theta=Math.atan2(yy,xx);
  const edge=r*(1+.18*Math.sin(theta*3+phases[0])+.13*Math.cos(theta*5+phases[1])+.08*Math.sin(theta*7+phases[2]));
  const distance=Math.hypot(xx,yy)/edge,i=y*w+x;
  if(distance<1&&timer[i]<=0&&signal[i]<.01){
   const target=distance<.09?random()*.04:.55+distance*1.1+random()*.8;
   threshold[i]=Math.min(threshold[i],target);
  }
 }
 const center=Math.round(cy)*w+Math.round(cx);
 if(timer[center]<=0)threshold[center]=0;
}
function step(){
 if(randomEnabled&&modelTime>=nextBurst){spontaneousDomain();randomBursts++;nextBurst=modelTime+1.8+random()*2.6;}
 inputs.fill(0);
 // Only firing cells send input; quiet cells add no coupling cost.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;if(timer[i]<=0)continue;
  const list=kernels[y%2];
  for(let n=0;n<list.length;n++){
   const [dx,dy,weight]=list[n];let xx=x+dx,yy=y+dy;
   if(xx<0)xx+=w;else if(xx>=w)xx-=w;
   if(yy<0)yy+=h;else if(yy>=h)yy-=h;
   inputs[yy*w+xx]+=weight;
  }
 }
 for(let i=0;i<w*h;i++){
  const input=inputs[i];
  if(timer[i]>0){
   timer[i]-=dt;
   if(timer[i]<=0){exc[i]=0;decay[i]=H1/P*Math.max(.45,1+normal()*.2);}
  }else{
   exc[i]+=(input-exc[i])*dt/K;
   if(exc[i]>=threshold[i]&&(randomEnabled||input>0)){timer[i]=D;totalFired++;}
  }
  const active=timer[i]>0;
  // Eq. 3: stronger recent excitation produces a longer refractory history.
  threshold[i]=Math.max(0,threshold[i]+dt*(-decay[i]+(active?(H1+input*H2)/D:0)));
  // A short optical rise and tail, not a persistent luminous ribbon.
  const target=active?1:0;
  signal[i]+=(target-signal[i])*(active?.55:.065);
 }
 modelTime+=dt;
}
// A user stimulus excites a small cell cluster, then normal coupling propagates it.
function stimulate(x,y){
 if(!Number.isFinite(x)||!Number.isFinite(y))return;
 x=Math.max(0,Math.min(1,x));y=Math.max(0,Math.min(1,y));
 // The renderer crops 16 cells on each side; inputs are normalized CSS coordinates.
 const cx=16+x*(w-32),cy=16+y*(h-32);
 spontaneousDomain(cx,cy,Math.max(22,Math.min(w-32,h-32)*.32));
 // Start an outward front, rather than holding a solid disk on for all of D.
 // A short-lived ring and primed halo make input responsive even in recently
 // active tissue; the recovered core prevents the initial seed firing again.
 const core=2.5,ring=4.5,halo=9;
 for(let yy=Math.max(0,Math.floor(cy-halo));yy<Math.min(h,cy+halo+1);yy++){
  for(let xx=Math.max(0,Math.floor(cx-halo));xx<Math.min(w,cx+halo+1);xx++){
   const distance=Math.hypot(xx-cx,yy-cy),i=yy*w+xx;
   if(distance<=core){
    timer[i]=0;signal[i]=0;exc[i]=0;
    threshold[i]=Math.max(threshold[i],H1*3);
   }else if(distance<=ring){
    if(timer[i]<=0)totalFired++;
    timer[i]=.12+.12*(distance-core)/(ring-core);
    signal[i]=1;exc[i]=0;
    threshold[i]=Math.max(threshold[i],H1*3);
   }else if(distance<=halo&&timer[i]<=0){
    threshold[i]=Math.min(threshold[i],.65+.08*(distance-ring));
    exc[i]=Math.max(exc[i],threshold[i]*.8);
   }
  }
 }
 manualActivations++;
 lastActivation={x,y,gridX:cx,gridY:cy};
 paint(true);
}
function paint(stimulus=false,viewChange=false){
 // Retain the activity pair in either view. Only solve flow when requested.
 // Input injection is a discontinuity, not observed tissue motion.
 if(!viewChange)flowEstimator.capture(timer,modelTime,stimulus);
 let bitmap;
 if(view==='flow'){
  const flow=flowEstimator.getImage();
  if(flowCanvas.width!==flow.w||flowCanvas.height!==flow.h){
   flowCanvas.width=flow.w;flowCanvas.height=flow.h;
   flowImage=flowContext.createImageData(flow.w,flow.h);
  }
  flowImage.data.set(flow.pixels);flowContext.putImageData(flowImage,0,0);
  // Transfer the native flow image; the controller scales it once to the screen.
  bitmap=flowCanvas.transferToImageBitmap();
 }else{
 const out=image.data,ww=w*2;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;
  // Subcell texture stays attached to the tissue. It doesn't flicker randomly per frame.
  for(let sy=0;sy<2;sy++)for(let sx=0;sx<2;sx++){
   const g=grain[i*4+sy*2+sx];
   // Binary display of current firing activity; fixed holes retain cellular texture.
   const level=timer[i]>0 && g>.12 ? 255 : 0;
   const p=((y*2+sy)*ww+x*2+sx)*4;
   out[p]=level;out[p+1]=level;out[p+2]=level;out[p+3]=255;
  }
 }
 ctx.putImageData(image,0,0);
 bitmap=canvas.transferToImageBitmap();
 }
 postMessage({type:'frame',bitmap,width:w,height:h,time:modelTime,fired:totalFired,stimulus,activations:manualActivations,lastActivation,randomEnabled,randomBursts,view,viewChange,flowReady:flowEstimator.ready,flowMoving:view==='flow'?flowEstimator.moving:0,flowWidth:flowEstimator.w,flowHeight:flowEstimator.h,flowComputeMs:flowEstimator.lastComputeMs},[bitmap]);
}
// Fractional step credit preserves low speeds instead of rounding them up to 50%.
let stepCredit=0;
function loop(){
 scheduled=null;if(paused)return;
 stepCredit+=2*speed;
 const steps=Math.floor(stepCredit+1e-9);stepCredit-=steps;
 for(let i=0;i<steps;i++)step();
 let extraWork=0;
 if(steps>0){paint();if(view==='flow')extraWork=flowEstimator.lastComputeMs;}
 // Pay for flow calculation inside the existing display interval, so sharper
 // estimation does not simply slow down simulation time.
 scheduled=setTimeout(loop,Math.max(0,40-extraWork));
}
onmessage=async({data})=>{
 if(data.type==='init'){view=data.view==='flow'?'flow':'waves';randomEnabled=data.randomEnabled!==false;ready=false;if(scheduled)clearTimeout(scheduled);paused=data.paused;speed=data.speed;let state=null;
try{const response=await fetch('retinal-state.bin?v=4');if(response.ok)state=await response.arrayBuffer();}catch(e){}
initialize(data,state);ready=true;
for(const point of pendingStimuli)stimulate(point.x,point.y);pendingStimuli=[];if(!paused)loop();}
 if(data.type==='pause'){paused=data.value;if(scheduled)clearTimeout(scheduled);scheduled=null;if(!paused&&exc)loop();}
 if(data.type==='speed')speed=data.value;
 if(data.type==='view'){
  view=data.value==='flow'?'flow':'waves';
  if(ready)paint(false,true);
 }
 if(data.type==='random'){
  const enabled=data.value!==false;
  if(enabled&&!randomEnabled)nextBurst=modelTime;
  randomEnabled=enabled;
  postMessage({type:'random-state',enabled:randomEnabled});
 }
 if(data.type==='stimulate'&&Number.isFinite(data.x)&&Number.isFinite(data.y)){
  if(ready)stimulate(data.x,data.y);
  else {pendingStimuli.push({x:data.x,y:data.y});if(pendingStimuli.length>12)pendingStimuli.shift();}
 }
};
