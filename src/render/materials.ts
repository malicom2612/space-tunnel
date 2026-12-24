import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { SurfaceMaps } from './surfaces';
import './shaders';

interface Spec {
  attributes: string[];
  uniforms?: string[];
  samplers?: string[];
  blend?: 'add' | 'premultiplied';
}

export const FLASHES = 4;

/** Creates the custom materials and keeps their shared uniforms in step. */
export class Materials {
  private readonly all: ShaderMaterial[] = [];
  readonly flashPos = new Array<number>(FLASHES * 4).fill(1);
  readonly flashColor = new Array<number>(FLASHES * 3).fill(0);

  constructor(private readonly scene: Scene) {}

  create(shader: string, spec: Spec): ShaderMaterial {
    const m = new ShaderMaterial(shader, this.scene, shader, {
      attributes: spec.attributes,
      uniforms: [
        'world',
        'viewProjection',
        'eye',
        'fogColor',
        'fogDensity',
        'post',
        'flashPos',
        'flashColor',
        ...(spec.uniforms ?? []),
      ],
      samplers: spec.samplers ?? [],
      needAlphaBlending: !!spec.blend,
    });
    m.backFaceCulling = false;
    if (spec.blend) {
      m.alphaMode = spec.blend === 'add' ? Constants.ALPHA_ONEONE : Constants.ALPHA_PREMULTIPLIED;
      m.disableDepthWrite = true;
    }
    this.all.push(m);
    return m;
  }

  surface(maps: SurfaceMaps, anisotropy: number): ShaderMaterial {
    const m = this.create('surface', {
      attributes: ['position', 'normal', 'tangent3', 'uvl', 'light', 'direction'],
      uniforms: ['lampPos', 'lampDir'],
      samplers: ['albedoMap', 'detailMap'],
    });
    const texture = (data: Uint8Array) => {
      const t = new RawTexture2DArray(
        data,
        maps.size,
        maps.size,
        maps.layers,
        Constants.TEXTUREFORMAT_RGBA,
        this.scene,
        true,
        false,
        Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
      );
      t.wrapU = t.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
      t.anisotropicFilteringLevel = anisotropy;
      return t;
    };
    m.setTexture('albedoMap', texture(maps.albedo));
    m.setTexture('detailMap', texture(maps.detail));
    return m;
  }

  /** Once per frame. */
  update(eye: Vector3, fog: Color3, fogDensity: number, post: boolean): void {
    for (const m of this.all) {
      m.setVector3('eye', eye);
      m.setColor3('fogColor', fog);
      m.setFloat('fogDensity', fogDensity);
      m.setFloat('post', post ? 1 : 0);
      m.setArray4('flashPos', this.flashPos);
      m.setArray3('flashColor', this.flashColor);
    }
  }
}
