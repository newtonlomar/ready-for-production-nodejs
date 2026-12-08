import {
  CanvasTexture,
  Color,
  LinearFilter,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  type ColorRepresentation,
} from 'three';

/** Warm pastel palette shared by the whole park. */
export const PAL = {
  cream: 0xfbf0dc,
  road: 0xffe3b0,
  shoulder: 0xeef0b8,
  grass: 0x8bd99c,
  grassDark: 0x74cd90,
  sage: 0xa9dc92,
  coral: 0xff8f7a,
  coralDark: 0xe8705f,
  butter: 0xffd978,
  sky: 0x8ccdf0,
  lilac: 0xc3aaf0,
  peach: 0xffb68c,
  mint: 0x86dab6,
  pink: 0xff9fbd,
  white: 0xfffaf2,
  ink: 0x4a4560,
  window: 0x55678f,
  trunk: 0xc89b7b,
  leaf: 0x72cc86,
  leafDark: 0x58b877,
  sky2: 0xcfeaf7,
  fog: 0xe8f4ea,
} as const;

const cache = new Map<string, MeshStandardMaterial>();

/** One matte clay material per color. */
export function mat(color: ColorRepresentation, roughness = 0.9): MeshStandardMaterial {
  const key = `${new Color(color).getHexString()}:${roughness}`;
  let m = cache.get(key);
  if (!m) {
    m = new MeshStandardMaterial({ color, roughness, metalness: 0 });
    cache.set(key, m);
  }
  return m;
}

/** Single material for every merged, vertex-coloured mesh. */
export const vertexMat = new MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.88,
  metalness: 0,
});

/** Shared white material for instanced meshes that use per-instance colours. */
export const instanceMat = new MeshStandardMaterial({
  color: 0xffffff,
  roughness: 0.9,
  metalness: 0,
});

let blobTex: CanvasTexture | undefined;
/** One shared soft radial-gradient texture: fake contact shadows and glows. */
export function blobTexture(): CanvasTexture {
  if (blobTex) return blobTex;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  blobTex = new CanvasTexture(c);
  blobTex.colorSpace = SRGBColorSpace;
  blobTex.minFilter = LinearFilter;
  blobTex.generateMipmaps = false;
  return blobTex;
}

/** Warm plum-tinted blob used for every contact shadow. */
export const blobShadowMat = new MeshBasicMaterial({
  map: blobTexture(),
  color: 0x6b4a7a,
  transparent: true,
  opacity: 0.3,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});
