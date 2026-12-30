import * as THREE from 'three'
import { numeral, type Art } from './art.ts'
import { forkCount } from '../game/storm.ts'
import type { CircuitId } from '../game/tracks.ts'

const skies = {
  // texture origin, horizon, elevation scale, light yaw, light slope, haze, ambient, direct
  riviera: [0.408, 0.368, 0.78, -0.433, 0.075, 0xf5ccae, 0x89909f, 0xffb975],
  canyon: [0.555, 0.486, 0.854, 0.96, 0.67, 0xe3c3ad, 0x998699, 0xffd5a7],
  alpine: [0.824, 0.528, 0.891, -1.5, 0.92, 0xb7d4ed, 0x7d96ad, 0xfff9ea],
  harbor: [0.474, 0.398, 0.8, -1.1, 0.89, 0x534065, 0x7e76a5, 0x7776ae],
  hakone: [0.5, 0.462, 0.84, -0.42, 0.76, 0x869eae, 0x8091a3, 0x596472],
  lapland: [0.365, 0.333, 0.995, -0.69, 0.61, 0x809cc6, 0x829ac6, 0x788bb0],
}

export function setupLight(id: CircuitId, art: Art) {
  const [u, h, scale, angle, pitch, haze, ambient, sunlight] = skies[id]
  const sun = new THREE.Vector3(Math.sin(angle), pitch, -Math.cos(angle)).normalize()
  return {
    panorama: { value: art.sky },
    bolts: { value: art.bolts },
    flash: { value: new THREE.Vector4(0, 1, 0, 0) },
    fork: { value: 0 },
    skyUV: { value: new THREE.Vector3(u, h, scale) },
    sunDir: { value: sun },
    hazeColor: { value: numeral(haze) },
    fillLight: { value: numeral(ambient) },
    sunColor: { value: numeral(sunlight) },
    sceneId: { value: { riviera: 0, canyon: 1, alpine: 2, hakone: 3, harbor: 4, lapland: 5 }[id] },
    auroraTime: { value: 0 },
    shadowTex: { value: null as THREE.DepthTexture | null },
    shadowMatrix: { value: new THREE.Matrix4() },
    shadowPixel: { value: new THREE.Vector2() },
    baking: { value: 0 },
    speed: { value: 0 },
    silhouettes: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    shadowCount: { value: 0 },
    motion: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    lamps: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
    lampGrid: { value: new THREE.Vector4() },
    simpleTV: { value: 0 },
    reflecting: { value: 0 },
    reflection: { value: null as THREE.Texture | null },
    reflectionMatrix: { value: new THREE.Matrix4() },
    signal: { value: -1 },
    clock: { value: 0 },
  }
}
export type Lighting = ReturnType<typeof setupLight>

// Shaders work on display-referred photographic samples. The environment is
// sampled with the same azimuth in the sky, glossy bodywork and road highlights.
export const environment = /* glsl */ `
uniform sampler2D panorama;
uniform sampler2D bolts;
// Horizontal bearing, cloud illumination and channel intensity.
uniform vec4 flash;
uniform float fork;
const vec3 stormLight=vec3(.62,.77,1.);
uniform vec3 skyUV,sunDir,hazeColor,fillLight,sunColor;
#ifdef TV_CIRCUIT
const int sceneId = TV_CIRCUIT;
#else
uniform int sceneId;
#endif
uniform float clock,auroraTime;
#ifdef TV_CIRCUIT
uniform int simpleTV;
#else
const int simpleTV = 0;
#endif
vec3 sky(vec3 ray){
  float heading=atan(ray.x,-ray.z);
  // Preserve the aspect ratio of distant ridges in the driving field of
  // view. The coastal panorama has a single sun, even behind the camera.
  float angle=sceneId==0?heading+.41*sin(heading)+.125*sin(2.*heading):2.*heading;
  float u=fract(angle*.15915494+skyUV.x);
  float elevation=asin(clamp(ray.y,-1.,1.));
  float v=clamp(skyUV.y+elevation*skyUV.z,.004,.997);
  // Overlap the two edges of the panorama on the far side of the lap.
  // An angular wrap must not select the lowest mip across a one-pixel seam.
  vec3 c=textureLod(panorama,vec2(u*.945,v),0.).rgb;
  if(u<.058) c=mix(textureLod(panorama,vec2(.945+u*.945,v),0.).rgb,c,smoothstep(0.,.058,u));
  if(sceneId==5){
    // Slow luminous folds above the skyline, also visible in the frozen
    // road and the lacquer. Keep the mountains and shore stationary.
    float night=skyUV.y+elevation*skyUV.z;
    float ribbon=sin(heading*5.+.28*auroraTime)+.43*sin(heading*11.-.19*auroraTime);
    float height=.69+ribbon*.064;
    float curtain=exp(-abs(night-height)*15.)*smoothstep(.12,.30,elevation);
    c+=vec3(.018,.21,.147)*curtain*(.75+.25*sin(heading*90. + auroraTime*1.7));
    c+=vec3(.15,.04,.18)*curtain*smoothstep(height,height+.06,night);
    c=mix(c,vec3(.028,.055,.17),smoothstep(.88,1.1,night));
    return c;
  }
  if(sceneId==4) return mix(c,vec3(.053,.035,.15),smoothstep(.88,1.06,skyUV.y+elevation*skyUV.z));
  if(sceneId!=0){
    c=mix(c,hazeColor,.205*(1.-smoothstep(.025,.39,elevation)));
    c=mix(c,sceneId==3?vec3(.15,.21,.28):vec3(.075,.31,.56),smoothstep(.91,1.14,skyUV.y+elevation*skyUV.z));
  }
  if(sceneId==3 && flash.z>0.){
    float ahead=dot(ray.xz,vec2(flash.x,-flash.y));
    vec2 p=vec2(dot(ray.xz,flash.yx),ray.y)/max(.1,ahead);
    vec2 d=(p-vec2(0.,.32))*vec2(2.5,3.9);
    // Retain the photograph's darker cloud folds within the lit cloud.
    float halo=exp(-dot(d,d))*smoothstep(.4,.87,ahead);
    c+=stormLight*flash.z*(.063+halo*(.12+.32*c.b))*smoothstep(-.04,.15,p.y);
    vec2 cell=vec2(.5+p.x/.56,(p.y-.014)/.54);
    if(ahead>.65 && min(cell.x,cell.y)>0. && max(cell.x,cell.y)<1.){
      float arc=texture2D(bolts,vec2((cell.x+fork)/${forkCount}.0,cell.y)).a;
      c+=flash.w*arc*vec3(1.04,1.17,1.5);
    }
  }
  return c;
}
vec3 atmosphere(vec3 color,vec3 ray,float dist) {
  if(sceneId==5) return mix(color,hazeColor,(1.-exp(-max(0.,dist-16.)*.0039))*.91);
  if(sceneId==3){
    float rainHaze=1.-exp(-max(0.,dist-7.)*.0062);
    vec3 haze=hazeColor+stormLight*(flash.z*.22);
    color+=stormLight*flash.z*(.019+color*.21);
    return mix(color,haze,rainHaze*.94);
  }
  float mist=1.-exp(-max(0.,dist-14.)*.00165);
  float flare=pow(max(0.,dot(ray,sunDir)),9.);
  vec3 result=mix(color,hazeColor,mist*.86);
  result+=sunColor*flare*(.038+mist*.17);
  return result;
}
`

export const lighting =
  environment +
  /* glsl */ `
uniform sampler2D shadowTex;
uniform mat4 shadowMatrix;
uniform vec2 shadowPixel;
uniform int baking;
float sunlight(vec3 world){
  if(baking==1) return 1.;
  vec3 uv=(shadowMatrix*vec4(world,1.)).xyz*.5+.5;
  if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return 1.;
  vec2 d=shadowPixel;
  vec2 xy=uv.xy/d-.5;
  vec2 f=fract(xy);
  vec2 p=(floor(xy)+.5)*d;
  float z=uv.z-.00028;
  vec2 a=vec2(texture2D(shadowTex,p).x, texture2D(shadowTex,p+vec2(d.x,0.)).x);
  vec2 b=vec2(texture2D(shadowTex,p+vec2(0.,d.y)).x, texture2D(shadowTex,p+d).x);
  return dot(mix(step(z,a),step(z,b),f.y),vec2(1.-f.x,f.x));
}
vec3 diffuse(vec3 n,float shadow) {
  float ndl=clamp(dot(n,sunDir),0.,1.);
  return fillLight*(.63+.31*n.y)+sunColor*shadow*(.2+.72*ndl);
}
`
export const worldVertex = /* glsl */ `
varying vec3 world,N;
varying vec2 tex;
void main(){
  N=normal; tex=uv; world=position;
  gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`

export function backdrop(light: Lighting, tv = false) {
  const material = new THREE.ShaderMaterial({
    defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
    uniforms: light,
    depthWrite: false,
    depthTest: tv,
    vertexShader: `
    varying vec3 ray;
    void main() {
      gl_Position=vec4(position.xy,1.,1.);
      ray=vec3((position.x+projectionMatrix[2][0])/projectionMatrix[0][0],(position.y+projectionMatrix[2][1])/projectionMatrix[1][1],-1.)*mat3(viewMatrix);
    }`,
    fragmentShader:
      environment +
      `
    varying vec3 ray;
    void main(){
      vec3 dir=normalize(ray);
      float glow=max(0.,dot(dir,sunDir));
      vec3 c=sky(dir);
      if(sceneId==0){
        // Small waves catch streaks of orange light below the horizon.
        if(dir.y<-.004){
          vec2 p=dir.xz/max(.002,-dir.y);
          float wave=sin(p.y*41.+p.x*9.+clock*2.)*sin(p.x*6.+p.y*18.+clock);
          float glitter=pow(max(0.,dot(normalize(dir.xz),normalize(sunDir.xz))),77.);
          c+=vec3(1.,.72,.5)*(.024+.084*glitter)*wave*smoothstep(.006,.092,-dir.y);
        }
        float horizon=smoothstep(-.08,.085,dir.y);
        c=mix(c,c*vec3(.91,.965,1.)+vec3(.0,.006,.038),horizon);
        c+=vec3(1.,.76,.4)*(.08*pow(glow,95.)+.25*pow(glow,3100.)+.68*pow(glow,15000.));
      }
      else if(sceneId<3)c+=sunColor*(.35*pow(glow,24.)+.75*pow(glow,550.));
      gl_FragColor=vec4(c,1.);
    }`,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  // On TV, shade only the sky still visible behind the opaque scenery.
  mesh.renderOrder = tv ? 999 : -999
  return mesh
}

// Bake terrain, trees and roadside structures once, before adding the moving cars.
// The flatter shadow axis needs less resolution for the low coastal sunset.
export function bakeShadows(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  light: Lighting,
  center: THREE.Vector3,
  resolution: number,
) {
  const width = Math.min(renderer.capabilities.maxTextureSize, resolution)
  const shallow = light.sceneId.value === 0
  const height = shallow ? width / 2 : width
  const shadow = new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  })
  shadow.depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType)
  const y = shallow ? 285 : 610
  const camera = new THREE.OrthographicCamera(-790, 790, y, -y, 1, 2400)
  camera.position.copy(center).addScaledVector(light.sunDir.value, 1200)
  camera.lookAt(center)
  camera.updateMatrixWorld()
  light.baking.value = 1
  renderer.setRenderTarget(shadow)
  renderer.render(scene, camera)
  renderer.setRenderTarget(null)
  light.shadowMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  light.shadowTex.value = shadow.depthTexture
  light.shadowPixel.value.set(1 / width, 1 / height)
  light.baking.value = 0
  return shadow
}
