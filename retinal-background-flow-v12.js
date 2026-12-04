/* Browser controller for the Godfrey-Swindale inspired visual simulation. */
(()=>{
 'use strict';
 const canvas=document.querySelector('#retinal-waves'),ctx=canvas.getContext('2d',{alpha:false});

 let paused=false,speed=.37,scale=5,worker=null,resizeTimer,hasFrame=false;
 let immersiveRandomEnabled=true;
 let immersiveFlowEnabled=false;
 const effectiveRandom=()=>!document.body.classList.contains('immersive')||immersiveRandomEnabled;
 const effectiveView=()=>document.body.classList.contains('immersive')&&immersiveFlowEnabled?'flow':'waves';
 function syncRandom(){worker?.postMessage({type:'random',value:effectiveRandom()});}
 function syncView(){
  const view=effectiveView();
  document.body.classList.toggle('flow-view',view==='flow');
  worker?.postMessage({type:'view',value:view});
 }
 function status(text){}
 function sync(){
  const button=document.querySelector('#wave-pause');button.textContent=paused?'Play background':'Pause background';button.setAttribute('aria-pressed',String(paused));
  status(paused?'Retinal bursts · paused':'Retinal bursts · running');
  worker?.postMessage({type:'pause',value:paused||document.hidden});
 }
 function reset(){
  worker?.terminate();hasFrame=false;
  const spacing=Math.max(scale,Math.sqrt(innerWidth*innerHeight/70000));
  const width=Math.max(64,Math.ceil(innerWidth/spacing))+32,height=Math.max(64,Math.ceil(innerHeight/spacing))+32;
  canvas.width=Math.min(innerWidth*devicePixelRatio,2560);canvas.height=Math.min(innerHeight*devicePixelRatio,1600);
  status('Retinal bursts · preparing tissue');
  try{worker=new Worker('retinal-worker-flow-v8.js');}catch(e){canvas.style.visibility='hidden';return;}
  worker.onerror=()=>{worker?.terminate();canvas.style.visibility='hidden';};
  worker.onmessage=({data})=>{
   if(data.type==='random-state'){canvas.dataset.randomEnabled=String(data.enabled);return;}
   if(data.type!=='frame')return;
   canvas.dataset.randomEnabled=String(data.randomEnabled);
   canvas.dataset.randomBursts=String(data.randomBursts);
   if(data.view!==effectiveView()||hasFrame&&(document.hidden||(paused&&!data.stimulus&&!data.viewChange))){data.bitmap.close();return;}
   hasFrame=true;
   ctx.imageSmoothingEnabled=data.view==='flow';
   const rx=data.bitmap.width/data.width,ry=data.bitmap.height/data.height;
   ctx.drawImage(data.bitmap,16*rx,16*ry,(data.width-32)*rx,(data.height-32)*ry,0,0,canvas.width,canvas.height);data.bitmap.close();
   status(paused?'Retinal bursts · paused':'Retinal bursts · running');
   // Small diagnostics for validating initiation and ongoing activity.
   canvas.dataset.modelTime=data.time.toFixed(2);canvas.dataset.fired=String(data.fired);
   canvas.dataset.view=data.view;canvas.dataset.flowReady=String(data.flowReady);canvas.dataset.flowMoving=String(data.flowMoving);
   canvas.dataset.flowWidth=String(data.flowWidth);canvas.dataset.flowHeight=String(data.flowHeight);canvas.dataset.flowComputeMs=data.flowComputeMs.toFixed(1);
   canvas.dataset.activations=String(data.activations||0);
   if(data.lastActivation){
    canvas.dataset.activationX=String(data.lastActivation.x);
    canvas.dataset.activationY=String(data.lastActivation.y);
   }
  };
  const mobile=matchMedia('(pointer: coarse)').matches;
  const flowQuality=mobile?{maxEdge:288,minEdge:144,budgetMs:24}:{maxEdge:480,minEdge:224,budgetMs:32};
  worker.postMessage({type:'init',width,height,seed:crypto.getRandomValues(new Uint32Array(1))[0]||1,paused:paused||document.hidden,speed,randomEnabled:effectiveRandom(),view:effectiveView(),flowQuality});
  document.querySelector('#wave-pause').textContent=paused?'Play background':'Pause background';
 }
 document.querySelector('#wave-pause').addEventListener('click',()=>{paused=!paused;sync();});
 document.querySelector('#wave-reset')?.addEventListener('click',reset);
 document.querySelector('#wave-speed')?.addEventListener('input',e=>{speed=Number(e.target.value);const percent=Math.round(speed*100);e.target.setAttribute('aria-valuetext',percent+' percent');worker?.postMessage({type:'speed',value:speed});});
 document.querySelector('#wave-scale')?.addEventListener('input',e=>{scale=Number(e.target.value);clearTimeout(resizeTimer);resizeTimer=setTimeout(reset,180);});
 addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(reset,220);});
 document.addEventListener('pointerdown',event=>{
  if(!document.body.classList.contains('immersive')||!worker)return;
  if(event.button!==0||event.isPrimary===false)return;
  if(event.target instanceof Element && event.target.closest('.wave-controls, .flow-legend-close'))return;
  const rect=canvas.getBoundingClientRect();
  if(rect.width<=0||rect.height<=0)return;
  const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
  if(x<0||x>1||y<0||y>1)return;
  worker.postMessage({type:'stimulate',x,y});
 });
 document.querySelector('#wave-random').addEventListener('change',event=>{
  immersiveRandomEnabled=event.target.checked;
  syncRandom();
 });
 document.querySelector('#wave-flow').addEventListener('change',event=>{
  immersiveFlowEnabled=event.target.checked;
  syncView();
 });
 document.querySelector('#flow-legend-close').addEventListener('click',()=>{
  document.querySelector('.flow-legend').hidden=true;
  document.querySelector('#wave-controls-toggle').focus({preventScroll:true});
 });
 document.addEventListener('immersivechange',()=>{syncRandom();syncView();});
 document.addEventListener('visibilitychange',sync);
 reset();
})();
