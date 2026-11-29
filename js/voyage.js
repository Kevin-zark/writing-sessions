import { departurePose, waterPose, portExposure } from './voyage-clock.js';
import { prepareRain } from './voyage-rain.js';
import { prepareFlags, prepareSails, prepareTelltale, voyageWind } from './voyage-flags.js';
const BASE = new URL('../themes/pirate-voyage/', import.meta.url);
export const voyageSeconds = 104; // Standalone Ravensgate departure excerpt
const legSeconds=1500;
const ports=['port','haven','post','beach'];
const between=(x,a,b)=>ease((x-a)/(b-a));
const arc=(x,a,b,c,d)=>between(x,a,b)*(1-between(x,c,d));
const clamp = x => Math.max(0, Math.min(1, x));
function ease(x) { x = clamp(x); return x * x * (3 - 2 * x); }

// Add the adjoining open-water sector to the berth photograph. Overlapping
// cloud and water strips share the original horizon and exclude the solar disc.
function harborPanorama(image) {
  const w=image.width, h=image.height;
  const extension=Math.round(w*1.15);
  const plate=document.createElement('canvas');
  plate.width=w+extension; plate.height=h;
  const g=plate.getContext('2d');
  const tile=Math.round(w*.43), overlap=Math.round(w*.08);
  g.drawImage(image,extension,0);
  for(let right=extension+overlap, i=0;right>0;right-=tile-overlap,i++) {
    const strip=document.createElement('canvas');
    strip.width=tile; strip.height=h;
    const ctx=strip.getContext('2d');
    const source=i%2 ? w-tile : 0;
    ctx.drawImage(image,source,0,tile,h,0,0,tile,h);
    ctx.globalCompositeOperation='destination-in';
    const feather=ctx.createLinearGradient(tile-overlap,0,tile,0);
    feather.addColorStop(0,'#fff'); feather.addColorStop(1,'transparent');
    ctx.fillStyle=feather; ctx.fillRect(0,0,tile,h);
    g.drawImage(strip,right-tile,0);
  }
  return plate;
}

// Advect a photographic water surface in perspective. Displacement vanishes
// at the horizon, with independent cross swells and shorter wind-driven chop.
function waterSurface(image, width, viewWidth=image.width) {
  const surface = document.createElement('canvas');
  surface.width=width; surface.height=Math.round(width*9/16);
  const gl = surface.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) {
    const ctx=surface.getContext('2d');
    return (t,distance,roughness,rain,heading,motion) => {
      const w=surface.width, h=surface.height;
      const origin=(image.width-viewWidth)*heading;
      ctx.drawImage(image,origin,0,viewWidth,image.height,0,0,w,h);
      const age=distance%6, other=(distance+3)%6;
      for (const [seconds,opacity] of [[other,1],[age,1-Math.abs(age-3)/3]]) {
        ctx.globalAlpha=opacity;
        for (let y=h/2; y<h; y+=3) {
          const d=(2*y-h)/h, range=3.7/Math.max(.014,d);
          const ratio=range/(range+(0.5+1.2*roughness)*seconds);
          const swell=Math.sin(.63*(range*Math.cos(motion.angle)+motion.z)+.39*(range*Math.sin(motion.angle)+motion.x)-.81*t);
          const sourceY=(.5+(y/h-.5+d*.018*swell*roughness)*ratio)*image.height;
          const sourceH=3*image.height/h*ratio;
          ctx.drawImage(image,origin+.61*viewWidth*(1-ratio),Math.min(image.height-sourceH,sourceY),
            viewWidth*ratio,sourceH,0,y,w,3.1);
        }
      }
      ctx.globalAlpha=1;
      return surface;
    };
  }
  function shader(type, source) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 uv; void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `precision highp float;
    varying vec2 uv; uniform sampler2D sea; uniform float time; uniform float distanceClock; uniform float roughness; uniform float rainfall;
    uniform vec2 seaWindow; uniform vec4 oceanPose;
    vec4 seaSample(vec2 q){
      return texture2D(sea,vec2(seaWindow.x+clamp(q.x,0.,1.)*seaWindow.y,q.y));
    }
    vec3 underway(vec2 q,float range,float age){
      float ratio=range/(range+age*mix(.5,1.7,roughness));
      vec2 focus=vec2(.61,.5);
      return seaSample(focus+(q-focus)*ratio).rgb;
    }
    void main(){
      vec2 q=uv;
      float d=clamp((q.y-.50)*2.,0.,1.);
      // Intersect the sightline with the sea plane. A metre of swell
      // occupies many pixels by the rail and a fraction of one at the horizon.
      float range=3.7/max(.014,d);
      vec2 sight=vec2((q.x-.61)*range*2.6,range);
      vec2 world=oceanPose.xy+vec2(dot(sight,oceanPose.zw),dot(sight,vec2(-oceanPose.w,oceanPose.z)));
      vec2 k1=vec2(.39,.63), k2=vec2(-.78,.46), k3=vec2(1.72,.94);
      float longWave=dot(world,k1)-time*.81;
      float crossWave=dot(world,k2)-time*1.08;
      float ripple=dot(world,k3)-time*1.62;
      float amplitude=roughness*smoothstep(.012,.13,d);
      float height=.29*sin(longWave)+.13*sin(crossWave)+.045*sin(ripple);
      vec2 slope=.29*k1*cos(longWave)+.13*k2*cos(crossWave)+.045*k3*cos(ripple);
      q.y+=amplitude*d*height*.069;
      q.x+=roughness*d*.009*slope.x;
      q.x=1.-abs(mod(q.x,2.)-1.);
      float age=mod(distanceClock,6.);
      float other=mod(distanceClock+3.,6.);
      vec3 traveling=mix(underway(q,range,other),underway(q,range,age),1.-abs(age-3.)/3.);
      vec3 col=mix(seaSample(q).rgb,traveling,smoothstep(.005,.05,d));
      // Foam flecks on the water have fixed world coordinates. Nearby flecks
      // expand out from the heading and run aft as the camera overtakes them.
      vec2 seaPatch=world*vec2(.059,.105)+vec2(.12*slope.y,.08*slope.x);
      vec2 folded=1.-abs(mod(seaPatch,2.)-1.);
      vec3 grain=seaSample(vec2(.09+.78*folded.x,.75+.22*folded.y)).rgb;
      float nearWater=roughness*roughness*smoothstep(.07,.49,d);
      col=mix(col,grain,.33*nearWater);
      col+=vec3(.24,.27,.27)*smoothstep(.38,.66,grain.g)*nearWater;
      float facing=dot(slope,vec2(-.45,.84));
      col*=1.+amplitude*(.10*facing+.035*height);
      col+=vec3(.030,.036,.039)*amplitude*smoothstep(.045,.32,facing);
      // Resolve impacts only on the nearby surface. Each cell has its own
      // onset, centre and lifetime; a passing ring briefly tilts reflected light.
      if (rainfall>0. && d>.12) {
        vec2 patch=vec2(uv.x*46.,d*27.);
        vec2 cell=floor(patch);
        float seed=fract(sin(dot(cell,vec2(41.27,83.13)))*1647.31);
        float tick=time*1.56+seed*11.;
        float hit=fract(sin(dot(cell,vec2(17.11,59.43))+floor(tick))*1853.73);
        vec2 center=.30+.4*fract(vec2(seed*17.+hit*3.,hit*11.));
        float age=fract(tick);
        float edge=length(fract(patch)-center)-(.015+.30*age);
        float crest=exp(-edge*edge*580.)*(1.-age)*(1.-age);
        float wet=smoothstep(.12,.40,d)*smoothstep(hit,hit+.12,rainfall);
        col+=wet*crest*vec3(.095,.106,.11);
      }
      gl_FragColor=vec4(col,1.);

    }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,param,gl.LINEAR);
  for (const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,param,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);
  const clock=gl.getUniformLocation(program,'time');
  const distanceClock=gl.getUniformLocation(program,'distanceClock');
  const roughnessUniform=gl.getUniformLocation(program,'roughness');
  const rainUniform=gl.getUniformLocation(program,'rainfall');
  const seaWindow=gl.getUniformLocation(program,'seaWindow');
  const oceanPose=gl.getUniformLocation(program,'oceanPose');
  const span=viewWidth/image.width;
  const render=(t,distance,roughness,rain,heading,motion)=>{
    gl.uniform4f(oceanPose,motion.x,motion.z,Math.cos(motion.angle),Math.sin(motion.angle));
    gl.uniform2f(seaWindow,(1-span)*heading,span);
    gl.uniform1f(rainUniform,rain); gl.uniform1f(roughnessUniform,roughness); gl.uniform1f(clock,t); gl.uniform1f(distanceClock,distance); gl.drawArrays(gl.TRIANGLE_STRIP,0,4); return surface; };
  render.dispose=()=>gl.getExtension('WEBGL_lose_context')?.loseContext();
  return render;
}

export async function voyageScene(canvas, base=BASE) {
  const names=['sea','harbor','merchant','foredeck','wash','navy','sunny','port','isles','pirate','storm','haven','post','beach','map','sign','sunset-horizon','tender'];
  const art=Object.fromEntries(await Promise.all(names.map(async name=>{
    const img=new Image(); img.src=new URL(name+'.webp',base); await img.decode(); return [name,img];
  })));
  const {sea,harbor,merchant,foredeck,wash:foam,navy,sunny}=art;
  const flags=prepareFlags(art), telltale=prepareTelltale();
  const rainfall=prepareRain();
  let wind=0, windTime=0, seaMotion=0;
  let lastFrame;
  function sizeCanvas() {
    const fit=matchMedia('(orientation:portrait)').matches ? Math.min : Math.max;
    const width=canvas.clientWidth || 1280;
    const height=canvas.clientHeight || width*9/16;
    const physical=fit(width,height*16/9)*(window.devicePixelRatio||1);
    const w=16*Math.round(Math.min(1920,Math.max(640,physical))/16);
    if(canvas.width!==w || canvas.height!==w*9/16) {
      canvas.width=w; canvas.height=w*9/16;
      if(lastFrame) draw(...lastFrame);
    }
  }
  sizeCanvas();
  const resize=new ResizeObserver(sizeCanvas);
  resize.observe(canvas);
  const c=canvas.getContext('2d',{alpha:false});
  // Keep the lighted deck at the same resolution as the source. Allow the
  // sea surfaces headroom for a fullscreen resize after playback has begun.
  const seaWidth=Math.min(sea.width,Math.max(canvas.width,1280,Math.round(screen.width*(devicePixelRatio||1))));
  const water=waterSurface(harborPanorama(sea),seaWidth,sea.width);
  const warmWater=waterSurface(harborPanorama(sunny),seaWidth,sunny.width);
  const tempest=waterSurface(art.storm,seaWidth), eveningSea=waterSurface(art['sunset-horizon'],seaWidth,sunny.width);
  function lightPlate(image,filter,sunset=false) {
    const plate=document.createElement('canvas');
    plate.width=image.width; plate.height=image.height;
    const g=plate.getContext('2d'); g.filter=filter;
    g.drawImage(image,0,0);
    if (sunset) {
      g.filter='none';
      g.globalCompositeOperation='source-atop';
      const light=g.createLinearGradient(0,0,plate.width,plate.height*.15);
      light.addColorStop(0,'rgba(255,165,87,.19)');
      light.addColorStop(.48,'rgba(228,139,111,.08)');
      light.addColorStop(1,'rgba(68,64,96,.18)');
      g.fillStyle=light; g.fillRect(0,0,plate.width,plate.height);
    }
    return plate;
  }
  const sunDeck=lightPlate(foredeck,'sepia(.22) saturate(1.24) brightness(1.18)');
  const duskDeck=lightPlate(foredeck,'sepia(.39) saturate(1.22) brightness(.89)',true);
  const wetDeck=lightPlate(foredeck,'saturate(.72) brightness(.69) contrast(1.12)');
  const duskBeach=lightPlate(art.beach,'sepia(.28) saturate(.95) brightness(.9)',true);
  const duskRidge=lightPlate(art.isles,'sepia(.38) saturate(.72) brightness(.78)',true);
  const duskSign=lightPlate(art.sign,'sepia(.22) brightness(.9)',true);
  const decks=new Map([foredeck,sunDeck,duskDeck,wetDeck].map(image=>{
    const plate=document.createElement('canvas');
    plate.width=image.width; plate.height=image.height;
    const ctx=plate.getContext('2d'); ctx.drawImage(image,0,0);
    const sails=prepareSails(image,'deck');
    return [image,()=>{ sails(ctx,wind,windTime); return plate; }];
  }));
  const ocean=document.createElement('canvas');
  ocean.width=seaWidth; ocean.height=Math.round(seaWidth*9/16);
  const oceanCtx=ocean.getContext('2d');
  function blendSea(t, distance, warm, storm, evening, roughness, rain, departureTurn, bearing, motion) {
    const sector=bearing/(Math.PI/2);
    // The final passage pans across one continuous horizon as the ship turns west.
    if (evening!=null) {
      if (departureTurn>=1) return eveningSea(t,distance,roughness,rain,1-evening,motion);
      const anchorage=warmWater(t,distance,roughness,rain,sector,motion);
      if (departureTurn<=0) return anchorage;
      oceanCtx.drawImage(anchorage,0,0);
      oceanCtx.globalAlpha=departureTurn;
      oceanCtx.drawImage(eveningSea(t,distance,roughness,rain,1-evening,motion),0,0);
      oceanCtx.globalAlpha=1;
      return ocean;
    }
    if (storm>0) {
      if (storm>=1) return tempest(t,distance,roughness,rain,1,motion);
      oceanCtx.drawImage(warmWater(t,distance,roughness,rain,sector,motion),0,0);
      oceanCtx.globalAlpha=storm; oceanCtx.drawImage(tempest(t,distance,roughness,rain,1,motion),0,0); oceanCtx.globalAlpha=1;
      return ocean;
    }
    if (warm<=0) return water(t,distance,roughness,rain,sector,motion);
    if (warm>=1) return warmWater(t,distance,roughness,rain,sector,motion);
    oceanCtx.drawImage(water(t,distance,roughness,rain,sector,motion),0,0);
    oceanCtx.globalAlpha=warm; oceanCtx.drawImage(warmWater(t,distance,roughness,rain,sector,motion),0,0); oceanCtx.globalAlpha=1;
    return ocean;
  }

  // Project the same metres for eye height, shoreline, outlying rocks and boats.
  // Sway is a translation of the observer, so its effect falls off with distance.
  let eyeX=0, eyeHeight=3.8;
  const focal=785, horizon=359;
  function project(x,z,height=0) {
    const scale=focal/z;
    return {x:630+(x-eyeX)*scale, y:horizon+(eyeHeight-height)*scale, scale};
  }

  function turnProject(x,z,pose) {
    const dx=x-pose.x, dz=z-pose.z;
    const cos=Math.cos(pose.yaw), sin=Math.sin(pose.yaw);
    const depth=dx*sin+dz*cos;
    return { ...project(dx*cos-dz*sin,Math.max(1,depth)), depth };
  }

  function reflected(img,x,y,w,t,opacity) {
    const h=w*img.height/img.width;
    c.save();
    const alpha=c.globalAlpha;
    for (let row=0;row<15;row++) {
      const d=row/15;
      c.globalAlpha=alpha*opacity*(1-d)**1.5*(.72+.28*Math.cos(t*1.6-row));
      const shift=d*(3.2*Math.sin(t*1.2-row*.83)+2*Math.sin(row*.44-t*.9));
      c.drawImage(img,0,img.height*(14-row)/15,img.width,img.height/15,
        x+shift,y+d*h*.27,w,Math.max(1,h*.27/15));
    }
    c.restore();
  }

  // The port photograph looks obliquely down a quay. Register its visible
  // waterline before projecting, so the distant end meets the sea as well.
  const count=64;
  const mask=document.createElement('canvas');
  mask.width=count; mask.height=128;
  const maskCtx=mask.getContext('2d');
  maskCtx.drawImage(art.port,0,0,count,128);
  const alpha=maskCtx.getImageData(0,0,count,128).data;
  const portBase=Array.from({length:count},(_,i)=>{
    let row=127;
    while (row>0 && alpha[4*(row*count+i)+3]<90) row--;
    return (row+1)/128;
  });
  // A transparent strip of broken foam. Each strand shares the crest's travel
  // while gaps in the lace expose the photographic shallows underneath.
  const swash=document.createElement('canvas');
  swash.width=768; swash.height=48;
  const lace=swash.getContext('2d');
  for(let strand=0;strand<23;strand++) {
    lace.beginPath();
    for(let x=0;x<=768;x+=2) {
      const crest=10+3*Math.sin(x*.019)+2*Math.sin(x*.093+.8);
      const y=crest+strand*.88+Math.sin(x*.037+strand*.61)*(1+strand*.21)
        +1.4*Math.sin(x*.13+strand*.67);
      if(x===0 || (strand>4 && Math.sin(x*.046+strand*1.8)<-.35)) lace.moveTo(x,y);
      else lace.lineTo(x,y);
    }
    lace.strokeStyle='rgba(251,238,217,'+(.54/(1+strand*.095))+')';
    lace.lineWidth=strand<5 ? 2.3 : 1.25; lace.stroke();
  }
  const berths={
    port:{ridge:-94, skew:20, tender:1.5},
    haven:{ridge:78, skew:-24, tender:16},
    post:{ridge:-62, skew:14, tender:-17},
    beach:{ridge:104, skew:-17}
  };
  function landfall(name, approach, t, pose=null) {
    if (approach<=0) return;
    const img=name==='beach' ? duskBeach : flags(art[name],wind,windTime), berth=berths[name];
    // Keep the photographed shore at its native detail scale at the berth.
    const range=(name==='beach' ? 89 : 78)+920*(1-approach)**1.4;
    // Follow the channel on a shallow diagonal. Nearby moorings change bearing
    // against town, while the high ground lies another half kilometre inland.
    const center=-9+38*(1-approach);
    const view=pose ? (x,z)=>turnProject(x,z,pose) : project;
    const ridge=view(center+berth.ridge,range+525);
    const ridgeWidth=555*ridge.scale;
    c.save(); c.globalAlpha=ease(approach*6)*.64;
    vessel(name==='beach' ? duskRidge : art.isles,ridge.x-ridgeWidth/2,ridge.y,ridgeWidth,0);
    c.globalAlpha=ease(approach*6);
    function shorePoint(u) {
      const bend=berth.skew*(u-.5)+6*Math.cos(u*Math.PI*2+.5);
      return view(center+(u-.5)*110,range+bend);
    }
    let left=shorePoint(0);
    const height=110*img.height/img.width;
    for (let i=0;i<count;i++) {
      const right=shorePoint((i+1)/count);
      const h=height*(left.scale+right.scale)/2;
      const width=right.x-left.x+.35;
      if (width>0 && right.x>0 && left.x<1280) {
        const sx=i*img.width/count, sw=img.width/count;
        const foot=name==='port' ? portBase[i] : 1;
        const top=left.y-h*(name==='port' ? .70 : 1);
        c.drawImage(img,sx,0,sw,img.height,left.x,top,width,h);
        // The lower quay and trees cast a broken reflection at the local waterline.
        c.save(); c.globalAlpha*=.12;
        c.translate(left.x,top+h*foot); c.scale(1,-.075);
        c.drawImage(img,sx,img.height*(foot-.4),sw,img.height*.4,0,-h*.4,width,h*.4);
        c.restore();
      }
      left=right;
    }
    // Breaker crests progress landward across a gently curving beach.
    // On a hard quay, only scattered small patches slap against the masonry.
    const beach=name==='beach', rocky=name==='post';
    if (beach) {
      for(let wave=0;wave<3;wave++) {
        for(let i=0;i<count;i++) {
          const u=(i+.5)/count, pt=shorePoint(u);
          const left=shorePoint(i/count), right=shorePoint((i+1)/count);
          const phase=(t/8.6+wave/3+.028*Math.sin(u*12+t*.16)+.09*u)%1;
          const breaking=between(phase,.13,.48)*(1-between(phase,.72,1));
          const width=right.x-left.x;
          if(width<=0 || right.x<0 || left.x>1280 || !breaking) continue;
          const reach=5.8*(1-phase)**1.55-.37*between(phase,.69,1);
          const y=pt.y+reach*pt.scale;
          const h=pt.scale*(.46+.53*between(phase,.42,.88));
          c.globalAlpha=ease(approach*4)*breaking*(.61+.18*Math.sin(14*u+wave*2));
          c.drawImage(swash,i*swash.width/count,0,swash.width/count,48,
            left.x,y-h*.34,width+.45,h);
        }
      }
    } else {
      for (let i=0;i<18;i++) {
        const u=(i+.5)/18, pt=shorePoint(u);
        const foot=name==='port' ? portBase[Math.floor(u*count)]-.70 : 0;
        const phase=(t/4.3+.21*Math.sin(u*13)+.32*Math.sin(i*4.1))%1;
        const y=pt.y+foot*height*pt.scale+(1-phase)**1.7*pt.scale*(rocky?.57:.32);
        const width=pt.scale*1.8*(1+.23*Math.sin(i*3.1));
        c.globalAlpha=ease(approach*4)*Math.sin(Math.PI*phase)**2*.24;
        c.drawImage(foam,pt.x-width*.5,y,width,Math.max(.65,width*.12));
      }
    }
    c.globalAlpha=ease(approach*6);
    if (berth.tender!==undefined) {
      const boat=view(berth.tender+.32*Math.sin(t*.14),range-32);
      const w=5.4*boat.scale, bob=.09*boat.scale*Math.sin(t*.72+.8);
      reflected(art.tender,boat.x-w/2,boat.y+bob,w,t,.27);
      vessel(art.tender,boat.x-w/2,boat.y+bob,w,.016*Math.sin(t*.49));
    }
    if (name==='beach') {
      const peg=shorePoint(.36), h=7.5*peg.scale;
      const w=h*art.sign.width/art.sign.height;
      c.drawImage(duskSign,peg.x-w/2,peg.y-h,w,h);
    }
    c.restore();
  }
  function vessel(img,x,y,width,roll) {
    const h=width*img.height/img.width;
    c.save(); c.translate(x,y); c.rotate(roll);
    c.drawImage(img,0,-h,width,h); c.restore();
  }
  // A misted headland beyond the port provides a distant reference as the
  // waterfront slips astern. Render the ridge once at its native depth.
  const land = document.createElement('canvas');
  land.width=2400; land.height=80;
  const coast=land.getContext('2d');
  coast.beginPath(); coast.moveTo(0,80);
  for (let x=0;x<=2400;x+=3) {
    const envelope=1-ease((x-1650)/750);
    const shape=29+11*Math.sin(x*.003)+6*Math.sin(x*.009)+2*Math.sin(x*.043);
    coast.lineTo(x,80-envelope*shape);
  }
  coast.lineTo(2400,80); coast.closePath();
  const haze=coast.createLinearGradient(0,25,0,80);
  haze.addColorStop(0,'rgba(94,113,120,.58)'); haze.addColorStop(1,'rgba(132,144,146,.49)');
  coast.fillStyle=haze; coast.fill();

  function waterfront(pose) {
    // The quay runs obliquely down the port edge of the channel. Project each
    // bay from its fixed position in metres; the lighthouse is at the outer end.
    const columns=144;
    const project=u=>{
      const z=33+77*u;
      return turnProject(-66+42*u+150*z/focal,z,pose);
    };
    for (let i=0;i<columns;i++) {
      const a=project(i/columns), b=project((i+1)/columns);
      if (a.depth<1 || b.depth<1 || b.x < -60 || a.x>1332) continue;
      const scale=(a.scale+b.scale)/2;
      const h=13.8*scale, bottom=horizon+eyeHeight*scale;
      c.drawImage(harbor,i*harbor.width/columns,0,harbor.width/columns,harbor.height,
        a.x,bottom-h,b.x-a.x+.6,h);
    }
  }

  function passShip(image,x,w,proximity,t,forward=false) {
    if (x>1340 || x+w*1.5 < -52) return;
    image=flags(image,wind,windTime);
    const response=(.25+.75*proximity)*(.45+.55*seaMotion);
    const bob=374+30*proximity+3.4*response*Math.sin(t*.72+2);
    const heel=.012*response*Math.sin(t*.62+.8);
    // Project stations along the keel at their respective ranges. The ends
    // foreshorten on different bearings as the ship crosses our heading.
    const bearing=Math.atan2(x+w*.5-630,785);
    const yaw=(forward ? -.24 : .24)+bearing*.54;
    const length=w*Math.cos(yaw), h=w*image.height/image.width;
    x+=(w-length)/2;
    w=length;
    reflected(image,x,bob,w,t,.26);
    const pitch=.012*response*Math.sin(t*.48+1.4);
    // Clip the hull at the local crest. Repainting a rectangular patch of sea
    // after the hull also erased its reflection and part of the trailing wake.
    c.save(); c.beginPath();
    c.moveTo(x-w*.25,bob-h*1.5-20); c.lineTo(x+w*1.25,bob-h*1.5-20);
    for(let i=80;i>=-16;i--) {
      const u=i/64, px=x+w*u;
      const base=bob+(u-.5)*w*(heel+pitch-(bob-horizon)*Math.sin(yaw)/785);
      const wave=response*(1.6*Math.sin(px*.074+t*2.2)+.8*Math.sin(px*.135-t*1.72));
      c.lineTo(px,base-2.1+wave);
    }
    c.closePath(); c.clip();
    c.translate(x+w*.5,bob); c.rotate(heel);
    let lastX=-w*.5;
    for (let i=0;i<40;i++) {
      const u=(i+1)/40, inv=1/(1+(u-.5)*Math.sin(yaw)*w/785);
      const next=(u-.5)*w*inv;
      if (i===0) lastX=-.5*w/(1-.5*Math.sin(yaw)*w/785);
      const mid=(i+.5)/40-.5;
      const scale=1/(1+mid*Math.sin(yaw)*w/785);
      const base=(bob-horizon)*(scale-1)+mid*w*pitch;
      c.drawImage(image,i*image.width/40,0,image.width/40,image.height,
        lastX,base-h*scale+h*.063,next-lastX+.32,h*scale);
      lastX=next;
    }
    c.restore();
    c.lineWidth=.9;
    for (let i=0;i<65;i++) {
      const u=(i/65+t*.35)%1, spread=Math.sin(i*61.27);
      const px=x+w*(forward ? .09-u*.28 : .91+u*.28), py=bob+w*.41*heel+u*(1+spread*3)+Math.sin(i+t);
      const opacity=.27*Math.sin(Math.PI*u)**.75*(.65+.35*proximity);
      c.strokeStyle='rgba(202,215,210,'+opacity+')';
      c.beginPath(); c.moveTo(px,py); c.lineTo(px+2+u*3,py+.3); c.stroke();
    }
  }

  // Separate rocky outcrops at natural breaks in the photographed coastline.
  const rockCuts=[[0,1078],[1078,1187],[1187,1328],[1328,1527],[1527,1627]].map(([a,b])=>{
    const cut=document.createElement('canvas');
    cut.width=b-a; cut.height=art.isles.height;
    cut.getContext('2d').drawImage(art.isles,a,0,b-a,cut.height,0,0,cut.width,cut.height);
    return cut;
  });
  function seaStacks(progress,a,b,t) {
    if (progress<=a || progress>=b) return;
    const u=(progress-a)/(b-a);
    const side=a>.5 ? -1 : 1;
    // A long headland lies well beyond the reef. Rock bases and reflections
    // rise from the same sea plane as the ships, even when the camera heaves.
    const ranges=[1160,490,390,240,185], spans=[910,19,27,29,11];
    const bearings=[.10,.34,.22,.28,.18];
    c.save();
    for (let i=0;i<rockCuts.length;i++) {
      const z=ranges[i]+620*(1-u);
      const point=project(side*(bearings[i]*ranges[i]+330-1120*u),z);
      const w=spans[i]*point.scale;
      c.globalAlpha=arc(u,0,.16,.88,1)*(i===0 ? .84 : .96);
      const left=point.x-w/2;
      reflected(rockCuts[i],left,point.y,w,t,.19);
      vessel(rockCuts[i],left,point.y,w,0);
    }
    c.restore();
  }

  function pirateRun(p,t,race,events) {
    const presence=race ? arc(p,.17,.34,.82,.93) : arc(p,.26,.39,.73,.85);
    if (!presence) return;
    // The pursuer gains in bursts, holds the same quarter to exchange fire,
    // then falls astern when we reach the lee of the headland.
    const gain=.24*between(p,.29,.43)+.28*between(p,.48,.57)+.48*between(p,.625,.665);
    const near=race ? between(p,.27,.68) : gain*(1-.85*between(p,.674,.845));
    const w=(race ? 220 : 575)*near+42;
    const x=race ? 340+140*Math.sin(p*9)-620*between(p,.72,.92)
                 : -115+410*gain+45*gain*Math.sin((p-.63)*135)-560*between(p,.674,.85);
    c.save(); c.globalAlpha=presence;
    passShip(art.pirate,x,w,near,t,true);
    if (!race) for (const event of events) {
      const age=t-event;
      if (age<0 || age>14) continue;
      const y=374+30*near;
      // Two near misses land between the vessels. The plume rises quickly,
      // collapses into spray and leaves an expanding ring in the swell.
      for(let j=0;j<2;j++){
        const dt=age-1.05-j*.82;
        if(dt<=0 || dt>=3.6) continue;
        const sx=670+110*j-12*dt, sy=y+18+13*j+2*Math.sin(t*.72);
        const height=50*(1-Math.exp(-10*dt))*Math.exp(-1.9*dt);
        c.save(); c.globalAlpha*=1-dt/3.6;
        c.strokeStyle='rgba(214,233,227,.64)'; c.lineWidth=1.2;
        c.beginPath(); c.ellipse(sx,sy,2+dt*14,1+dt*2.3,0,0,Math.PI*2); c.stroke();
        for(let n=0;n<34;n++){
          const spread=Math.sin(n*31.7), fraction=(n+.5)/34;
          c.fillStyle='rgba(225,241,236,'+(.26+.32*fraction)+')';
          c.beginPath(); c.ellipse(sx+spread*(2+dt*11)*fraction,sy-height*fraction*(1-.4*Math.abs(spread)),2.4,1.5+2*fraction,spread*.6,0,Math.PI*2); c.fill();
        }
        c.restore();
      }
      for (let k=0;k<8;k++) {
        const delay=k*.085, dt=age-delay;
        if (dt<0) continue;
        const cx=x+w*(.29+k*.055)-dt*(2+k*.22), cy=y-w*.08-dt*(1+k*.25);
        const radius=3+Math.sqrt(dt)*(3.1+k*.31);
        if (dt<.17) { c.fillStyle='rgba(255,216,134,.9)'; c.fillRect(cx-3,cy-2,6,3); }
        const puff=c.createRadialGradient(cx,cy,0,cx,cy,radius);
        puff.addColorStop(0,'rgba(205,199,178,'+(.54*(1-dt/15))+')');
        puff.addColorStop(1,'rgba(169,168,157,0)'); c.fillStyle=puff;
        c.fillRect(cx-radius,cy-radius,2*radius,2*radius);
      }
    }
    c.restore();
  }

  const draw=(position,leg=0,t=position,atAnchor=false,events=[]) => {
    lastFrame=[position,leg,t,atAnchor,events];
    c.setTransform(canvas.width/1280,0,0,canvas.height/720,0,0);
    const route=position/2, progress=clamp(position/legSeconds);
    const warm=leg===0 ? between(progress,.40,.87) : 1;
    const storm=leg===2 ? arc(progress,.06,.34,.63,.91) : 0;
    const rain=leg===0 ? 1-between(progress,.40,.67) : storm;
    const underway=atAnchor ? 0 : arc(progress,0,.025,.90,1);
    // In clear weather the ship still encounters swell. The keys shelter the
    // outward passage; the pursuit and exposed headland pick up a beam sea.
    const pursuit=leg===1 ? arc(progress,.25,.53,.69,.88) : 0;
    const headland=leg===3 ? arc(progress,.21,.48,.73,.90) : 0;
    const lee=leg===2 ? arc(progress,.66,.79,.85,.99) : 0;
    const fairSwell=.44*pursuit+.66*headland+.27*lee;
    windTime=t;
    wind=voyageWind(leg,warm,storm,underway,t)+underway*(.17*pursuit+.14*headland);
    const departure=1-between(progress,0,leg===0 ? .054 : .15);
    const arrival=between(progress,leg===0 ? .64 : .76,1);
    const protectedWater=leg===1 ? .47*(1-between(progress,.18,.50))
      : leg===3 ? .57*(1-between(progress,.16,.41)) : .32*lee;
    const shelter=Math.max(departure*.91,arrival*(leg===3 ? .68 : .91),protectedWater);
    // Long swells arrive in sets. The harbor damps the ship before it stops.
    const set=.90+.15*Math.sin(t*.093)+.09*Math.sin(t*.147+.7);
    const open=underway*(1-.77*warm+2.1*storm+fairSwell)*set*(1-.78*shelter);
    seaMotion=open;
    const phase=t*.68+.28*Math.sin(t*.23)+.34*Math.sin(t*.095);
    const deckSwell=underway*(1-.77*warm+2.1*storm);
    const swell=Math.sin(t*.68+.16*Math.sin(t*.23));
    const cross=Math.sin(t*.47+1.1);
    const roll=(.30+.70*deckSwell)*(.019*swell+.009*cross+.0018*Math.sin(t*1.7));
    const lift=(.35+.65*deckSwell)*(6*Math.sin(t*.68-.8)+3*cross);
    eyeX=.32*cross+.15*swell;
    eyeHeight=3.8+.15*swell;
    const lean=3*Math.sin(t*.68-.5)+1.8*cross;
    c.save(); c.translate(640,354+lift); c.rotate(roll); c.translate(-640,-354);
    const evening=leg===3 ? between(progress,.37,.93) : 0;
    // Integrate a linear acceleration and braking ramp on each passage.
    const ramp=30;
    const speedIntegral=position<ramp ? position*position/(2*ramp)
      : position>legSeconds-ramp ? legSeconds-ramp-(legSeconds-position)**2/(2*ramp)
      : position-ramp/2;
    // Build speed into the escape and bleed it off in shelter. The added
    // distance returns smoothly to zero before the next harbor clock handoff.
    const chaseAdvance=leg===1 ? 73*arc(progress,.51,.675,.69,.88) : 0;
    const distance=leg*(legSeconds-ramp)+speedIntegral+chaseAdvance;
    // Harbor walls shelter short breakers. Offshore rain, exposed headlands
    // and the squall build up to the full storm surface on the same clock.
    const harborShelter=1-portExposure(leg,position);
    const waterShelter=Math.max(.91*harborShelter,protectedWater,leg===3 ? arrival*.68 : 0);
    const roughness=clamp((.28+.44*(1-warm)+.96*storm+.54*fairSwell)*(1-.83*waterShelter));
    const travel=1.7*(speedIntegral+chaseAdvance);
    const pose=departurePose(leg,travel);
    const surface=blendSea(t,distance,warm,storm,leg===3 ? evening : null,roughness,rain,between(progress,.04,.14),pose.bearing,waterPose(leg,pose));
    c.drawImage(surface,-52,-30,1384,780);
    // Kilometres beyond the quay, the distant ridge barely changes bearing.
    if (leg===0) {
      c.globalAlpha=1-between(progress,.22,.52);
      c.drawImage(land,-1520-travel*.22-1000*pose.yaw,281,2400,80); c.globalAlpha=1;
      if (position<100) {
        waterfront(pose);
        const boat=turnProject(-15,50,pose);
        if (boat.depth>5 && boat.x>-100 && boat.x<1380) {
          const w=4.8*boat.scale;
          const y=boat.y+.06*boat.scale*Math.sin(t*.82);
          reflected(art.tender,boat.x-w/2,y,w,t,.19);
          vessel(art.tender,boat.x-w/2,y,w,.018*Math.sin(t*.6));
        }
      }
    }
    rainfall.air(c,t,rain,storm);
    // Opposing course. The merchant rises on a different swell from our deck.
    const x=1480-(route-14)*53;
    const proximity=Math.exp(-Math.pow((x-485)/820,2));
    if (leg===0) {
      passShip(merchant,x,245+190*proximity,proximity,t);
      const approach=ease((progress-.14)/.17);
      const navyX=910-455*approach-Math.max(0,progress-.31)*12400;
      const near=ease((progress-.16)/.17);
      if (progress>.14 && progress<.46) {
        c.globalAlpha=ease((progress-.14)/.025);
        passShip(navy,navyX,32+560*near,near,t+.9);
        c.globalAlpha=1;
      }
      seaStacks(progress,.48,.78,t);
    } else {
      if (progress<.15) landfall(ports[leg-1],1,t,pose);
      seaStacks(progress,.12,.41,t);
      if (leg!==2) seaStacks(progress,.57,.83,t);
      if (leg===1 || leg===3) pirateRun(progress,t,leg===3,events);
    }
    landfall(ports[leg],arrival,t);
    rainfall.drops(c,t,rain,wind,storm,false);
    c.restore();
    c.save();
    c.translate(lean*.45, lift*.18);
    const exposure=underway*(1-shelter)*(.15+.43*rain+.52*storm+.49*fairSwell);
    rainfall.bowSpray(c,phase,exposure,wind,false);
    if (warm<1) c.drawImage(decks.get(foredeck)(),-7,-5,1294,730);
    if (warm>0 && storm<1 && evening<1) { c.globalAlpha=warm; c.drawImage(decks.get(sunDeck)(),-7,-5,1294,730); }
    if (evening>0) { c.globalAlpha=evening; c.drawImage(decks.get(duskDeck)(),-7,-5,1294,730); }
    if (storm>0) { c.globalAlpha=storm; c.drawImage(decks.get(wetDeck)(),-7,-5,1294,730); }
    c.globalAlpha=1;
    telltale(c,wind,t);
    rainfall.bowSpray(c,phase,exposure,wind,true);
    rainfall.drops(c,t,rain,wind,storm,true);
    const chart=leg===2 ? between(progress,.985,1) : leg===3 ? 1-between(progress,.02,.10) : 0;
    if (chart>0) {
      c.save(); c.globalAlpha=chart; c.translate(1020,655+(1-chart)*85); c.rotate(-.16);
      c.transform(1,0,-.27,.58,0,0); c.drawImage(art.map,-140,-80,280,175); c.restore();
    }
    c.restore();
  };
  draw.dispose=()=>{resize.disconnect(); [water,warmWater,tempest,eveningSea].forEach(render=>render.dispose?.());};
  return draw;
}

