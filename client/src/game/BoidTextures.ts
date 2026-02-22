import { Graphics, RenderTexture, Renderer, Texture } from "pixi.js";

const BOID_SIZE = 8;
const TEX_PAD = 4; // padding around the shape so outlines aren't clipped
const TEX_W = BOID_SIZE + BOID_SIZE * 0.6 + TEX_PAD * 2;
const TEX_H = BOID_SIZE * 0.55 * 2 + TEX_PAD * 2;

export interface BoidTextures {
  base: Texture;
  selected: Texture;
  boosting: Texture;
  ownDefault: Texture;
}

function drawBoidPath(gfx: Graphics) {
  const s = BOID_SIZE;
  const cx = s * 0.6 + TEX_PAD; // offset so tip is at right edge
  const cy = TEX_H / 2;
  gfx.moveTo(cx + s, cy);
  gfx.lineTo(cx - s * 0.6, cy - s * 0.55);
  gfx.lineTo(cx - s * 0.25, cy);
  gfx.lineTo(cx - s * 0.6, cy + s * 0.55);
  gfx.closePath();
}

function renderVariant(
  renderer: Renderer,
  strokeColor: number,
  strokeWidth: number,
  strokeAlpha: number,
): Texture {
  const gfx = new Graphics();
  gfx.setFillStyle({ color: 0xffffff, alpha: 1 });
  drawBoidPath(gfx);
  gfx.fill();
  if (strokeWidth > 0) {
    gfx.setStrokeStyle({ width: strokeWidth, color: strokeColor, alpha: strokeAlpha });
    drawBoidPath(gfx);
    gfx.stroke();
  }
  const rt = RenderTexture.create({ width: Math.ceil(TEX_W), height: Math.ceil(TEX_H) });
  renderer.render({ container: gfx, target: rt });
  gfx.destroy();
  return rt;
}

export function createBoidTextures(renderer: Renderer): BoidTextures {
  return {
    base: renderVariant(renderer, 0, 0, 0),
    selected: renderVariant(renderer, 0x3498db, 2, 0.9),
    boosting: renderVariant(renderer, 0xffd700, 1.5, 0.7),
    ownDefault: renderVariant(renderer, 0xffffff, 1, 0.2),
  };
}

export const BOID_ANCHOR_X = (BOID_SIZE * 0.6 + TEX_PAD) / TEX_W;
export const BOID_ANCHOR_Y = 0.5;
