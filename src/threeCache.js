import * as THREE from 'three';

const textureCache = {};
const geoCache = {};
const matCache = {};
const cachedResources = new WeakSet();

export const retainGeometry = (geometry) => cachedResources.add(geometry);

export const getCachedTexture = (type) => {
  if (textureCache[type]) return textureCache[type];

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (type === 'landscape') {
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(380, 180, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(150, 180, 40, 0, Math.PI * 2);
    ctx.arc(200, 160, 50, 0, Math.PI * 2);
    ctx.arc(250, 180, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#86efac';
    ctx.beginPath();
    ctx.moveTo(-50, 512);
    ctx.lineTo(150, 250);
    ctx.lineTo(350, 512);
    ctx.fill();
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.moveTo(150, 512);
    ctx.lineTo(350, 200);
    ctx.lineTo(600, 512);
    ctx.fill();
  } else if (type === 'abstract') {
    ctx.fillStyle = '#fdf2f8';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#fbcfe8';
    ctx.beginPath();
    ctx.arc(150, 150, 120, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c7d2fe';
    ctx.fillRect(250, 200, 200, 200);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(100, 400);
    ctx.lineTo(250, 250);
    ctx.lineTo(400, 400);
    ctx.fill();
    ctx.fillStyle = '#99f6e4';
    ctx.beginPath();
    ctx.arc(400, 150, 60, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'poster') {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 80px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MURIN', 256, 200);
    ctx.font = 'bold 50px Arial';
    ctx.fillStyle = '#818cf8';
    ctx.fillText('HOUSE', 256, 280);
    ctx.fillStyle = '#fde047';
    ctx.font = '40px Arial';
    ctx.fillText('✨', 256, 380);
  } else if (type === 'glow') {
    ctx.clearRect(0, 0, 512, 512);
    const grad = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.3, 'rgba(255, 255, 255, 0.6)');
    grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.1)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  } else {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 512, 512);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textureCache[type] = texture;
  return texture;
};

export const getCachedGeometry = (w, h, d) => {
  const key = [w, h, d].join('_');
  if (!geoCache[key]) {
    geoCache[key] = new THREE.BoxGeometry(w, h, d);
    cachedResources.add(geoCache[key]);
  }

  return geoCache[key];
};

export const getCachedMaterial = (color, opacity) => {
  const key = [color, opacity].join('_');
  if (!matCache[key]) {
    matCache[key] = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.7,
      metalness: 0.1,
      transparent: opacity < 1,
      opacity,
    });
    cachedResources.add(matCache[key]);
  }

  return matCache[key];
};

export const disposeThreeObject = (obj) => {
  if (!obj) return;

  try {
    obj.traverse((child) => {
      delete child.userData.glbModelUrl;
      if (!child.isMesh && !child.isSprite) return;

      if (
        child.geometry
        && !cachedResources.has(child.geometry)
        && typeof child.geometry.dispose === 'function'
      ) {
        child.geometry.dispose();
      }

      if (!child.material) return;

      if (Array.isArray(child.material)) {
        child.material.forEach((mat) => {
          if (mat && !cachedResources.has(mat) && typeof mat.dispose === 'function') {
            mat.dispose();
          }
        });
        return;
      }

      if (!cachedResources.has(child.material) && typeof child.material.dispose === 'function') {
        child.material.dispose();
      }
    });
  } catch {
    // Best effort cleanup only. Three.js objects may already be detached during unmount.
  }
};

export const createBox = (w, h, d, x, y, z, color, opacity = 1) => {
  const mesh = new THREE.Mesh(getCachedGeometry(w, h, d), getCachedMaterial(color, opacity));
  mesh.position.set(x, y + h / 2, z);
  return mesh;
};
