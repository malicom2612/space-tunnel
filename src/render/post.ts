import type { Camera } from '@babylonjs/core/Cameras/camera';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import type { Scene } from '@babylonjs/core/scene';

/** Bloom, tone mapping and vignette. Loaded on demand: phones never download it. */
export function createPost(scene: Scene, camera: Camera): DefaultRenderingPipeline {
  const p = new DefaultRenderingPipeline('post', true, scene, [camera]);
  p.samples = 4;
  p.bloomEnabled = true;
  p.bloomThreshold = 0.75;
  p.bloomWeight = 0.55;
  p.bloomKernel = 72;
  p.bloomScale = 0.5;
  p.imageProcessingEnabled = true;
  const image = p.imageProcessing;
  image.toneMappingEnabled = true;
  image.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  image.exposure = 1.25;
  image.contrast = 1.12;
  image.vignetteEnabled = true;
  image.vignetteWeight = 2.2;
  image.vignetteColor = new Color4(0, 0, 0, 0);
  return p;
}
