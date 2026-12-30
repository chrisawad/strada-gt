import * as THREE from 'three'
import { lighting, type Lighting } from './light.ts'
import { bodyGeometry, wheelGeometry } from './body.ts'
import { canvasMap, meshData, numeral } from './art.ts'
import { outlet, paintJet } from './nitrous.ts'
import { paints, type Car } from '../game/drive.ts'
import { clamp, TAU } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'

const bodyVertex = /* glsl */ `
  attribute vec3 tint;
  varying vec3 world,N,albedo,local;varying float styleId;
  void main(){
    world=(modelMatrix*vec4(position,1.)).xyz;
    local=position; N=mat3(modelMatrix)*normal;
    albedo=tint;styleId=uv.x;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`

const bodySurface =
  lighting +
  /* glsl */ `
varying vec3 world,N,albedo,local;varying float styleId;
uniform float brake,fade;
uniform vec3 lacquer;
uniform sampler2D badge;

vec3 surroundings(vec3 r){
  vec3 col=sky(r);
  // Low reflections include dark tarmac and broken silhouettes along the verge.
  vec2 p=world.xz+r.xz*17.;
  float wall=.119+.166*sin(dot(p,vec2(.32,.12)))+.061*sin(dot(p,vec2(.87,-1.42)));
  float leaves=.028*sin(7.*p.x+p.y*2.)+.026*cos(11.*p.y);
  vec3 trees=sceneId==1 ? vec3(.34,.17,.095):vec3(.071,.09,.086);
  trees+=.028*sin(p.x*23.+11.*p.y)+.09*smoothstep(.096,.17,r.y);
  float horizon=smoothstep(wall-.013,wall+.015,r.y+leaves);
  if(sceneId==5){
    vec3 snow=mix(vec3(.32,.42,.59),vec3(.59,.7,.85),smoothstep(.12,.8,-r.y));
    vec3 forest=vec3(.08,.11,.21)+.09*leaves+.07*sin(p.x*3.+p.y);
    vec3 rim=mix(forest,col,horizon);
    return mix(rim,snow,smoothstep(.01,.31,-r.y));
  }
  if(sceneId==4) {
    vec3 neon=mix(vec3(.04,.73,1.),vec3(1.,.01,.45),smoothstep(-.25,.25,r.x));
    float ribbon=exp(-abs(r.y-.06*sin(p.x*.34)) * 18.);
    return col*(.63+.37*horizon) + neon*ribbon*(.6+.25*cos(p.y*.3));
  }
  col=mix(trees,col,horizon);
  col=mix(col,vec3(.095,.096,.11),smoothstep(.01,.28,-r.y));
  col+=vec3(.44,.38,.29)*smoothstep(-.118,-.105,r.y)*(1.-smoothstep(-.10,-.075,r.y));
  return col;
}
void main(){
  vec3 d=world-cameraPosition;
  vec3 ray=normalize(d);
  vec3 n=normalize(N);
  if(dot(n,ray)>0.)n=-n;
  if(simpleTV==0 && sceneId==3 && (styleId<.5 || (styleId>1.5 && styleId<2.5)) && length(d)<12.){
    // Beads are fixed to the body panels, rather than to the camera.
    vec2 uv=(local.xz+local.y*vec2(.38,.81))*76.;
    vec2 id=floor(uv);
    vec2 spot=fract(sin(vec2(dot(id,vec2(31.4,73.7)),dot(id,vec2(441.,138.))))*857.34)*.6+.2;
    vec2 radial=fract(uv)-spot;
    float drop=1.-smoothstep(.05,.19,length(radial));
    n=normalize(n+drop*vec3(radial.x,.02,radial.y)*3.5);
  }
  float noV=max(dot(n,-ray),0.);
  float edge=pow(1.-noV,4.);
  vec3 r=reflect(ray,n);
  float lit=sunlight(world+n*.093);
  float diff=max(dot(n,sunDir),0.);
  float spot=max(0.,dot(r,sunDir));
  // The same screen door is applied to every layer of a nearby ghost.
  // Intersecting cars fade without exposing back faces through the bodywork.
  if(fade<.999 && fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))>fade) discard;
  vec3 clearCoat=surroundings(r);
  vec3 highlight=sunColor*(pow(spot,56.)*.24+pow(spot,670.)*1.18)*lit;
  float ao=smoothstep(-.035,.57,local.y)*.63+.37;
  vec3 color=albedo;
  if(styleId<.5){
    // Tinted metallic base plus an untinted, angle-dependent clear coat.
    vec3 skyLight=vec3(.32,.405,.59)*(.74+max(n.y,0.));
    float flop=.61+.23*max(n.y,.0)+.24*pow(1.-noV,1.3);
    vec3 base=pow(lacquer,vec3(1.28))*(skyLight+sunColor*lit*(.28+.69*diff))*flop;
    float coat=.19+.77*pow(1.-noV,2.72);
    vec3 glint=clearCoat*(.84+lit*.34)*coat;
    color=mix(base,glint,coat*.8)+glint*(1.-.77*coat)+highlight+lacquer*pow(spot,10.)*lit*.28;
    color*=1.-.11*exp(-abs(abs(local.x)-.51)*55.)*smoothstep(1.72,1.87,local.z)*(1.-smoothstep(2.02,2.12,local.z));
    if(sceneId==3)color=mix(color,clearCoat,.15+.18*edge);
    if(sceneId==4)color+=.26*clearCoat;
    if(sceneId==5)color+=.21*clearCoat;
    color*=ao;
  }else if(styleId<1.5){
    color=albedo*diffuse(n,lit)+clearCoat*(.033+.22*edge)+highlight*.19;
    if(local.z>2.27&&abs(local.x)<.276&&abs(local.y-.556)<.073){
      vec2 tc=vec2(local.x/.552+.5,(local.y-.556)/.146+.5);
      color=texture2D(badge,tc).rgb;
    }
  }else if(styleId<2.5){
    color=albedo*.122+clearCoat*(.38+.62*edge)+highlight*.64;
    color*=vec3(.80,.90,1.);
    color+=vec3(.025,.036,.057)*max(0.,n.y);
  }else if(styleId<3.5){
    color=albedo*diffuse(n,lit)*.58+clearCoat*(.1+.29*edge)+highlight*.3;
  }else if(styleId<4.5){
    color=albedo*(.27+clearCoat*1.06)+.1*diffuse(n,lit)+highlight;
  }else if(styleId<5.5){
    color=vec3(1.,.37+.51*brake,.21+.38*brake);
  }else if(styleId<6.5) {
    float y=1.-smoothstep(.0,.054,abs(local.y-.75));
    color=vec3(.188+y*.313+.35*brake,.002,.014)+clearCoat*.052;
  }else if(styleId<7.5){
    color=vec3(.84,.95,1.);
  }else if(styleId<8.5){
    color=albedo*(.62+.53*diffuse(n,lit))+.048*edge;
  }else if(styleId<9.5){
    vec2 tc=vec2((local.x+local.z)*59.,local.y*72.);
    tc.x+=.5*mod(floor(tc.y),2.);
    float mesh=smoothstep(.351,.45,length(fract(tc)-.5));
    color=vec3(.016)+mesh*vec3(.076,.08,.086)*(.62+.38*lit);
  }else{
    color=albedo*(.29+.47*diffuse(n,lit))+clearCoat*(.11+edge*.31)+highlight*.6;
    color*=.93+.08*step(.5,fract((local.x+local.y*.3+local.z)*125.));
  }
  // Shoulder rolloff preserves panel detail in silver and brightly lit paint.
  vec3 hot=max(vec3(0.),color-.83);
  color=color-hot+.17*(1.-exp(-5.88*hot));
  gl_FragColor=vec4(atmosphere(color,ray,length(d)),1.);
}`

export function carKit(detail: boolean, distant = false) {
  const badge = canvasMap(256, 64, (ctx) => {
    ctx.fillStyle = '#101214'
    ctx.fillRect(0, 0, 256, 64)
    ctx.font = 'italic 900 40px Arial'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#deddda'
    ctx.fillText('STRADA', 100, 34)
    ctx.fillStyle = '#ffda24'
    ctx.fillText('GT', 216, 34)
  })
  const glow = canvasMap(128, 64, (ctx) => {
    ctx.scale(2, 1)
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,35,14,.95)')
    g.addColorStop(0.22, 'rgba(255,0,0,.45)')
    g.addColorStop(0.54, 'rgba(234,0,0,.15)')
    g.addColorStop(1, 'rgba(230,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 64, 64)
  })
  return {
    body: bodyGeometry(detail, distant),
    wheel: distant ? null : wheelGeometry(detail),
    badge,
    glow,
    jets: exhaustGeometry(),
    flame: canvasMap(96, 192, paintJet),
  }
}

// Both outlets share one mesh and only cost a draw while the bottle is open.
// Sample the brightest row of the plume radially across each pipe opening.
function exhaustGeometry() {
  const pos: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  for (const side of [-1, 1]) {
    const hub = pos.length / 3
    pos.push(side * outlet.x, 0, 0.012)
    uv.push(0.5, 0.95)
    for (let k = 0; k < 16; k++) {
      const angle = (k / 16) * TAU
      pos.push(side * outlet.x + 0.165 * Math.cos(angle), 0.165 * Math.sin(angle), 0.012)
      uv.push(0, 0.95)
      indices.push(hub, hub + 1 + k, hub + 1 + ((k + 1) % 16))
    }
    for (const axis of [-1, 1]) {
      const i = pos.length / 3
      for (const z of [0, 1]) {
        for (const x of [-1, 1]) {
          pos.push(side * outlet.x + 0.22 * x, 0.22 * x * axis, z)
          uv.push((x + 1) / 2, 1 - z)
        }
      }
      indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
    }
  }
  return meshData(pos, uv, indices)
}

export function vehicle(light: Lighting, kit: ReturnType<typeof carKit>, tv = false) {
  const group = new THREE.Group(),
    suspension = new THREE.Group()
  const paint = { value: numeral(0x0561ff) },
    brake = { value: 0 },
    fade = { value: 1 }
  const material = new THREE.ShaderMaterial({
    defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
    uniforms: { ...light, lacquer: paint, brake, fade, badge: { value: kit.badge } },
    vertexShader: bodyVertex,
    fragmentShader: bodySurface,
    side: THREE.DoubleSide,
  })
  const model = new THREE.Mesh(kit.body, material)
  if (tv) model.renderOrder = -2
  group.add(suspension)
  suspension.add(model)
  const flame = new THREE.MeshBasicMaterial({
    map: kit.flame,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    forceSinglePass: true,
  })
  const jets = new THREE.Mesh(kit.jets, flame)
  jets.position.set(0, outlet.y, outlet.z)
  jets.visible = false
  suspension.add(jets)
  const wheels: THREE.Mesh[] = []
  for (const side of [-1, 1])
    for (const z of [-1.355, 1.365]) {
      if (!kit.wheel) continue
      const w = new THREE.Mesh(kit.wheel, material)
      if (tv) w.renderOrder = -2
      w.position.set(side * (z > 0 ? 0.907 : 0.856), 0.354, z)
      w.scale.x = side
      group.add(w)
      wheels.push(w)
    }
  const lamps = new THREE.SpriteMaterial({
    map: kit.glow,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  for (const side of [-1, 1]) {
    const sprite = new THREE.Sprite(lamps)
    sprite.position.set(side * 0.58, 0.756, 2.277)
    sprite.scale.set(1.22, 0.39, 1)
    suspension.add(sprite)
  }
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.3, 6.9),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { fade },
      vertexShader: `varying vec2 tc;
    void main(){tc=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 tc;uniform float fade;
    void main(){
      vec2 p=abs(tc-.5)*vec2(4.3,6.9);
      float d=length(max(p-vec2(.77,1.83),vec2(0.)));
      float a=.54*(1.-smoothstep(.06,.64,d))+.38*(1.-smoothstep(.14,1.13,d));
      gl_FragColor=vec4(.013,.009,.022,a*fade);
    }`,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.047
  shadow.renderOrder = -5
  group.add(shadow)
  let paintId = -1
  function set(c: Car, track: Track, opacity = 1) {
    if (c.paint !== paintId) {
      paintId = c.paint
      paint.value = numeral(parseInt(paints[c.paint].slice(1), 16))
    }
    const f = track.sample(c.s, c.x)
    const bump = clamp((Math.abs(c.x) - track.info.width + 0.44) * 2) * 0.024
    group.position.set(f.x, f.y + 0.004 + bump * (1 + Math.sin(c.s * 4)), f.z)
    const yaw = c.yaw + c.slip
    group.rotation.set(
      Math.atan(f.slope + f.bank * yaw),
      -f.heading - yaw,
      Math.atan(f.bank - f.slope * yaw),
      'YXZ',
    )
    suspension.rotation.z = c.roll * 0.027
    suspension.rotation.x = -c.accel * 0.0025
    suspension.position.y = bump * 0.17
    brake.value = c.braking ? 1 : 0
    jets.visible = c.boosting
    if (jets.visible) {
      const t = light.clock.value
      jets.scale.z = 0.98 + 0.12 * Math.sin(t * 28) + 0.08 * Math.sin(t * 51)
      flame.opacity = opacity * 0.78
    }
    fade.value = opacity
    lamps.opacity = (c.braking ? 1 : light.sceneId.value >= 3 ? 0.73 : 0.34) * opacity
    for (const w of wheels) {
      if (!w.visible) continue
      w.rotation.order = 'YXZ'
      w.rotation.y = w.position.z < 0 ? -c.steer * 0.23 + c.slip : 0
      w.rotation.x = -c.s / 0.35
    }
  }
  function useGeometry(source: ReturnType<typeof carKit>) {
    model.geometry = source.body
    for (const wheel of wheels) {
      wheel.visible = !!source.wheel
      if (source.wheel) wheel.geometry = source.wheel
    }
  }
  return { group, set, useGeometry }
}
