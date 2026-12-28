import { useState, useEffect, useRef, useCallback } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  UserRound,   Sun, Moon, RotateCcw, Check, X, RotateCw,
  ChevronUp, ArrowUp, ArrowDown, ArrowLeft, ArrowRight,
  Gamepad2, Armchair, Bed, Sofa, Monitor, Leaf, Lamp as LampIcon,
  Hammer, Eye, Coins, Tv, Image as ImageIcon, AppWindow, Trash2, Palette,
  Info, Briefcase, Cloud, CloudUpload, CheckCircle2, LogIn, DoorClosed,
} from 'lucide-react';

// --- [External App Modules] ---
import { onAuthStateChanged, signInWithCustomToken, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { doc, setDoc, getDoc, getDocFromServer, runTransaction } from 'firebase/firestore';
import { auth, db, GAME_APP_ID } from './firebase';
import {
  CELL_SIZE,
  COST_FURNITURE,
  GRID_COUNT,
  H_OFFSET,
  INVALID_COLOR,
  ISO_ANGLE,
  MOVEMENT_LERP,
  MOVEMENT_SPEED,
  MURIN_QUOTES,
  MURIN_SIZE,
  ROOM_COLORS,
  ROOM_SIZE,
  VALID_COLOR,
  VIVID_PASTELS,
  V_OFFSET,
  WALL_THICKNESS,
} from './gameConfig';
import {
  BASE_BEDS,
  BASE_CHAIRS,
  BASE_DESKS,
  BASE_DOORS,
  BASE_ELECTRONICS,
  BASE_FRAMES,
  BASE_LAMPS,
  BASE_PLANTS,
  BASE_SOFAS,
  BASE_STAIRS,
  BASE_WINDOWS,
} from './furnitureData';
import { createBox, disposeThreeObject, getCachedGeometry, getCachedMaterial, getCachedTexture, retainGeometry } from './threeCache';
import { useHorizontalMouseScroll } from './useHorizontalMouseScroll';
import { GameSelection, GravityTetrisGame, Match3Game, PixelPuzzleGame } from './minigames';
import MusicPlayer from './MusicPlayer';
import AccountPerformanceMonitor from './PerformanceMonitor';
import murinBodySvg from './assets/murin-parts/body.svg?raw';
import murinBodyHappySvg from './assets/murin-parts/body_happy.svg?raw';
import murinEarLeftSvg from './assets/murin-parts/ear-left.svg?raw';
import murinEarRightSvg from './assets/murin-parts/ear-right.svg?raw';
import murinTailSvg from './assets/murin-parts/tail.svg?raw';

// --- [브라우저 세션 저장 키] ---
const AUTH_MODE_STORAGE_KEY = 'moorinCubehouse.authMode';
const GUEST_SAVE_STORAGE_KEY = 'moorinCubehouse.guestSave';
const TUTORIAL_HIDE_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_CREDITS = 50;
const ROOM_EXPANSION_COST = 100;
const createDefaultRooms = () => [{ id: 0, pos: [0, 0, 0], color: '#ffffff', furniture: [] }];

// --- [가구 카테고리] ---
const FURNITURE_CATEGORIES = [
  { id: 'bed', label: '침대', icon: Bed, items: BASE_BEDS.map(i => ({...i, typeId: i.id})) }, { id: 'sofa', label: '소파', icon: Sofa, items: BASE_SOFAS.map(i => ({...i, typeId: i.id})) },
  { id: 'chair', label: '의자', icon: Armchair, items: BASE_CHAIRS.map(i => ({...i, typeId: i.id})) },
  { id: 'desk', label: '책상', icon: Monitor, items: BASE_DESKS.map(i => ({...i, typeId: i.id})) }, { id: 'window', label: '창문', icon: AppWindow, items: BASE_WINDOWS.map(i => ({...i, typeId: i.id})) },
  { id: 'door', label: '문', icon: DoorClosed, items: BASE_DOORS.map(i => ({...i, typeId: i.id})) },
  { id: 'elec', label: '전자', icon: Tv, items: BASE_ELECTRONICS.map(i => ({...i, typeId: i.id})) }, { id: 'frame', label: '액자', icon: ImageIcon, items: BASE_FRAMES.map(i => ({...i, typeId: i.id})) },
  { id: 'plant', label: '식물', icon: Leaf, items: BASE_PLANTS.map(i => ({...i, typeId: i.id})) }, { id: 'lamp', label: '조명', icon: LampIcon, items: BASE_LAMPS.map(i => ({...i, typeId: i.id})) },
  { id: 'stair', label: '계단', icon: ArrowUp, items: BASE_STAIRS.map(i => ({...i, typeId: i.id})) },
];

const STAIR_WALL_SIDE_HALF = {
  stair_2: 1.25,
  stair_3: 2.5,
};

const LADDER_CENTER_Y = (ROOM_SIZE + WALL_THICKNESS) / 2;
const MURIN_FOOTPRINT = [[0, 0], [-0.33, 0], [0.33, 0], [0, -0.33], [0, 0.33]];
const FLOOR_SURFACE_Y = WALL_THICKNESS / 2;
const MURIN_JUMP_MS = 620;
const MURIN_JUMP_HEIGHT = 1.65;
const MURIN_UNDER_DESK_CLEARANCE = 1.85;
const WALK_LIMIT = ROOM_SIZE / 2 - 0.5;
const STAIR_CROSSING = H_OFFSET / 2;
const [DOOR_WIDTH, DOOR_HEIGHT] = BASE_DOORS[0].gridSize.map(size => size * CELL_SIZE);
const DOOR_CENTER_Y = FLOOR_SURFACE_Y + DOOR_HEIGHT / 2;
const DOOR_WALL_LIMIT = (ROOM_SIZE - DOOR_WIDTH) / 2;
const DOOR_WALL_DEPTH = -ROOM_SIZE / 2 + 0.125;
const DOOR_THRESHOLD = WALK_LIMIT - 0.22;
const DOOR_OPEN_MS = 220;
const DOOR_HOLD_MS = 120;
const DOOR_CLOSE_MS = 260;
const DOOR_IDS = new Set(BASE_DOORS.map(item => item.id));

const isLeftWall = rotation => Math.abs(Math.sin(rotation || 0)) > 0.5;
const doorAlongWall = door => THREE.MathUtils.clamp(door.pos[isLeftWall(door.rotation) ? 2 : 0], -DOOR_WALL_LIMIT, DOOR_WALL_LIMIT);

const getDoorDestination = (rooms, roomIndex, doorIndex) => {
  const room = rooms[roomIndex];
  const door = room?.furniture[doorIndex];
  if (!door || !DOOR_IDS.has(door.id)) return null;

  const left = isLeftWall(door.rotation);
  const dx = left ? -H_OFFSET : H_OFFSET;
  const destinationIndex = rooms.findIndex(candidate => Math.hypot(
    candidate.pos[0] - room.pos[0] - dx,
    candidate.pos[1] - room.pos[1],
    candidate.pos[2] - room.pos[2] + dx,
  ) < 1);
  if (destinationIndex < 0) return null;

  const wallDoors = (targetRoom, side) => targetRoom.furniture.map((item, index) => ({ item, index }))
    .filter(({ item }) => DOOR_IDS.has(item.id) && isLeftWall(item.rotation) === side)
    .sort((a, b) => doorAlongWall(a.item) - doorAlongWall(b.item));
  const slot = wallDoors(room, left).findIndex(entry => entry.index === doorIndex);
  const destination = wallDoors(rooms[destinationIndex], !left)[slot];
  return destination ? { roomIndex: destinationIndex, doorIndex: destination.index, door: destination.item } : null;
};

const findTouchedDoor = (rooms, roomIndex, offset, motion) => {
  const room = rooms[roomIndex];
  for (const [index, door] of (room?.furniture ?? []).entries()) {
    if (!DOOR_IDS.has(door.id)) continue;
    const left = isLeftWall(door.rotation);
    const towardWall = left ? motion.x : motion.y;
    const depth = left ? offset.x : offset.y;
    const alongWall = left ? offset.y : offset.x;
    if (towardWall >= -0.01 || depth > -DOOR_THRESHOLD || Math.abs(alongWall - doorAlongWall(door)) >= DOOR_WIDTH * 0.35) continue;
    const destination = getDoorDestination(rooms, roomIndex, index);
    if (destination) return { source: { roomIndex, doorIndex: index }, destination };
  }
  return null;
};

const findStairPassage = (rooms, roomIndex, offset, motion) => {
  const room = rooms[roomIndex];
  if (!room) return null;

  for (const [lowerIndex, lower] of rooms.entries()) {
    const ascending = lowerIndex === roomIndex;
    if (!ascending && Math.abs(lower.pos[1] + V_OFFSET - room.pos[1]) >= 1) continue;

    for (const stair of lower.furniture) {
      if (stair.id !== 'stair_2' && stair.id !== 'stair_3') continue;
      const dx = -Math.round(Math.sin(stair.rotation || 0));
      const dz = -Math.round(Math.cos(stair.rotation || 0));
      const direction = new THREE.Vector2(dx, dz);
      const upper = [lower.pos[0] + dx * H_OFFSET, lower.pos[1] + V_OFFSET, lower.pos[2] + dz * H_OFFSET];
      const upperIndex = rooms.findIndex(candidate => Math.hypot(candidate.pos[0] - upper[0], candidate.pos[1] - upper[1], candidate.pos[2] - upper[2]) < 1);
      if (upperIndex < 0 || (!ascending && upperIndex !== roomIndex)) continue;

      const halfWidth = stair.id === 'stair_2' ? 1.16 : 1.55;
      const across = dx ? offset.y - stair.pos[2] : offset.x - stair.pos[0];
      if (Math.abs(across) >= halfWidth) continue;

      if (!ascending) direction.negate();
      if (offset.dot(direction) <= WALK_LIMIT - 0.4 || motion.dot(direction) <= 0) continue;
      return { direction, nextRoomIndex: ascending ? upperIndex : lowerIndex };
    }
  }
  return null;
};

const getWallLadderPose = (side, alongWall = 0) => {
  const wall = -ROOM_SIZE / 2 + 0.22;
  return side === 'left'
    ? { pos: [wall, LADDER_CENTER_Y, alongWall], rotation: Math.PI / 2 }
    : { pos: [alongWall, LADDER_CENTER_Y, wall], rotation: 0 };
};

const getPlacedFurniturePose = (furniture) => {
  if (DOOR_IDS.has(furniture.id)) {
    const along = doorAlongWall(furniture);
    const pos = isLeftWall(furniture.rotation) ? [DOOR_WALL_DEPTH, DOOR_CENTER_Y, along] : [along, DOOR_CENTER_Y, DOOR_WALL_DEPTH];
    return { ...furniture, pos };
  }
  if (furniture.id === 'stair_2') {
    const pos = [...furniture.pos];
    const wallAxis = Math.abs(Math.sin(furniture.rotation || 0)) > 0.5 ? 2 : 0;
    pos[wallAxis] = -ROOM_SIZE / 2 + STAIR_WALL_SIDE_HALF.stair_2;
    return { ...furniture, pos };
  }
  if (furniture.id !== 'stair_1' || furniture.pos[1] >= WALL_THICKNESS) return furniture;
  const side = Math.abs(Math.sin(furniture.rotation || 0)) > 0.5 ? 'back' : 'left';
  return { ...furniture, ...getWallLadderPose(side) };
};

const gltfLoader = new GLTFLoader();
const glbModelCache = new Map();
const glbModelPromises = new Map();
const glbModelFailedUrls = new Set();

const getStairWallSnapPose = (id, wallSide) => {
  const sideHalf = STAIR_WALL_SIDE_HALF[id] ?? 2.25;
  const isBackWall = wallSide === 'back';
  return {
    x: isBackWall ? 0 : -ROOM_SIZE / 2 + sideHalf,
    y: WALL_THICKNESS / 2,
    z: isBackWall ? -ROOM_SIZE / 2 + sideHalf : 0,
    rotation: isBackWall ? Math.PI / 2 : 0,
  };
};

const findFurnitureModelInfo = (typeId) => {
  const item = FURNITURE_CATEGORIES.flatMap(category => category.items).find(entry => entry.typeId === typeId);
  if (!item) return null;
  return item.modelUrl ? item : { ...item, modelUrl: `${import.meta.env.BASE_URL}models/furniture/${typeId}.glb` };
};

const loadGlbModel = (url) => {
  if (glbModelCache.has(url)) return Promise.resolve(glbModelCache.get(url));
  if (glbModelPromises.has(url)) return glbModelPromises.get(url);

  const promise = new Promise((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf) => {
        gltf.scene.traverse(child => { if (child.isMesh && child.geometry) retainGeometry(child.geometry); });
        glbModelCache.set(url, gltf.scene);
        glbModelPromises.delete(url);
        resolve(gltf.scene);
      },
      undefined,
      (error) => {
        glbModelPromises.delete(url);
        if (!glbModelFailedUrls.has(url)) {
          glbModelFailedUrls.add(url);
          console.warn(`GLB model load failed: ${url}`, error);
        }
        reject(error);
      }
    );
  });

  glbModelPromises.set(url, promise);
  return promise;
};

const cloneGlbScene = (scene, opacity = 1) => {
  const clone = scene.clone(true);
  clone.traverse((child) => {
    if (!child.isMesh) return;
    const cloneMaterial = (mat) => {
      const nextMat = mat ? mat.clone() : new THREE.MeshStandardMaterial({ color: '#cbd5e1' });
      if (opacity < 1) {
        nextMat.transparent = true;
        nextMat.opacity = Math.min(nextMat.opacity ?? 1, opacity);
        nextMat.depthWrite = false;
      }
      return nextMat;
    };
    child.material = Array.isArray(child.material)
      ? child.material.map(cloneMaterial)
      : cloneMaterial(child.material);
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return clone;
};

const applyGlbModelToGroup = (group, scene, modelInfo, opacity, color) => {
  const model = cloneGlbScene(scene, opacity);
  const scale = modelInfo.modelScale ?? 1;
  const offset = modelInfo.modelOffset ?? [0, 0, 0];
  const rotation = modelInfo.modelRotation ?? [0, 0, 0];
  model.scale.setScalar(scale);
  model.position.set(offset[0] ?? 0, offset[1] ?? 0, offset[2] ?? 0);
  model.rotation.set(rotation[0] ?? 0, rotation[1] ?? 0, rotation[2] ?? 0);
  model.traverse((child) => {
    if (!child.isMesh && !child.isSprite) return;
    if (group.userData.meshUserData) child.userData = { ...child.userData, ...group.userData.meshUserData };
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of materials) {
      if (mat.userData.furniturePaint !== undefined) mat.color.set(color).multiplyScalar(mat.userData.furniturePaint);
      if (mat.userData.windowGlass) mat.depthWrite = false;
      if (child.name === 'furnitureBulb') {
        mat.emissive.set(color).lerp(new THREE.Color('white'), modelInfo.isFloorLight ? 0.5 : 0.3);
        mat.emissiveIntensity = 0;
      }
    }
  });
  group.add(model);
  if (group.userData.previewTintColor !== undefined) applyPreviewTint(model, group.userData.previewTintColor);
};

const applyPreviewTint = (root, color, cloneMaterials = false) => {
  root.traverse((child) => {
    if ((!child.isMesh && !child.isSprite) || child.name === 'furnitureGlowPart' || !child.material) return;
    if (cloneMaterials) {
      child.material = Array.isArray(child.material)
        ? child.material.map(mat => mat?.clone?.() ?? mat)
        : child.material.clone();
    }
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((mat) => {
      if (!mat) return;
      if (child.name !== 'furnitureBulb') mat.color?.set(color);
      mat.transparent = false;
      mat.opacity = 1;
      mat.depthWrite = true;
    });
  });
};

const MURIN_PART_ANCHOR = {
  center: { x: 0, y: 0 },
  bottomLeft: { x: -0.5, y: -0.5 },
  bottomRight: { x: 0.5, y: -0.5 },
};

const MURIN_PART_LAYOUT = {
  tail: { name: 'murin_tail', x: 0.24, y: -0.16, z: -0.04, width: 0.48, height: 0.48, rotation: 0.08, renderOrder: 1, anchor: MURIN_PART_ANCHOR.bottomLeft },
  leftEar: { name: 'murin_ear_left', x: -0.27, y: 0.17, z: 0.02, width: 0.34, height: 0.34, rotation: -0.12, renderOrder: 1, anchor: MURIN_PART_ANCHOR.bottomRight },
  rightEar: { name: 'murin_ear_right', x: 0.11, y: 0.17, z: 0.02, width: 0.34, height: 0.34, rotation: 0.12, renderOrder: 1, anchor: MURIN_PART_ANCHOR.bottomLeft },
  body: { name: 'murin_body', x: 0, y: -0.08, z: 0, width: 0.88, height: 0.88, renderOrder: 2 },
};

const MURIN_OUTLINE_BOUNDS = {
  minX: -0.7,
  maxX: 0.74,
  minY: -0.62,
  maxY: 0.58,
};

const MURIN_OUTLINE_LAYOUT = {
  name: 'murin_outline',
  x: (MURIN_OUTLINE_BOUNDS.minX + MURIN_OUTLINE_BOUNDS.maxX) / 2,
  y: (MURIN_OUTLINE_BOUNDS.minY + MURIN_OUTLINE_BOUNDS.maxY) / 2,
  z: -0.1,
  width: MURIN_OUTLINE_BOUNDS.maxX - MURIN_OUTLINE_BOUNDS.minX,
  height: MURIN_OUTLINE_BOUNDS.maxY - MURIN_OUTLINE_BOUNDS.minY,
  renderOrder: 0,
};

const stripMurinAppendageStrokes = (svg) =>
  svg.replace(/<svg\b([^>]*)>/, '<svg$1><style><![CDATA[*{stroke:none!important;}]]></style>');

// Reuse the canvases and texture; only the animated union mask changes each frame.
const createMurinUnionOutlineTexture = () => {
  const size = 1024;
  const boundsWidth = MURIN_OUTLINE_LAYOUT.width;
  const boundsHeight = MURIN_OUTLINE_LAYOUT.height;
  const makeCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = Math.round(size * boundsHeight / boundsWidth);
    return canvas;
  };
  const mask = makeCanvas();
  const maskCtx = mask.getContext('2d');
  const dilated = makeCanvas();
  const dilatedCtx = dilated.getContext('2d');
  const outline = makeCanvas();
  const outlineCtx = outline.getContext('2d');
  const pixelsPerUnit = size / boundsWidth;
  const texture = new THREE.CanvasTexture(outline);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;

  const update = (parts) => {
    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.clearRect(0, 0, mask.width, mask.height);
    for (const key of ['tail', 'leftEar', 'rightEar', 'body']) {
      const pivot = parts[key];
      const mesh = pivot.children[0];
      maskCtx.save();
      // Match the actual Three.js pivot, rotation, scale and child offset.
      maskCtx.setTransform(pixelsPerUnit, 0, 0, -pixelsPerUnit,
        -MURIN_OUTLINE_BOUNDS.minX * pixelsPerUnit,
        MURIN_OUTLINE_BOUNDS.maxY * pixelsPerUnit);
      maskCtx.translate(pivot.position.x, pivot.position.y);
      maskCtx.rotate(pivot.rotation.z);
      maskCtx.scale(pivot.scale.x, pivot.scale.y);
      maskCtx.translate(mesh.position.x, mesh.position.y);
      maskCtx.scale(1, -1);
      maskCtx.drawImage(mesh.material.map.image,
        -mesh.scale.x / 2, -mesh.scale.y / 2, mesh.scale.x, mesh.scale.y);
      maskCtx.restore();
    }
    dilatedCtx.clearRect(0, 0, dilated.width, dilated.height);
    // Keep the same world-space thickness at twice the resolution. Fractional
    // circular samples avoid the stair steps from integer-grid dilation.
    const radius = 12;
    dilatedCtx.drawImage(mask, 0, 0);
    for (let i = 0; i < 32; i++) {
      const angle = i * Math.PI * 2 / 32;
      dilatedCtx.drawImage(mask, Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    outlineCtx.globalCompositeOperation = 'source-over';
    outlineCtx.clearRect(0, 0, outline.width, outline.height);
    outlineCtx.filter = 'blur(1.2px)';
    outlineCtx.drawImage(dilated, 0, 0);
    outlineCtx.filter = 'none';
    outlineCtx.globalCompositeOperation = 'source-in';
    outlineCtx.fillStyle = '#96928e';
    outlineCtx.fillRect(0, 0, outline.width, outline.height);
    outlineCtx.globalCompositeOperation = 'destination-out';
    outlineCtx.drawImage(mask, 0, 0);
    texture.needsUpdate = true;
  };
  return { texture, update };
};
const createMurinPartSprite = (texture, { name, x, y, z = 0, width, height, rotation = 0, renderOrder = 0, anchor = MURIN_PART_ANCHOR.center }) => {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const pivot = new THREE.Group();
  const anchorOffsetX = anchor.x * width;
  const anchorOffsetY = anchor.y * height;
  const pivotX = x + anchorOffsetX;
  const pivotY = y + anchorOffsetY;

  pivot.name = name + '_pivot';
  pivot.position.set(pivotX, pivotY, z);
  pivot.rotation.z = rotation;
  pivot.userData = {
    type: 'murin',
    baseX: pivotX,
    baseY: pivotY,
    baseZ: z,
    baseWidth: width,
    baseHeight: height,
    baseRotation: rotation,
    anchor,
  };

  const sprite = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  sprite.name = name;
  sprite.position.set(-anchorOffsetX, -anchorOffsetY, 0);
  sprite.scale.set(width, height, 1);
  sprite.renderOrder = renderOrder;
  sprite.userData = { type: 'murin' };
  pivot.add(sprite);
  return pivot;
};

const createMurinPartGroup = ({ outline, body, leftEar, rightEar, tail }) => {
  const group = new THREE.Group();
  group.name = 'murin_parts';
  group.userData = { type: 'murin' };

  const parts = {
    outline: createMurinPartSprite(outline, MURIN_OUTLINE_LAYOUT),
    tail: createMurinPartSprite(tail, MURIN_PART_LAYOUT.tail),
    leftEar: createMurinPartSprite(leftEar, MURIN_PART_LAYOUT.leftEar),
    rightEar: createMurinPartSprite(rightEar, MURIN_PART_LAYOUT.rightEar),
    body: createMurinPartSprite(body, MURIN_PART_LAYOUT.body),
  };

  group.add(parts.outline, parts.tail, parts.leftEar, parts.rightEar, parts.body);
  return { group, parts };
};

const setMurinPartPose = (part, { x = 0, y = 0, rotation = 0, scaleX = 1, scaleY = 1 }) => {
  if (!part) return;
  part.position.set(
    part.userData.baseX + x,
    part.userData.baseY + y,
    part.userData.baseZ
  );
  part.scale.set(scaleX, scaleY, 1);
  part.rotation.z = part.userData.baseRotation + rotation;
};

const animateMurinParts = (parts, { time, isMoving, status, spinProgress, bodyTilt }) => {
  if (!parts) return;

  const bodyMaterial = parts.body.children[0].material;
  bodyMaterial.map = status === 'spin' ? parts.bodyTextures.happy : parts.bodyTextures.normal;
  // Preserve phase when entering/leaving a jump while halving its sway speed.
  const elapsed = parts.lastAnimationTime === undefined ? 0 : Math.max(0, Math.min(time - parts.lastAnimationTime, 100));
  parts.lastAnimationTime = time;
  parts.appendageTime = (parts.appendageTime ?? 0) + elapsed * (status === 'spin' ? 0.25 : 0.5);
  const appendageTime = parts.appendageTime;
  const walk = Math.sin(time * 0.018);
  const idle = Math.sin(time * 0.004);
  const click = status === 'spin' ? Math.sin(spinProgress) : 0;
  const clickFast = status === 'spin' ? Math.sin(appendageTime * 0.075) : 0;
  const wag = isMoving ? Math.sin(appendageTime * 0.04) : Math.sin(appendageTime * 0.008) * 0.35;
  const earTwitch = isMoving ? Math.sin(appendageTime * 0.026) * 0.075 : 0;
  const perk = click * 0.28 + clickFast * 0.16;

  setMurinPartPose(parts.body, {
    y: isMoving ? Math.abs(walk) * 0.025 : idle * 0.01,
    rotation: bodyTilt * 0.55,
    scaleX: 1 + click * 0.04,
    scaleY: 1 + click * 0.07,
  });
  setMurinPartPose(parts.tail, {
    x: wag * 0.035,
    y: Math.abs(wag) * 0.025,
    rotation: wag * 0.45 + clickFast * 0.42,
    scaleX: 1 + click * 0.12,
  });
  setMurinPartPose(parts.leftEar, {
    rotation: -earTwitch - perk,
    scaleY: 1 + click * 0.05,
  });
  setMurinPartPose(parts.rightEar, {
    rotation: earTwitch + perk,
    scaleY: 1 + click * 0.05,
  });
  if (parts.outlineStatus !== status || time - (parts.lastOutlineTime ?? 0) >= 33) {
    parts.outlineStatus = status;
    parts.lastOutlineTime = time;
    parts.updateOutline?.(parts);
  }
};

const attachGlbModelWhenReady = (group, modelInfo, opacity, color) => {
  const { modelUrl } = modelInfo;
  group.userData.glbModelUrl = modelUrl;

  const replaceModel = (scene) => {
    for (const child of [...group.children]) {
      if (child.isLight || child.getObjectByName('furnitureGlowPart')) continue;
      const picture = child.getObjectByName('furniturePicture');
      if (picture) {
        picture.position.add(child.position);
        group.add(picture);
      }
      disposeThreeObject(child);
      group.remove(child);
    }
    applyGlbModelToGroup(group, scene, modelInfo, opacity, color);
  };

  const cachedScene = glbModelCache.get(modelUrl);
  if (cachedScene) {
    replaceModel(cachedScene);
    return;
  }

  loadGlbModel(modelUrl)
    .then((scene) => {
      if (group.userData.glbModelUrl !== modelUrl) return;
      replaceModel(scene);
      group.userData.onModelReady?.();
    })
    .catch(() => {});
};

const createPictureFrame = (w, h, d, typeId, frameColor, opacity) => {
    const group = new THREE.Group(); const borderMat = getCachedMaterial(frameColor, opacity); const t = 0.2;
    const bTop = new THREE.Mesh(getCachedGeometry(w, t, d), borderMat); bTop.position.set(0, h/2 - t/2, 0);
    const bBot = new THREE.Mesh(getCachedGeometry(w, t, d), borderMat); bBot.position.set(0, -h/2 + t/2, 0);
    const bLeft = new THREE.Mesh(getCachedGeometry(t, h - t*2, d), borderMat); bLeft.position.set(-w/2 + t/2, 0, 0);
    const bRight = new THREE.Mesh(getCachedGeometry(t, h - t*2, d), borderMat); bRight.position.set(w/2 - t/2, 0, 0);
    const bBack = new THREE.Mesh(getCachedGeometry(w, h, d/2), borderMat); bBack.position.set(0, 0, -d/4);
    let texType = 'landscape'; if (typeId === 'frame_2') texType = 'abstract'; if (typeId === 'frame_3') texType = 'poster';
    const baseTex = getCachedTexture(texType); const tex = baseTex.clone(); tex.needsUpdate = true;
    const picW = w - t*2; const picH = h - t*2; const ratio = picW / picH;
    if (ratio > 1) { tex.repeat.set(1, 1 / ratio); tex.offset.set(0, (1 - (1 / ratio)) / 2); } else { tex.repeat.set(ratio, 1); tex.offset.set((1 - ratio) / 2, 0); }
    const pic = new THREE.Mesh(new THREE.BoxGeometry(picW - 0.004, picH - 0.004, 0.05), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, transparent: opacity < 1, opacity })); pic.name = 'furniturePicture'; pic.position.set(0, 0, d/2 - 0.025); 
    group.add(bTop, bBot, bLeft, bRight, bBack, pic); group.position.set(0, h/2, 0); return group;
};

const createCrossGlow = (sizeX, sizeY, color) => {
    const group = new THREE.Group(); const mat = new THREE.MeshBasicMaterial({ map: getCachedTexture('glow'), color: color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, side: THREE.DoubleSide });
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(sizeX, sizeY), mat); p1.name = 'furnitureGlowPart'; const p2 = new THREE.Mesh(new THREE.PlaneGeometry(sizeX, sizeY), mat); p2.rotation.y = Math.PI / 2; p2.name = 'furnitureGlowPart'; const p3 = new THREE.Mesh(new THREE.PlaneGeometry(sizeX, sizeY), mat); p3.rotation.x = Math.PI / 2; p3.name = 'furnitureGlowPart';
    group.add(p1, p2, p3); return group;
};

const create3DFurniture = (typeId, color, opacity = 1) => {
    const group = new THREE.Group(); const c = color; const darkC = new THREE.Color(c).multiplyScalar(0.85).getStyle(); const white = '#ffffff'; const mattressColor = '#f8fafc'; const pillowColor = '#f1f5f9'; const frameColor = c;
    const glbModelInfo = findFurnitureModelInfo(typeId);
    const hasRuntimeParts = typeId.startsWith('lamp_') || typeId.startsWith('frame_');
    if (glbModelInfo && glbModelCache.has(glbModelInfo.modelUrl) && !hasRuntimeParts) {
        applyGlbModelToGroup(group, glbModelCache.get(glbModelInfo.modelUrl), glbModelInfo, opacity, color);
        return group;
    }
    switch(typeId) {
        case 'bed_1': group.add(createBox(3.5, 0.4, 6.5, 0, 0, 0, darkC, opacity)); group.add(createBox(3.5, 1.8, 0.4, 0, 0, -3.2, darkC, opacity)); group.add(createBox(3.2, 0.8, 6, 0, 0.4, 0, white, opacity)); group.add(createBox(2.5, 0.3, 1.2, 0, 1.2, -2.4, pillowColor, opacity)); break;
        case 'bed_2': [[-2.7, 3.2], [2.7, 3.2], [-2.7, -3.2], [2.7, -3.2]].forEach(p => { group.add(createBox(0.4, 6.5, 0.4, p[0], 0, p[1], frameColor, opacity)); }); group.add(createBox(5.6, 0.6, 6.6, 0, 0.4, 0, frameColor, opacity)); group.add(createBox(5, 0.8, 6, 0, 0.8, 0, mattressColor, opacity)); group.add(createBox(3, 0.4, 1.5, 0, 1.6, -2, pillowColor, opacity)); group.add(createBox(5.6, 0.6, 6.6, 0, 4.2, 0, frameColor, opacity)); group.add(createBox(5, 0.8, 6, 0, 4.6, 0, mattressColor, opacity)); group.add(createBox(3, 0.4, 1.5, 0, 5.4, -2, pillowColor, opacity)); group.add(createBox(0.2, 0.8, 6.6, 2.7, 4.8, 0, frameColor, opacity)); group.add(createBox(4, 0.8, 0.2, 0.8, 4.8, 3.2, frameColor, opacity)); group.add(createBox(5.6, 0.8, 0.2, 0, 4.8, -3.2, frameColor, opacity)); const ladderX = 3; const ladderZ = 2.0; group.add(createBox(0.2, 6.5, 0.2, ladderX, 0, ladderZ + 0.6, '#e2e8f0', opacity)); group.add(createBox(0.2, 6.5, 0.2, ladderX, 0, ladderZ - 0.6, '#e2e8f0', opacity)); for(let i=1; i<=6; i++) group.add(createBox(0.1, 0.2, 1.2, ladderX, i * 0.9, ladderZ, '#cbd5e1', opacity)); break;
        case 'bed_3': group.add(createBox(7.5, 0.5, 7.5, 0, 0, 0, darkC, opacity)); group.add(createBox(0.5, 3, 7.5, -3.5, 0, 0, darkC, opacity)); group.add(createBox(7, 1, 7, 0.25, 0.5, 0, mattressColor, opacity)); group.add(createBox(1.5, 0.4, 3, -2.5, 1.3, 1.5, pillowColor, opacity)); group.add(createBox(1.5, 0.4, 3, -2.5, 1.3, -1.5, pillowColor, opacity)); break;
        case 'sofa_1': group.add(createBox(5.5, 1, 2.8, 0, 0, 0, c, opacity)); group.add(createBox(5.5, 2.5, 0.8, 0, 0.8, -1, darkC, opacity)); group.add(createBox(0.8, 1.5, 2.8, -2.35, 0.3, 0, darkC, opacity)); group.add(createBox(0.8, 1.5, 2.8, 2.35, 0.3, 0, darkC, opacity)); break;
        case 'sofa_2': group.add(createBox(3.5, 1, 3.5, 0, 0, 0, c, opacity)); group.add(createBox(3.5, 2.5, 0.8, 0, 0.8, -1.35, darkC, opacity)); group.add(createBox(0.8, 1.8, 3.5, -1.35, 0.4, 0, darkC, opacity)); group.add(createBox(0.8, 1.8, 3.5, 1.35, 0.4, 0, darkC, opacity)); break;
        case 'sofa_3': group.add(createBox(7, 1, 3, 0, 0, -2, c, opacity)); group.add(createBox(3, 1, 4, 2, 0, 1.5, c, opacity)); group.add(createBox(7, 2, 0.6, 0, 0.5, -3.2, darkC, opacity)); group.add(createBox(0.6, 2, 4, 3.2, 0.5, 1.5, darkC, opacity)); group.add(createBox(0.6, 2, 3, -3.2, 0.5, -2, darkC, opacity)); break;
        case 'desk_1': case 'desk_2': case 'desk_3': break;
        case 'elec_1': group.add(createBox(2.8, 2.5, 2.5, 0, 0, 0, c, opacity)); group.add(createBox(2.4, 2.0, 0.2, 0, 0.25, 1.25, darkC, opacity)); group.add(createBox(2.2, 1.8, 0.1, 0, 0.35, 1.35, '#bae6fd', opacity)); const ant1 = createBox(0.1, 1.5, 0.1, -0.5, 2.2, -0.5, '#94a3b8', opacity); ant1.rotation.z = Math.PI / 8; const ant2 = createBox(0.1, 1.5, 0.1, 0.5, 2.2, -0.5, '#94a3b8', opacity); ant2.rotation.z = -Math.PI / 8; group.add(ant1, ant2); break;
        case 'elec_2': group.add(createBox(5.5, 3.2, 0.2, 0, 0, 0, c, opacity)); group.add(createBox(5.3, 3.0, 0.1, 0, 0.1, 0.1, '#0f172a', opacity)); break;
        case 'elec_3': group.add(createBox(1.0, 0.1, 1.0, 0, 0, -0.2, darkC, opacity)); group.add(createBox(0.2, 0.8, 0.2, 0, 0.1, -0.2, darkC, opacity)); group.add(createBox(2.2, 1.4, 0.15, 0, 0.9, -0.2, c, opacity)); group.add(createBox(2.0, 1.2, 0.05, 0, 1.0, -0.1, '#bae6fd', opacity)); group.add(createBox(1.8, 0.1, 0.8, 0, 0, 0.6, '#cbd5e1', opacity)); group.add(createBox(0.3, 0.1, 0.4, 1.4, 0, 0.6, c, opacity)); group.add(createBox(0.8, 1.8, 1.8, -1.8, 0, 0, darkC, opacity)); group.children.forEach(child => { child.position.multiplyScalar(1.2); child.scale.setScalar(1.2); }); break;
        case 'frame_1': case 'frame_2': case 'frame_3': let fw = 4, fh = 3; if (typeId === 'frame_2') { fw = 3; fh = 4; } if (typeId === 'frame_3') { fw = 3; fh = 3; } group.add(createPictureFrame(fw, fh, 0.3, typeId, c, opacity)); break;
        case 'win_1': case 'win_2': case 'win_3': const wInfo = BASE_WINDOWS.find(w => w.id === typeId); let ww = wInfo.gridSize[0] * CELL_SIZE; let wh = wInfo.gridSize[1] * CELL_SIZE; const wt = 0.25; const wd = WALL_THICKNESS + 0.1; const makeFrame = (w, h, d, x, y, z) => { const m = new THREE.Mesh(getCachedGeometry(w,h,d), getCachedMaterial(c, opacity)); m.position.set(x, y, z); return m; }; group.add(makeFrame(ww, wt, wd, 0, wh/2 - wt/2, 0)); group.add(makeFrame(ww, wt, wd, 0, -wh/2 + wt/2, 0)); group.add(makeFrame(wt, wh - wt*2, wd, -ww/2 + wt/2, 0, 0)); group.add(makeFrame(wt, wh - wt*2, wd, ww/2 - wt/2, 0, 0)); if (typeId === 'win_1') { group.add(makeFrame(wt, wh - wt*2, wd/2, 0, 0, 0)); } else if (typeId === 'win_2') { group.add(makeFrame(wt, wh - wt*2, wd/2, -ww/6, 0, 0)); group.add(makeFrame(wt, wh - wt*2, wd/2, ww/6, 0, 0)); } else if (typeId === 'win_3') { group.add(makeFrame(ww - wt*2, wt, wd/2, 0, 0, 0)); group.add(makeFrame(wt, wh - wt*2, wd/2, 0, 0, 0)); } const glass = new THREE.Mesh(new THREE.BoxGeometry(ww - wt*2, wh - wt*2, 0.05), new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: opacity < 1 ? opacity : 0.15, roughness: 0.05, metalness: 0.3 })); group.add(glass); break;
        case 'chair_1': case 'chair_2': case 'chair_3':
        case 'door_1': case 'door_2': case 'door_3':
        case 'plant_1': case 'plant_2': case 'plant_3': break;
        case 'lamp_1': group.add(createBox(1.2, 0.2, 1.2, 0, 0, 0, '#94a3b8', opacity)); group.add(createBox(0.15, 4.5, 0.15, 0, 0, 0, '#94a3b8', opacity)); const shade1 = createBox(1.8, 1.5, 1.8, 0, 4.5, 0, c, opacity); shade1.name = 'furnitureBulb'; shade1.material = shade1.material.clone(); shade1.material.emissive = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.3); shade1.material.emissiveIntensity = 0; group.add(shade1); const pLight1 = new THREE.PointLight(new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.5), 0, 8); pLight1.position.set(0, 4.5, 0); pLight1.name = 'furnitureLight'; pLight1.userData = { intensity: 0.8 }; group.add(pLight1); const glow1 = createCrossGlow(4, 4, c); glow1.position.set(0, 4.5, 0); group.add(glow1); break;
        case 'lamp_2': group.add(createBox(1.0, 0.2, 1.0, 0, 0, 0, '#94a3b8', opacity)); group.add(createBox(0.15, 1.5, 0.15, 0, 0, 0, '#94a3b8', opacity)); const shade2 = createBox(1.4, 1.0, 1.4, 0, 1.5, 0, c, opacity); shade2.name = 'furnitureBulb'; shade2.material = shade2.material.clone(); shade2.material.emissive = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.3); shade2.material.emissiveIntensity = 0; group.add(shade2); const pLight2 = new THREE.PointLight(new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.5), 0, 6); pLight2.position.set(0, 1.5, 0); pLight2.name = 'furnitureLight'; pLight2.userData = { intensity: 0.6 }; group.add(pLight2); const glow2 = createCrossGlow(2.5, 2.5, c); glow2.position.set(0, 1.5, 0); group.add(glow2); break;
        case 'lamp_3': const boxLight = createBox(0.75, 0.75, 0.75, 0, 0, 0, c, opacity); boxLight.name = 'furnitureBulb'; boxLight.material = boxLight.material.clone(); boxLight.material.emissive = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.3); boxLight.material.emissiveIntensity = 0; group.add(boxLight); const pLight3 = new THREE.PointLight(new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.5), 0, 5); pLight3.position.set(0, 0.375, 0); pLight3.name = 'furnitureLight'; pLight3.userData = { intensity: 0.5 }; group.add(pLight3); const glow3 = createCrossGlow(2, 2, c); glow3.position.set(0, 0.375, 0); group.add(glow3); break;
        case 'lamp_4': group.add(createBox(1.0, 1.5, 0.2, 0, 0, 0, darkC, opacity)); group.add(createBox(0.2, 0.2, 0.8, 0, 0.3, 0.5, '#94a3b8', opacity)); const shade4 = createBox(0.8, 0.8, 0.8, 0, 0.3, 0.9, c, opacity); shade4.name = 'furnitureBulb'; shade4.material = shade4.material.clone(); shade4.material.emissive = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.3); shade4.material.emissiveIntensity = 0; group.add(shade4); const pLight4 = new THREE.PointLight(new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.5), 0, 7); pLight4.position.set(0, 0.3, 0.9); pLight4.name = 'furnitureLight'; pLight4.userData = { intensity: 0.7 }; group.add(pLight4); const glow4 = createCrossGlow(3.5, 3.5, c); glow4.position.set(0, 0.3, 0.9); group.add(glow4); break;
        case 'lamp_5': const panelW = 3.8; const panelD = 0.8; const basePanel = createBox(panelW, 0.035, panelD, 0, 0, 0, c, opacity); basePanel.name = 'furnitureBulb'; basePanel.material = basePanel.material.clone(); basePanel.material.emissive = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.5); basePanel.material.emissiveIntensity = 0; group.add(basePanel); [-1.2, 0, 1.2].forEach(px => { const pLight5 = new THREE.PointLight(new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.5), 0, 5); pLight5.position.set(px, 0.1, 0); pLight5.name = 'furnitureLight'; pLight5.userData = { intensity: 0.4 }; group.add(pLight5); }); const glow5 = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 2.0), new THREE.MeshBasicMaterial({ map: getCachedTexture('glow'), color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, side: THREE.DoubleSide })); glow5.name = 'furnitureGlowPart'; glow5.position.set(0, 0.045, 0); glow5.rotation.x = -Math.PI / 2; group.add(glow5); break;
        case 'stair_1': {
            for (const x of [-0.9, 0.9]) {
                group.add(createBox(0.22, ROOM_SIZE, 0.24, x, -ROOM_SIZE / 2, 0.32, c, opacity));
                for (const y of [-4.8, 0, 4.8]) group.add(createBox(0.22, 0.22, 0.44, x, y - 0.11, 0, darkC, opacity));
            }
            for (let rung = 0; rung < 11; rung++) {
                group.add(createBox(1.8, 0.15, 0.26, 0, -5.425 + rung * 1.05, 0.42, c, opacity));
            }
            break;
        }
        case 'stair_2': {
            const slabColor = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.22).getStyle();
            const landingDepth = 2.25;
            const front = ROOM_SIZE / 2;
            const depth = (ROOM_SIZE - landingDepth + WALL_THICKNESS) / 11;
            group.add(createBox(2.42, 0.2, landingDepth, 0, -0.02, front - landingDepth / 2, slabColor, opacity));
            for (let i = 0; i < 11; i++) {
                const top = ((i + 1) * ROOM_SIZE) / 11;
                const z = front - landingDepth - (i + 0.5) * depth;
                group.add(createBox(2.3, 0.2, depth, 0, top - 0.2, z, slabColor, opacity));
                // Recess the brackets below the tread tops and inside the wall plane.
                for (const x of [-1.13, 1.13]) group.add(createBox(0.16, 0.3, depth * 0.91, x, top - 0.4, z, '#94a3b8', opacity));
            }
            break;
        }
        case 'stair_3': {
            const shelfColor = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.34).getStyle();
            const trimColor = new THREE.Color(c).multiplyScalar(0.65).getStyle();
            group.add(createBox(4.6, 0.18, 1.25, 0, 0, 4.875, shelfColor, opacity));
            group.add(createBox(4.6, 0.18, 1.25, 0, ROOM_SIZE - 0.18, -5.875, shelfColor, opacity));
            let front = 4.25;
            for (let i = 0; i < 10; i++) {
                const depth = i < 5 ? 1.12 : 0.78;
                const top = i < 5 ? (i + 1) * 0.88 : 4.4 + (i - 4) * 1.52;
                group.add(createBox(i % 2 === 0 ? 4.2 : 3.25, 0.22, depth, 0, top - 0.22, front - depth / 2, shelfColor, opacity));
                if (i < 8) {
                    for (const x of [-1.35, 1.35]) group.add(createBox(0.9, 0.56, 0.1, x, top - 0.76, front - 0.12, trimColor, opacity));
                }
                front -= depth;
            }
            break;
        }
        default: group.add(createBox(1, 1, 1, 0, 0, 0, c, opacity)); break;
    }
    if (glbModelInfo) attachGlbModelWhenReady(group, glbModelInfo, opacity, color);
    return group;
};

// --- 전역 Scissor WebGL 렌더러 (하단 가구 미리보기) ---
const globalPreviewManager = {
  renderer: null, camera: null, scene: null, items: new Map(), scrollContainer: null, animationId: null, isDebugMode: false,
  activeFurnitureId: null, 
  init: (canvas) => {
    if (globalPreviewManager.renderer) return; const dpr = window.devicePixelRatio || 1;
    globalPreviewManager.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); globalPreviewManager.renderer.setPixelRatio(dpr); globalPreviewManager.renderer.setScissorTest(true);
    globalPreviewManager.camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100); globalPreviewManager.camera.position.set(10, 8, 10); globalPreviewManager.camera.lookAt(0, 0, 0); 
    globalPreviewManager.scene = new THREE.Scene(); globalPreviewManager.scene.add(new THREE.AmbientLight(0xffffff, 1.8)); const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(10, 20, 10); globalPreviewManager.scene.add(sun);
    const animate = () => {
      globalPreviewManager.animationId = requestAnimationFrame(animate); if (!globalPreviewManager.renderer) return;
      const canvasRect = canvas.getBoundingClientRect(); const width = canvasRect.width; const height = canvasRect.height;
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) globalPreviewManager.renderer.setSize(width, height, false);
      globalPreviewManager.renderer.setScissor(0, 0, width, height); globalPreviewManager.renderer.setClearColor(0x000000, 0); globalPreviewManager.renderer.clear();
      if (!globalPreviewManager.scrollContainer) return; const containerRect = globalPreviewManager.scrollContainer.getBoundingClientRect();
      globalPreviewManager.items.forEach((data, element) => {
        const rect = element.getBoundingClientRect();
        const clipLeft = Math.max(rect.left, containerRect.left); const clipRight = Math.min(rect.right, containerRect.right); const clipTop = Math.max(rect.top, containerRect.top); const clipBottom = Math.min(rect.bottom, containerRect.bottom);
        const clipWidth = clipRight - clipLeft; const clipHeight = clipBottom - clipTop; if (clipWidth <= 0 || clipHeight <= 0) return;
        const relLeft = clipLeft - canvasRect.left; const relBottom = canvasRect.bottom - clipBottom; const vRelLeft = rect.left - canvasRect.left; const vRelBottom = canvasRect.bottom - rect.bottom;
        globalPreviewManager.renderer.setScissor(relLeft, relBottom, clipWidth, clipHeight); globalPreviewManager.renderer.setViewport(vRelLeft, vRelBottom, rect.width, rect.height);
        
        if (data.id === globalPreviewManager.activeFurnitureId) {
            data.model.rotation.y += 0.03;
        } else {
            data.model.rotation.y = 0; 
        }
        
        globalPreviewManager.scene.add(data.model); globalPreviewManager.renderer.render(globalPreviewManager.scene, globalPreviewManager.camera); globalPreviewManager.scene.remove(data.model);
      });
    }; animate();
  },
  cleanup: () => { if (globalPreviewManager.animationId) cancelAnimationFrame(globalPreviewManager.animationId); globalPreviewManager.renderer?.dispose(); globalPreviewManager.renderer = null; }
};

const furniturePreviewImageCache = new Map();
const furnitureThumbnailManager = {
  renderer: null, camera: null, scene: null, canvas: null,
  init: () => {
    if (furnitureThumbnailManager.renderer) return;

    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(96, 96, false);
    renderer.setClearColor(0x000000, 0);

    const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 100);
    camera.position.set(10, 8, 10);
    camera.lookAt(0, 0, 0);

    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 1.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(10, 20, 10);
    scene.add(sun);

    furnitureThumbnailManager.canvas = canvas;
    furnitureThumbnailManager.renderer = renderer;
    furnitureThumbnailManager.camera = camera;
    furnitureThumbnailManager.scene = scene;
  },
  render: (item) => {
    const cacheKey = item.typeId;
    if (furniturePreviewImageCache.has(cacheKey)) return furniturePreviewImageCache.get(cacheKey);

    furnitureThumbnailManager.init();
    const { renderer, camera, scene, canvas } = furnitureThumbnailManager;
    const model = create3DFurniture(item.typeId, '#cbd5e1');
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxSize = Math.max(size.x, size.y, size.z, 1);

    model.position.sub(center);
    model.scale.setScalar(Math.min(1.15, 7 / maxSize));
    scene.add(model);
    renderer.clear();
    renderer.render(scene, camera);
    scene.remove(model);
    disposeThreeObject(model);

    const imageUrl = canvas.toDataURL('image/png');
    furniturePreviewImageCache.set(cacheKey, imageUrl);
    return imageUrl;
  },
};

const FurniturePreviewItem = ({ item, isActive }) => {
  const canvasRef = useRef(null);
  const [previewSrc, setPreviewSrc] = useState(() => furniturePreviewImageCache.get(item.typeId) || '');

  useEffect(() => {
    if (isActive) return undefined;

    let isMounted = true;
    const frameId = requestAnimationFrame(async () => {
      try {
        const modelInfo = findFurnitureModelInfo(item.typeId);
        if (modelInfo && !furniturePreviewImageCache.has(item.typeId)) {
          await loadGlbModel(modelInfo.modelUrl).catch(() => {});
        }
        if (!isMounted) return;
        setPreviewSrc(furnitureThumbnailManager.render(item));
      } catch (error) {
        console.warn('Furniture preview render failed', error);
      }
    });

    return () => {
      isMounted = false;
      cancelAnimationFrame(frameId);
    };
  }, [item, isActive]);

  useEffect(() => {
    if (!isActive || !canvasRef.current) return undefined;

    const canvas = canvasRef.current;
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setClearColor(0x000000, 0);

    const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 100);
    camera.position.set(10, 8, 10);
    camera.lookAt(0, 0, 0);

    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 1.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(10, 20, 10);
    scene.add(sun);

    const model = create3DFurniture(item.typeId, '#cbd5e1');
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxSize = Math.max(size.x, size.y, size.z, 1);

    model.position.sub(center);
    model.scale.setScalar(Math.min(1.15, 7 / maxSize));
    scene.add(model);

    let animationId;
    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== Math.floor(width * pixelRatio) || canvas.height !== Math.floor(height * pixelRatio)) renderer.setSize(width, height, false);
      renderer.clear();
      renderer.render(scene, camera);
    };

    const animate = () => {
      model.rotation.y += 0.035;
      render();
      animationId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      if (animationId) cancelAnimationFrame(animationId);
      scene.remove(model);
      disposeThreeObject(model);
      renderer.dispose();
    };
  }, [item, isActive]);

  if (isActive) return <canvas ref={canvasRef} className="h-12 w-12 flex-shrink-0 pointer-events-none" />;
  if (!previewSrc) return <div className="h-12 w-12 flex-shrink-0 pointer-events-none" />;

  return <img src={previewSrc} alt="" className="h-12 w-12 flex-shrink-0 object-contain pointer-events-none select-none" draggable={false} />;
};

// --- 메인 App 컴포넌트 ---
const App = () => {
  const mountRef = useRef(null); const audioRef = useRef(null);
  
  // 'title', 'login', 'transition', 'playing', 'game_selection', 'minigame_match3', 'minigame_pixel_puzzle', 'minigame_gravity_tetris'
  const [gameState, setGameState] = useState('title'); 
  const [isNight, setIsNight] = useState(() => Math.random() > 0.5); 
  const [rooms, setRooms] = useState(createDefaultRooms);
  const [selectedRoomIndex, setSelectedRoomIndex] = useState(0);
  const [activeFurniture, setActiveFurniture] = useState(null); 
  const [activeColor, setActiveColor] = useState(VIVID_PASTELS[0]);
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [relocatingData, setRelocatingData] = useState(null); 
  const [previewPos, setPreviewPos] = useState(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isFurnitureMenuOpen, setIsFurnitureMenuOpen] = useState(false);
  const [credits, setCredits] = useState(DEFAULT_CREDITS);
  const [isCollision, setIsCollision] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [murinChat, setMurinChat] = useState("");
  const murinBubbleRef = useRef(null);
  const renderSampleRef = useRef(null);
  const murinChatTimeout = useRef(null);
  const showMurinChat = useCallback((message, duration) => {
    clearTimeout(murinChatTimeout.current);
    const characters = Array.from(new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(message));
    let visibleCount = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? characters.length : 1;

    const typeNext = () => {
      const nextCharacter = characters[visibleCount];
      setMurinChat(nextCharacter ? message.slice(0, nextCharacter.index) : message);
      if (nextCharacter) {
        visibleCount += 1;
        murinChatTimeout.current = setTimeout(typeNext, 40);
      } else {
        murinChatTimeout.current = setTimeout(() => setMurinChat(""), duration);
      }
    };
    typeNext();
  }, []);
  useEffect(() => () => clearTimeout(murinChatTimeout.current), []);
  const [particles, setParticles] = useState([]);
  const [stars, setStars] = useState([]); 
  const [isJoystickVisible, setIsJoystickVisible] = useState(false);
  const [rotationTrigger, setRotationTrigger] = useState(0);
  const [errorMessage, setErrorMessage] = useState(null);
  const [tutorialState, setTutorialState] = useState('visible');
  const [dontShowTutorialForWeek, setDontShowTutorialForWeek] = useState(false);
  const [joystickOffset, setJoystickOffset] = useState({ x: 0, y: 0 });
  const dragStartPos = useRef({ x: 0, y: 0 });
  const isDraggingJoystick = useRef(false);
  const isDraggingFurnitureRef = useRef(false);


  const [loginStep, setLoginStep] = useState('method');
  const [nicknameInput, setNicknameInput] = useState('');

  const [user, setUser] = useState(null);
  const [userName, setUserName] = useState('');
  const [authMode, setAuthMode] = useState(null); 
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState('saved'); 
  const [accountPrompt, setAccountPrompt] = useState(null); 
  const [saveConflict, setSaveConflict] = useState(null);
  const [isGuestLinkBusy, setIsGuestLinkBusy] = useState(false);
  const guestLinkBusy = useRef(false);
  const loadedGoogleSave = useRef(null);

  const categoryScroll = useHorizontalMouseScroll(); const colorScroll = useHorizontalMouseScroll(); const furnitureHorizontalScroll = useHorizontalMouseScroll();

  const stateRef = useRef({
    gameState: 'title', rooms: [], selectedRoomIndex: 0, activeFurniture: null, activeRotation: 0, activeColor: VIVID_PASTELS[0], isCollision: false, targetZoom: 1.2, targetRotation: 0, isEditMode: false, currentRotation: 0, cameraFocusPoint: new THREE.Vector3(0, 0, 0), murinOffset: new THREE.Vector2(0, 0), targetMurinOffset: new THREE.Vector2(0, 0), murinJumpStartedAt: null, murinJumpCelebration: false, isDraggingView: false, lastInputX: 0, keysPressed: {}, relocatingData: null, confirmPlacement: null, cancelPlacement: null, deleteFurniture: null, showNotification: null, isNight: false, transitionInit: false, spawnStartTime: null, triggerSpawn: null, isMurinSpawned: false 
  });

  useEffect(() => { globalPreviewManager.activeFurnitureId = activeFurniture; }, [activeFurniture]);

  const playMenuMusic = useCallback(() => audioRef.current?.play(), []);

  const getTutorialHiddenUntil = useCallback((data) => {
    if (!data?.tutorialHiddenUntil) return 0;
    if (typeof data.tutorialHiddenUntil === 'number') return data.tutorialHiddenUntil;
    const parsedDate = Date.parse(data.tutorialHiddenUntil);
    return Number.isNaN(parsedDate) ? 0 : parsedDate;
  }, []);

  const applyTutorialVisibility = useCallback((hiddenUntil) => {
    setDontShowTutorialForWeek(false);
    setTutorialState(hiddenUntil > Date.now() ? 'closed' : 'visible');
  }, []);

  const loadGuestSave = useCallback(() => {
    if (typeof window === 'undefined') return null;

    try {
      const rawSave = window.localStorage.getItem(GUEST_SAVE_STORAGE_KEY);
      if (!rawSave) return null;

      const data = JSON.parse(rawSave);
      if (Array.isArray(data.rooms) && data.rooms.length > 0) setRooms(data.rooms);
      if (typeof data.credits === 'number') setCredits(data.credits);
      setUserName(data.userName || '게스트');
      return data;
    } catch (error) {
      console.warn('Guest save restore failed', error);
      return null;
    }
  }, []);

  const rememberAuthMode = useCallback((mode) => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(AUTH_MODE_STORAGE_KEY, mode);
  }, []);

  const syncGoogleSave = useCallback(async (currentUser) => {
    const docRef = doc(db, 'artifacts', GAME_APP_ID, 'users', currentUser.uid, 'gamedata', 'save');
    const docSnap = await getDoc(docRef);
    let restoredName = currentUser.displayName || '플레이어';
    let hasExistingProfile = false;
    let tutorialHiddenUntil = 0;

    if (docSnap.exists()) {
      const data = docSnap.data();
      if (Array.isArray(data.rooms) && data.rooms.length > 0) setRooms(data.rooms);
      if (data.credits !== undefined) setCredits(data.credits);
      if (data.userName) {
        restoredName = data.userName;
        hasExistingProfile = true;
      }
      tutorialHiddenUntil = getTutorialHiddenUntil(data);
    }

    setUserName(restoredName);
    setNicknameInput(restoredName);

    return { hasExistingProfile, restoredName, tutorialHiddenUntil };
  }, [getTutorialHiddenUntil]);

  const enterRememberedSession = useCallback(async () => {
    if (authMode === 'google' && user && !user.isAnonymous) {
      try {
        setIsDataLoaded(false);
        const { tutorialHiddenUntil } = await syncGoogleSave(user);
        applyTutorialVisibility(tutorialHiddenUntil);
        rememberAuthMode('google');
        setIsDataLoaded(true);
        setGameState('transition');
        playMenuMusic();
      } catch (e) {
        console.error('Saved Google session sync failed', e);
        setIsDataLoaded(true);
        setErrorMessage('저장 정보를 불러오지 못했어요. 잠시 후 다시 시도해주세요.');
      }
      return true;
    }

    if (authMode === 'guest') {
      const data = loadGuestSave();
      applyTutorialVisibility(getTutorialHiddenUntil(data));
      rememberAuthMode('guest');
      setIsDataLoaded(true);
      setGameState('transition');
      playMenuMusic();
      return true;
    }

    return false;
  }, [applyTutorialVisibility, authMode, getTutorialHiddenUntil, loadGuestSave, playMenuMusic, rememberAuthMode, syncGoogleSave, user]);

  useEffect(() => {
    let isMounted = true;

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (!isMounted) return;

      const lastAuthMode = typeof window !== 'undefined'
        ? window.localStorage.getItem(AUTH_MODE_STORAGE_KEY)
        : null;

      setUser(currentUser || null);

      if (lastAuthMode === 'guest') {
        setAuthMode('guest');
        setUserName(prev => prev || '게스트');
        if (stateRef.current.gameState !== 'playing') setIsDataLoaded(false);
        setIsAuthReady(true);
        return;
      }

      if (currentUser && !currentUser.isAnonymous) {
        setAuthMode('google');
        setUserName(prev => prev || currentUser.displayName || '플레이어');
        setNicknameInput(prev => prev || currentUser.displayName || '플레이어');
        setIsDataLoaded(false);
        setIsAuthReady(true);
        return;
      }

      setAuthMode(null);
      setIsDataLoaded(true);
      setIsAuthReady(true);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (authMode !== 'google' || !user || !isDataLoaded) return;
    const loaded = loadedGoogleSave.current;
    if (loaded?.uid === user.uid && loaded.rooms === rooms && loaded.credits === credits && loaded.userName === userName) return;
    loadedGoogleSave.current = null;
    setSaveStatus('saving');
    const timer = setTimeout(async () => {
      try {
        const docRef = doc(db, 'artifacts', GAME_APP_ID, 'users', user.uid, 'gamedata', 'save');
        await setDoc(docRef, { rooms, credits, userName: userName || '플레이어', lastSaved: new Date().toISOString() }, { merge: true });
        setSaveStatus('saved');
      } catch (e) { 
        setSaveStatus('error');
        if (e.code === 'permission-denied') setErrorMessage("저장 권한이 없습니다. Firebase Firestore 보안 규칙을 확인해주세요!");
      }
    }, 1500); 
    return () => clearTimeout(timer);
  }, [rooms, credits, userName, user, authMode, isDataLoaded]);

  useEffect(() => {
    if (authMode !== 'guest' || !isDataLoaded || typeof window === 'undefined') return;

    try {
      let previousGuestSave = {};
      try {
        previousGuestSave = JSON.parse(window.localStorage.getItem(GUEST_SAVE_STORAGE_KEY) || '{}') || {};
      } catch (parseError) {}

      window.localStorage.setItem(AUTH_MODE_STORAGE_KEY, 'guest');
      window.localStorage.setItem(GUEST_SAVE_STORAGE_KEY, JSON.stringify({
        ...previousGuestSave,
        rooms,
        credits,
        userName: userName || '게스트',
        lastSaved: new Date().toISOString(),
      }));
    } catch (error) {
      console.warn('Guest save failed', error);
    }
  }, [rooms, credits, userName, authMode, isDataLoaded]);

  const signInGoogleUser = useCallback(async () => {
    let loggedInUser = null;

    if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
      try {
        const result = await signInWithCustomToken(auth, __initial_auth_token);
        loggedInUser = result.user;
      } catch (tokenErr) {
        console.warn('Token auth failed', tokenErr);
      }
    }

    if (!loggedInUser) {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      loggedInUser = result.user;
    }

    if (!loggedInUser) throw new Error('로그인 실패');
    return loggedInUser;
  }, []);

  const handleGoogleLogin = async () => {
    try {
      setIsDataLoaded(false);
      const loggedInUser = await signInGoogleUser();

      setUser(loggedInUser);
      setAuthMode('google');
      rememberAuthMode('google');

      const { hasExistingProfile, restoredName, tutorialHiddenUntil } = await syncGoogleSave(loggedInUser);
      const saveRef = doc(db, 'artifacts', GAME_APP_ID, 'users', loggedInUser.uid, 'gamedata', 'save');
      await setDoc(saveRef, {
        uid: loggedInUser.uid,
        email: loggedInUser.email || '',
        displayName: loggedInUser.displayName || restoredName,
        userName: restoredName,
      }, { merge: true });

      setIsDataLoaded(true);
      setIsAuthReady(true);

      if (hasExistingProfile) {
        applyTutorialVisibility(tutorialHiddenUntil);
        setGameState('transition');
        playMenuMusic();
      } else {
        applyTutorialVisibility(0);
        setLoginStep('nickname');
      }
    } catch (error) {
      setIsDataLoaded(true);
      if (error.code === 'auth/unauthorized-domain') showNotification('현재 환경에서는 팝업 로그인이 지원되지 않습니다. 우측 상단에서 로그인 후 다시 시도해주세요.');
      else showNotification('구글 로그인 중 오류가 발생했습니다.');
    }
  };

  const handleNicknameSubmit = async () => {
    if (!nicknameInput.trim()) { showNotification("닉네임을 입력해주세요."); return; }
    const finalName = nicknameInput.trim();
    setUserName(finalName);
    if (user) { const saveRef = doc(db, 'artifacts', GAME_APP_ID, 'users', user.uid, 'gamedata', 'save'); await setDoc(saveRef, { userName: finalName }, { merge: true }); }
    if (authMode === 'google') rememberAuthMode('google');
    applyTutorialVisibility(0);
    setIsDataLoaded(true);
    setIsAuthReady(true);
    setGameState('transition');
    playMenuMusic();
  };

  const handleGuestPlay = async () => {
    rememberAuthMode('guest');
    setAuthMode('guest');
    const data = loadGuestSave();
    if (!data) {
      setRooms(createDefaultRooms());
      setCredits(DEFAULT_CREDITS);
      setUserName('게스트');
    }
    applyTutorialVisibility(getTutorialHiddenUntil(data));
    setIsDataLoaded(true);
    setIsAuthReady(true);
    setGameState('transition');
    playMenuMusic();
  };

  const handleAccountBadgeClick = () => {
    if (authMode === 'google') {
      setAccountPrompt('googleLogout');
      return;
    }

    if (authMode === 'guest') {
      setAccountPrompt('guestGoogle');
    }
  };

  const handleGoogleLogout = async () => {
    try {
      setAccountPrompt(null);
      if (typeof window !== 'undefined') window.localStorage.removeItem(AUTH_MODE_STORAGE_KEY);
      if (auth.currentUser) await signOut(auth);

      setUser(null);
      setAuthMode(null);
      setUserName('');
      setNicknameInput('');
      setLoginStep('method');
      setRooms(createDefaultRooms());
      setCredits(DEFAULT_CREDITS);
      setSaveStatus('saved');
      setIsDataLoaded(true);
      setIsAuthReady(true);
      setTutorialState('visible');
      setDontShowTutorialForWeek(false);
      setMurinChat('');
      stateRef.current.isMurinSpawned = false;
      stateRef.current.spawnStartTime = null;
      stateRef.current.transitionInit = false;
      setGameState('title');
      showNotification('로그아웃됐어요.');
    } catch (error) {
      console.error('Google logout failed', error);
      showNotification('로그아웃 중 오류가 발생했어요.');
    }
  };

  const closeAccountPrompt = async () => {
    if (guestLinkBusy.current) return;
    if (!saveConflict && !(accountPrompt === 'guestGoogle' && auth.currentUser && !auth.currentUser.isAnonymous)) {
      setAccountPrompt(null);
      return;
    }

    guestLinkBusy.current = true;
    setIsGuestLinkBusy(true);
    try {
      await signOut(auth);
      setSaveConflict(null);
      setAccountPrompt(null);
    } catch (error) {
      console.error('Guest link cancellation failed', error);
      showNotification('로그인 취소에 실패했어요. 다시 시도해주세요.');
    } finally {
      guestLinkBusy.current = false;
      setIsGuestLinkBusy(false);
    }
  };

  const handleGuestGoogleLogin = async (choice) => {
    if (guestLinkBusy.current) return;
    if (isEditMode) {
      showNotification('편집 모드를 끝낸 뒤 Google에 저장해주세요.');
      return;
    }

    guestLinkBusy.current = true;
    setIsGuestLinkBusy(true);
    try {
      const loggedInUser = saveConflict?.user ?? await signInGoogleUser();
      const saveRef = doc(db, 'artifacts', GAME_APP_ID, 'users', loggedInUser.uid, 'gamedata', 'save');
      const accountName = loggedInUser.displayName || '플레이어';
      let nextName = userName && userName !== '게스트' ? userName : accountName;
      let nextRooms = rooms;
      let nextCredits = credits;

      if (choice === 'google') {
        const latest = await getDocFromServer(saveRef);
        if (!latest.exists()) throw new Error('Google save no longer exists');
        const data = latest.data();
        nextName = data.userName || accountName;
        nextRooms = Array.isArray(data.rooms) && data.rooms.length > 0 ? data.rooms : createDefaultRooms();
        nextCredits = typeof data.credits === 'number' ? data.credits : DEFAULT_CREDITS;
        setRooms(nextRooms);
        setCredits(nextCredits);
        setSelectedRoomIndex(0);
        stateRef.current.murinOffset.set(0, 0);
        stateRef.current.targetMurinOffset.set(0, 0);
        applyTutorialVisibility(getTutorialHiddenUntil(data));
      } else {
        const conflict = await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(saveRef);
          if (snapshot.exists()) {
            const currentSave = snapshot.data();
            const confirmedSave = choice === 'guest' ? saveConflict?.data : undefined;
            if (!confirmedSave || JSON.stringify(currentSave) !== JSON.stringify(confirmedSave)) {
              return currentSave;
            }
          }

          transaction.set(saveRef, {
            uid: loggedInUser.uid,
            email: loggedInUser.email || '',
            displayName: accountName,
            userName: nextName,
            rooms,
            credits,
            lastSaved: new Date().toISOString(),
          }, { merge: true });
          return null;
        });

        if (conflict) {
          setSaveConflict({ user: loggedInUser, data: conflict });
          setAccountPrompt('saveConflict');
          if (choice === 'guest') showNotification('Google 저장이 변경됐어요. 다시 확인해주세요.');
          return;
        }
      }

      rememberAuthMode('google');
      loadedGoogleSave.current = { uid: loggedInUser.uid, rooms: nextRooms, credits: nextCredits, userName: nextName };
      setUser(loggedInUser);
      setUserName(nextName);
      setNicknameInput(nextName);
      setAuthMode('google');
      setSaveStatus('saved');
      setIsDataLoaded(true);
      setIsAuthReady(true);
      setSaveConflict(null);
      setAccountPrompt(null);
      showNotification(choice === 'google' ? '기존 Google 저장을 불러왔어요.' : '게스트 플레이를 Google에 저장했어요.');
    } catch (error) {
      console.error('Guest Google link failed', error);
      if (error.code === 'auth/unauthorized-domain') showNotification('현재 주소에서는 Google 팝업 로그인을 사용할 수 없어요.');
      else showNotification('Google 저장을 확인하거나 연결하지 못했어요. 다시 시도해주세요.');
    } finally {
      guestLinkBusy.current = false;
      setIsGuestLinkBusy(false);
    }
  };

  const [isFontReady, setIsFontReady] = useState(false);
  useEffect(() => { document.fonts.ready.then(() => { setTimeout(() => setIsFontReady(true), 100); }); }, []);
  useEffect(() => { const generatedStars = Array.from({length: 28}).map((_, i) => ({ id: i, x: `${Math.random() * 100}%`, y: `${Math.random() * 100}%`, size: Math.random() * 2 + 1, delay: `${Math.random() * 4}s`, isShooting: i < 3, shootDelay: `${Math.random() * 10}s`, shootDuration: `${Math.random() * 4 + 2}s`, shootX: `${Math.random() * 95 + 25}%`, shootScale: Math.random() * 0.8 + 0.3, blinkDuration: `${Math.random() * 1.5 + 0.8}s` })); setStars(generatedStars); }, []);

  const spawnParticles = useCallback((x, y) => { const newParticles = Array.from({length: 5}).map((_, i) => ({ id: Date.now() + i, x: x + (Math.random() - 0.5) * 60, y: y + (Math.random() - 0.5) * 60, size: Math.random() * 0.5 + 0.6, delay: Math.random() * 0.2 })); setParticles(prev => [...prev, ...newParticles]); setTimeout(() => { setParticles(prev => prev.filter(p => !newParticles.find(np => np.id === p.id))); }, 1200); }, []);
  const triggerSpawn = useCallback(() => { spawnParticles(window.innerWidth / 2, window.innerHeight / 2 - 20); showMurinChat("짠! 내가 왔어요! ✨", 3000); }, [spawnParticles, showMurinChat]);
  const spawnMurin = useCallback(() => {
    if (stateRef.current.isMurinSpawned) return;
    stateRef.current.isMurinSpawned = true;
    stateRef.current.spawnStartTime = Date.now();
    if (stateRef.current.triggerSpawn) stateRef.current.triggerSpawn();
  }, []);
  const persistTutorialPreference = useCallback(async () => {
    const tutorialHiddenUntil = Date.now() + TUTORIAL_HIDE_DURATION_MS;

    if (authMode === 'google' && user && !user.isAnonymous) {
      const docRef = doc(db, 'artifacts', GAME_APP_ID, 'users', user.uid, 'gamedata', 'save');
      await setDoc(docRef, { tutorialHiddenUntil }, { merge: true });
      return;
    }

    if (authMode === 'guest' && typeof window !== 'undefined') {
      let previousGuestSave = {};
      try {
        previousGuestSave = JSON.parse(window.localStorage.getItem(GUEST_SAVE_STORAGE_KEY) || '{}') || {};
      } catch (parseError) {}

      window.localStorage.setItem(GUEST_SAVE_STORAGE_KEY, JSON.stringify({
        ...previousGuestSave,
        tutorialHiddenUntil,
      }));
    }
  }, [authMode, user]);

  const handleCloseTutorial = () => {
    if (dontShowTutorialForWeek) {
      persistTutorialPreference().catch((error) => {
        console.warn('Tutorial preference save failed', error);
      });
    }

    setTutorialState('closing');
    setTimeout(() => {
      setTutorialState('closed');
      spawnMurin();
    }, 500);
  };

  useEffect(() => { globalPreviewManager.isDebugMode = false; }, []); 
  useEffect(() => { stateRef.current.isNight = isNight; }, [isNight]); 
  useEffect(() => { stateRef.current.gameState = gameState; }, [gameState]); 
  useEffect(() => { stateRef.current.triggerSpawn = triggerSpawn; }, [triggerSpawn]);
  useEffect(() => {
    if (gameState === 'playing' && tutorialState === 'closed') spawnMurin();
  }, [gameState, tutorialState, spawnMurin]);

  useEffect(() => {
      if (activeFurniture) {
          setIsColorPickerOpen(false); let isAcc = false; let isWall = false; let isWin = false; let isLamp = false; let isFloorLight = false; let isStair = false;
          FURNITURE_CATEGORIES.forEach(c => c.items.forEach(i => { if(i.id === activeFurniture) { isAcc = i.isAccessory; isWall = i.isWallMount; isWin = i.isWindow; isFloorLight = i.isFloorLight; isStair = i.isStair; if (c.id === 'lamp') isLamp = true; } }));
          if (isFloorLight) { setMurinChat("바닥 조명이네요! 이 위에 가구를 올려보세요! 🌟"); setTimeout(() => setMurinChat(""), 4000); } else if (isWin) { setMurinChat("초대형 창문이에요! 바깥 풍경이 시원하게 보일 거예요! 🖼️"); setTimeout(() => setMurinChat(""), 4000); } else if (isLamp) { setMurinChat("밤이 되면 스스로 예쁜 불빛이 나요! 💡"); setTimeout(() => setMurinChat(""), 4000); } else if (isStair && !isWall) { setMurinChat('\uACC4\uB2E8\uC740 \uBCBD\uBA74\uC5D0 \uC606\uBA74\uC774 \uB531 \uBD99\uAC8C \uC790\uB3D9\uC73C\uB85C \uB9DE\uCDB0\uC838\uC694!'); setTimeout(() => setMurinChat(""), 4000); } else if (isAcc) { setMurinChat("책상이나 서랍장 위에도 올릴 수 있어요! 💻"); setTimeout(() => setMurinChat(""), 4000); } else if (isWall) { setMurinChat("벽걸이 전용! 벽면에 붙여보세요! 📺"); setTimeout(() => setMurinChat(""), 4000); }
      }
  }, [activeFurniture]);

  const showNotification = useCallback((msg) => { setErrorMessage(msg); setTimeout(() => setErrorMessage(null), 3000); }, []);

  const confirmPlacement = useCallback(() => {
    if (stateRef.current.isCollision) { showNotification("공간이 부족하거나 다른 가구와 겹칩니다!"); return; }
    if (!stateRef.current.relocatingData && credits < COST_FURNITURE) { showNotification("크레딧 부족!"); return; }
    if (!refs.current.furniturePreview) { showNotification("배치 대상을 찾을 수 없습니다."); return; }
    const p = refs.current.furniturePreview.position; const rot = stateRef.current.activeRotation; const currentActiveId = stateRef.current.activeFurniture; 
    setRooms(prevRooms => prevRooms.map((room, idx) => { if (idx === stateRef.current.selectedRoomIndex) { return { ...room, furniture: [...room.furniture, { id: currentActiveId, color: stateRef.current.activeColor, pos: [p.x, p.y, p.z], rotation: rot }] }; } return room; }));
    if (!stateRef.current.relocatingData) setCredits(c => c - COST_FURNITURE);
    refs.current.lastPreviewPos = null; setActiveFurniture(null); setRelocatingData(null);
  }, [credits, showNotification]);

  const cancelPlacement = useCallback(() => {
    if (stateRef.current.relocatingData) { setRooms(prevRooms => prevRooms.map((room, idx) => { if (idx === stateRef.current.selectedRoomIndex) return { ...room, furniture: [...room.furniture, stateRef.current.relocatingData.original] }; return room; })); }
    refs.current.lastPreviewPos = null; setActiveFurniture(null); setRelocatingData(null);
  }, []);

  const deleteFurniture = useCallback(() => {
    if (stateRef.current.relocatingData) { const refundAmt = Math.floor(COST_FURNITURE * 0.9); setCredits(c => c + refundAmt); showNotification(`가구를 삭제하고 ${refundAmt} 크레딧을 환불받았습니다!`); }
    refs.current.lastPreviewPos = null; setActiveFurniture(null); setRelocatingData(null);
  }, [showNotification]);

  useEffect(() => { stateRef.current.rooms = rooms; stateRef.current.selectedRoomIndex = selectedRoomIndex; stateRef.current.activeFurniture = activeFurniture; stateRef.current.isEditMode = isEditMode; stateRef.current.relocatingData = relocatingData; stateRef.current.previewPos = previewPos; stateRef.current.activeColor = activeColor; stateRef.current.confirmPlacement = confirmPlacement; stateRef.current.cancelPlacement = cancelPlacement; stateRef.current.deleteFurniture = deleteFurniture; stateRef.current.showNotification = showNotification; }, [rooms, selectedRoomIndex, activeFurniture, activeColor, isEditMode, relocatingData, previewPos, confirmPlacement, cancelPlacement, deleteFurniture, showNotification]);

  const refs = useRef({ scene: null, camera: null, renderer: null, houseGroup: null, murin: null, murinParts: null, shadow: null, roomMeshes: [], plusButtons: [], furniturePreview: null, idleTexture: null, jumpTexture: null, raycaster: new THREE.Raycaster(), mouse: new THREE.Vector2(), ambientLight: null, dirLight: null, previewRoomGroup: null, lastPreviewPos: null, lastPreviewRot: null });

  const loadTexture = (svg) => { return new Promise(res => { const img = new Image(); const blob = new Blob([svg], {type: 'image/svg+xml;charset=utf-8'}); const url = URL.createObjectURL(blob); img.onload = () => { const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 1024; canvas.getContext('2d').drawImage(img, 0, 0, 1024, 1024); const tex = new THREE.CanvasTexture(canvas); URL.revokeObjectURL(url); res(tex); }; img.src = url; }); };

  const checkCollision = (posX, posY, posZ, id, roomIdx, rotation = 0) => {
    let furnitureInfo = null; FURNITURE_CATEGORIES.forEach(cat => cat.items.forEach(it => { if(it.id === id) furnitureInfo = it; }));
    if (!furnitureInfo) return false;
    if (furnitureInfo.isWallMount) {
        if (posY < WALL_THICKNESS || posY > ROOM_SIZE - 1) return true;
        const room = stateRef.current.rooms[roomIdx]; if(!room) return false;
        return room.furniture.some((savedFurniture, idx) => {
            if (stateRef.current.relocatingData?.index === idx) return false;
            const other = getPlacedFurniturePose(savedFurniture);
            const otherInfo = FURNITURE_CATEGORIES.flatMap(category => category.items).find(item => item.id === other.id);
            if (!otherInfo?.isWallMount) return false;
            if (furnitureInfo.isDoor || otherInfo.isDoor) {
                const left = isLeftWall(rotation);
                if (left !== isLeftWall(other.rotation)) return false;
                const axis = left ? 2 : 0;
                const widthAxis = left ? 1 : 0;
                const dimensions = info => info.isDoor ? [DOOR_WIDTH, DOOR_HEIGHT] : info.id === 'stair_1' ? [2, ROOM_SIZE] : [info.gridSize[widthAxis] * CELL_SIZE, info.gridSize[1] * CELL_SIZE];
                const [width, height] = dimensions(furnitureInfo);
                const [otherWidth, otherHeight] = dimensions(otherInfo);
                return Math.abs(other.pos[axis] - (left ? posZ : posX)) < (width + otherWidth) / 2
                    && Math.abs(other.pos[1] - posY) < (height + otherHeight) / 2;
            }
            if (id === 'stair_1' || other.id === 'stair_1') {
                const isLeft = Math.abs(Math.sin(rotation)) > 0.5;
                if (isLeft !== (Math.abs(Math.sin(other.rotation || 0)) > 0.5)) return false;
                const axis = isLeft ? 2 : 0;
                const widthAxis = isLeft ? 1 : 0;
                const halfWidth = (furnitureInfo.gridSize[widthAxis] + otherInfo.gridSize[widthAxis]) * CELL_SIZE / 2;
                return Math.abs(other.pos[axis] - (isLeft ? posZ : posX)) < halfWidth;
            }
            return Math.hypot(other.pos[0] - posX, other.pos[1] - posY, other.pos[2] - posZ) < 3.5;
        });
    }
    let [gw, gd] = furnitureInfo.gridSize; if (Math.abs(Math.sin(rotation)) > 0.5) [gw, gd] = [gd, gw];
    const w = gw * CELL_SIZE; const d = gd * CELL_SIZE; const limit = ROOM_SIZE / 2;
    if (Math.abs(posX) + w/2 > limit + 0.01 || Math.abs(posZ) + d/2 > limit + 0.01) return true;
    const room = stateRef.current.rooms[roomIdx]; if(!room) return false;
    const curBox = new THREE.Box2(new THREE.Vector2(posX - w/2 + 0.05, posZ - d/2 + 0.05), new THREE.Vector2(posX + w/2 - 0.05, posZ + d/2 - 0.05));
    return room.furniture.some((savedFurniture, idx) => { if (stateRef.current.relocatingData && stateRef.current.relocatingData.index === idx) return false; const f = getPlacedFurniturePose(savedFurniture); const otherY = f.pos[1] !== undefined ? f.pos[1] : WALL_THICKNESS/2; if (Math.abs(otherY - posY) > 1.0) return false; let oInfo = null; FURNITURE_CATEGORIES.forEach(c => c.items.forEach(it => {if(it.id === f.id) oInfo = it;})); if(!oInfo) return false; if (furnitureInfo.isWallMount || oInfo.isWallMount || furnitureInfo.isFloorLight || oInfo.isFloorLight) return false; let [ogw, ogd] = oInfo.gridSize; if (Math.abs(Math.sin(f.rotation || 0)) > 0.5) [ogw, ogd] = [ogd, ogw]; const otherBox = new THREE.Box2(new THREE.Vector2(f.pos[0] - (ogw*CELL_SIZE)/2 + 0.05, f.pos[2] - (ogd*CELL_SIZE)/2 + 0.05), new THREE.Vector2(f.pos[0] + (ogw*CELL_SIZE)/2 - 0.05, f.pos[2] + (ogd*CELL_SIZE)/2 - 0.05)); return curBox.intersectsBox(otherBox); });
  };

  const createWallWithHoles = (widthStart, widthEnd, height, thickness, holes, color, opacity = 1, isPreview = false) => {
      const shape = new THREE.Shape(); shape.moveTo(widthStart, 0); shape.lineTo(widthEnd, 0); shape.lineTo(widthEnd, height); shape.lineTo(widthStart, height); shape.lineTo(widthStart, 0);
      holes.forEach(h => { const path = new THREE.Path(); const hx = h.x - h.w/2; const hy = h.y - h.h/2; path.moveTo(hx, hy); path.lineTo(hx, hy + h.h); path.lineTo(hx + h.w, hy + h.h); path.lineTo(hx + h.w, hy); path.lineTo(hx, hy); shape.holes.push(path); });
      const extrudeSettings = { depth: thickness, bevelEnabled: false }; const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings); geometry.computeVertexNormals();
      return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.95, metalness: 0.0, transparent: isPreview || opacity < 1, opacity: isPreview ? 0.3 : opacity }));
  };

  const createRoomMesh = (index, roomData, isPreview = false) => {
    const group = new THREE.Group(); const floorMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(roomData.color), roughness: 0.95, metalness: 0.0, transparent: isPreview, opacity: isPreview ? 0.3 : 1.0 }); const floor = new THREE.Mesh(new THREE.BoxGeometry(ROOM_SIZE, WALL_THICKNESS, ROOM_SIZE), floorMat); floor.userData = { type: isPreview ? 'preview_floor' : 'room_floor', index }; group.add(floor);
    const leftHoles = []; const backHoles = [];
    if (!isPreview) {
      roomData.furniture.forEach((furniture, doorIndex) => {
        if (DOOR_IDS.has(furniture.id)) {
          if (!getDoorDestination(rooms, index, doorIndex)) return;
          const holes = isLeftWall(furniture.rotation) ? leftHoles : backHoles;
          const h = DOOR_HEIGHT * 0.94;
          holes.push({ x: doorAlongWall(furniture), y: FLOOR_SURFACE_Y + h / 2, w: DOOR_WIDTH * 0.78, h });
          return;
        }
        const window = BASE_WINDOWS.find(item => item.id === furniture.id);
        if (!window) return;
        const [w, h] = window.gridSize.map(size => size * CELL_SIZE);
        if (furniture.pos[0] <= -ROOM_SIZE / 2 + 1) leftHoles.push({ x: furniture.pos[2], y: furniture.pos[1], w, h });
        else if (furniture.pos[2] <= -ROOM_SIZE / 2 + 1) backHoles.push({ x: furniture.pos[0], y: furniture.pos[1], w, h });
      });
    }
    const mappedLeftHoles = leftHoles.map(h => ({ x: -h.x, y: h.y + WALL_THICKNESS/2, w: h.w, h: h.h })); const mappedBackHoles = backHoles.map(h => ({ x: h.x, y: h.y + WALL_THICKNESS/2, w: h.w, h: h.h }));
    const wallL = createWallWithHoles(-ROOM_SIZE/2, ROOM_SIZE/2, ROOM_SIZE, WALL_THICKNESS, mappedLeftHoles, roomData.color, 1, isPreview); wallL.rotation.y = Math.PI / 2; wallL.position.set(-ROOM_SIZE/2 - WALL_THICKNESS, -WALL_THICKNESS/2, 0); wallL.userData = { type: isPreview ? 'preview_wall' : 'room_wall_L', index }; group.add(wallL);
    const wallB = createWallWithHoles(-ROOM_SIZE/2 - WALL_THICKNESS, ROOM_SIZE/2, ROOM_SIZE, WALL_THICKNESS, mappedBackHoles, roomData.color, 1, isPreview); wallB.position.set(0, -WALL_THICKNESS/2, -ROOM_SIZE/2 - WALL_THICKNESS); wallB.userData = { type: isPreview ? 'preview_wall' : 'room_wall_B', index }; group.add(wallB);
    group.position.set(roomData.pos[0], roomData.pos[1], roomData.pos[2]); group.userData = { type: 'room_group', index }; return group;
  };

  useEffect(() => {
    const onDragMove = (e) => { if (!isDraggingJoystick.current) return; const clientX = e.touches ? e.touches[0].clientX : e.clientX; const clientY = e.touches ? e.touches[0].clientY : e.clientY; setJoystickOffset({ x: clientX - dragStartPos.current.x, y: clientY - dragStartPos.current.y }); };
    const onDragEnd = () => { isDraggingJoystick.current = false; };
    document.addEventListener('mousemove', onDragMove); document.addEventListener('mouseup', onDragEnd); document.addEventListener('touchmove', onDragMove, { passive: false }); document.addEventListener('touchend', onDragEnd);
    return () => { document.removeEventListener('mousemove', onDragMove); document.removeEventListener('mouseup', onDragEnd); document.removeEventListener('touchmove', onDragMove); document.removeEventListener('touchend', onDragEnd); };
  }, []);

  const onJoystickDragStart = (e) => { isDraggingJoystick.current = true; const clientX = e.touches ? e.touches[0].clientX : e.clientX; const clientY = e.touches ? e.touches[0].clientY : e.clientY; dragStartPos.current = { x: clientX - joystickOffset.x, y: clientY - joystickOffset.y }; };

  useEffect(() => {
    const container = mountRef.current; if (!container) return;
    const scene = new THREE.Scene(); refs.current.scene = scene;
    const width = container.clientWidth, height = container.clientHeight, aspect = width / height, d = 60;
    const camera = new THREE.OrthographicCamera(-d * aspect, d * aspect, d, -d, 0.1, 10000); camera.rotation.order = 'YXZ'; camera.rotation.x = -ISO_ANGLE; refs.current.camera = camera;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)); renderer.setSize(width, height); renderer.autoClear = false;
    scene.background = null; container.appendChild(renderer.domElement); refs.current.renderer = renderer;
    const house = new THREE.Group(); scene.add(house); refs.current.houseGroup = house;
    const projectedMurin = new THREE.Vector3();
    let viewportWidth = width;
    let viewportHeight = height;
    const lampPool = Array.from({ length: 4 }, () => {
      const light = new THREE.PointLight(0xffffff, 0);
      light.visible = false;
      house.add(light);
      return light;
    });
    let lightRevision = -1;
    let lightRoomIndex = -1;
    let lampBulbs = [];
    let lampGlows = [];
    let lightMix = -1;

    const updateHouseLighting = (game) => {
      const revision = refs.current.houseRevision ?? 0;
      const refresh = lightRevision !== revision || lightRoomIndex !== game.selectedRoomIndex;
      if (refresh) {
        lightRevision = revision;
        lightRoomIndex = game.selectedRoomIndex;
        const roomPos = game.rooms[lightRoomIndex]?.pos ?? [0, 0, 0];
        const focus = new THREE.Vector3(roomPos[0], roomPos[1] + 2, roomPos[2]);
        const candidates = [];
        lampBulbs = [];
        lampGlows = [];
        house.updateWorldMatrix(true, true);
        const inverseHouse = house.matrixWorld.clone().invert();
        house.traverse(child => {
          if (child.name === 'furnitureLight') {
            child.visible = false;
            const position = new THREE.Vector3().setFromMatrixPosition(child.matrixWorld).applyMatrix4(inverseHouse);
            candidates.push({ light: child, position, distance: position.distanceToSquared(focus) });
          } else if (child.name === 'furnitureBulb' && child.material) {
            lampBulbs.push(child.material);
          } else if (child.name === 'furnitureGlowPart' && child.material) {
            lampGlows.push(child);
          }
        });
        candidates.sort((a, b) => a.distance - b.distance);
        lampPool.forEach((light, index) => {
          const source = candidates[index];
          light.userData.maxIntensity = source?.light.userData.intensity ?? 0;
          if (!source) return;
          light.position.copy(source.position);
          light.color.copy(source.light.color);
          light.distance = source.light.distance;
          light.decay = source.light.decay;
        });
      }

      const target = Number(game.isNight);
      if (!refresh && lightMix === target) return;
      lightMix = lightMix < 0 || Math.abs(lightMix - target) < 0.002 ? target : THREE.MathUtils.lerp(lightMix, target, 0.05);
      for (const material of lampBulbs) material.emissiveIntensity = 0.6 * lightMix;
      for (const glow of lampGlows) {
        glow.visible = lightMix > 0;
        glow.material.opacity = 0.35 * lightMix;
      }
      for (const light of lampPool) {
        light.intensity = light.userData.maxIntensity * lightMix;
        light.visible = light.intensity > 0;
      }
    };
    const supportRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, ROOM_SIZE + 1);
    const clearanceRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 0, MURIN_UNDER_DESK_CLEARANCE + 0.05);
    const supportNormal = new THREE.Vector3();
    const supportHits = [];
    const clearanceHits = [];
    let murinSupportY = FLOOR_SURFACE_Y;
    let murinSupportRoom = -1;
    let murinDisplayY = FLOOR_SURFACE_Y;
    let murinClimb = null;
    const supportSample = { roomIndex: -1, revision: -1, x: 0, z: 0, onGround: true, height: FLOOR_SURFACE_Y, stair: false };
    let doorTransit = null;

    const doorHinge = ({ roomIndex, doorIndex }) => refs.current.roomMeshes[roomIndex]?.children
      .find(child => child.userData.meshUserData?.furnitureIndex === doorIndex)?.getObjectByName('doorHinge');

    const swingDoors = (transit, amount) => {
      for (const endpoint of [transit.source, transit.destination]) {
        const hinge = doorHinge(endpoint);
        if (hinge) hinge.rotation.y = -amount * Math.PI * 0.48;
      }
    };

    const stopDoorTransit = () => {
      if (!doorTransit) return;
      swingDoors(doorTransit, 0);
      doorTransit = null;
      stateRef.current.isMovingThroughDoor = false;
    };

    const updateDoorTransit = (game, now) => {
      if (!doorTransit) return;
      const elapsed = now - doorTransit.startedAt;
      const open = THREE.MathUtils.smoothstep(elapsed, 0, DOOR_OPEN_MS);
      const close = THREE.MathUtils.smoothstep(elapsed, DOOR_OPEN_MS + DOOR_HOLD_MS, DOOR_OPEN_MS + DOOR_HOLD_MS + DOOR_CLOSE_MS);
      swingDoors(doorTransit, open * (1 - close));
      if (!doorTransit.arrived && elapsed >= DOOR_OPEN_MS) {
        const { door, roomIndex } = doorTransit.destination;
        const along = THREE.MathUtils.clamp(doorAlongWall(door), -WALK_LIMIT, WALK_LIMIT);
        const depth = -WALK_LIMIT + 0.85;
        game.murinOffset.set(isLeftWall(door.rotation) ? depth : along, isLeftWall(door.rotation) ? along : depth);
        game.targetMurinOffset.copy(game.murinOffset);
        game.selectedRoomIndex = roomIndex;
        setSelectedRoomIndex(roomIndex);
        doorTransit.arrived = true;
      }
      if (elapsed >= DOOR_OPEN_MS + DOOR_HOLD_MS + DOOR_CLOSE_MS) stopDoorTransit();
    };

    const findMurinSupport = (room, roomIndex, x, z) => {
      const revision = refs.current.houseRevision ?? 0;
      const onGround = roomIndex !== murinSupportRoom || murinSupportY <= FLOOR_SURFACE_Y + 0.75;
      if (supportSample.roomIndex === roomIndex && supportSample.revision === revision
          && onGround === supportSample.onGround
          && Math.abs(supportSample.x - x) < 0.015 && Math.abs(supportSample.z - z) < 0.015) return supportSample;
      const roomMesh = refs.current.roomMeshes[roomIndex];
      const furniture = roomMesh?.children.filter(child => child.userData.murinWalkable);
      let height = FLOOR_SURFACE_Y;
      let stair = false;
      if (furniture?.length) {
        roomMesh.updateWorldMatrix(true, true);
        for (const [dx, dz] of MURIN_FOOTPRINT) {
          supportRay.ray.origin.set(x + dx, room.pos[1] + ROOM_SIZE + 1, z + dz).applyMatrix4(house.matrixWorld);
          supportHits.length = 0;
          supportRay.intersectObjects(furniture, true, supportHits);
          for (const hit of supportHits) {
            if (!hit.face || hit.object.name === 'furnitureGlowPart'
                || supportNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).y <= 0.65) continue;
            const candidateY = hit.point.y - room.pos[1];
            if (candidateY <= height) break;
            const data = hit.object.userData;
            if (data.murinStair && candidateY > (roomIndex === murinSupportRoom ? murinSupportY : FLOOR_SURFACE_Y) + 1.75) continue;
            if (onGround && data.murinDesk) {
              const desk = furniture.find(item => item.userData.meshUserData?.furnitureIndex === data.furnitureIndex);
              if (desk) {
                clearanceRay.ray.origin.set(x + dx, room.pos[1] + FLOOR_SURFACE_Y - 0.05, z + dz).applyMatrix4(house.matrixWorld);
                clearanceHits.length = 0;
                if (!clearanceRay.intersectObject(desk, true, clearanceHits).length) continue;
              }
            }
            height = candidateY;
            stair = data.murinStair;
            break;
          }
        }
      }
      Object.assign(supportSample, { roomIndex, revision, x, z, onGround, height, stair });
      return supportSample;
    };
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.8); scene.add(ambientLight); refs.current.ambientLight = ambientLight;
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.5); dirLight.position.set(50, 100, 50); house.add(dirLight); house.add(dirLight.target); refs.current.dirLight = dirLight;

    Promise.all([
      loadTexture(murinBodySvg),
      loadTexture(stripMurinAppendageStrokes(murinEarLeftSvg)),
      loadTexture(stripMurinAppendageStrokes(murinEarRightSvg)),
      loadTexture(stripMurinAppendageStrokes(murinTailSvg)),
      loadTexture(murinBodyHappySvg),
    ]).then(([body, leftEar, rightEar, tail, bodyHappy]) => {
      const outline = createMurinUnionOutlineTexture();
      const { group, parts } = createMurinPartGroup({ outline: outline.texture, body, leftEar, rightEar, tail });
      parts.bodyTextures = { normal: body, happy: bodyHappy };
      parts.updateOutline = outline.update;
      outline.update(parts);
      group.visible = false;
      scene.add(group);
      refs.current.murin = group;
      refs.current.murinParts = parts;
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.2, 32), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.1, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2; house.add(shadow); refs.current.shadow = shadow;
    });

    let animationId;
    const animate = () => {
      animationId = requestAnimationFrame(animate);
      if (stateRef.current.gameState !== 'playing' || stateRef.current.isEditMode) stopDoorTransit();
      if(stateRef.current.gameState.startsWith('minigame') || stateRef.current.gameState === 'game_selection') return; 
      const samplePerformance = renderSampleRef.current;
      const frameStartedAt = samplePerformance ? performance.now() : 0;

      const targetAmbient = stateRef.current.isNight ? 1.3 : 1.8; const targetDir = stateRef.current.isNight ? 0.6 : 1.5; 
      if (refs.current.ambientLight) refs.current.ambientLight.intensity = THREE.MathUtils.lerp(refs.current.ambientLight.intensity, targetAmbient, 0.05);
      if (refs.current.dirLight) refs.current.dirLight.intensity = THREE.MathUtils.lerp(refs.current.dirLight.intensity, targetDir, 0.05);

      updateHouseLighting(stateRef.current);

      const time = Date.now();
      if (stateRef.current.gameState === 'title' || stateRef.current.gameState === 'login') {
          stateRef.current.targetRotation += 0.005; stateRef.current.currentRotation = stateRef.current.targetRotation; house.rotation.y = stateRef.current.currentRotation;
          if (refs.current.murin) refs.current.murin.visible = false; if (refs.current.shadow) refs.current.shadow.visible = false;
      } 
      else if (stateRef.current.gameState === 'transition') {
          if (!stateRef.current.transitionInit) { let nRot = stateRef.current.currentRotation % (Math.PI * 2); if (nRot > Math.PI) nRot -= Math.PI * 2; if (nRot < -Math.PI) nRot += Math.PI * 2; stateRef.current.currentRotation = nRot; stateRef.current.targetRotation = 0; stateRef.current.transitionInit = true; }
          stateRef.current.currentRotation = THREE.MathUtils.lerp(stateRef.current.currentRotation, 0, 0.15); house.rotation.y = stateRef.current.currentRotation;
          if (refs.current.murin) refs.current.murin.visible = false; if (refs.current.shadow) refs.current.shadow.visible = false;
          if (Math.abs(stateRef.current.currentRotation) < 0.005) { stateRef.current.currentRotation = 0; stateRef.current.targetRotation = 0; house.rotation.y = 0; setGameState('playing'); stateRef.current.gameState = 'playing'; stateRef.current.transitionInit = false; }
      } 
      else if (stateRef.current.gameState === 'playing') {
          const game = stateRef.current;
          const doorTime = performance.now();
          updateDoorTransit(game, doorTime);
          const keys = game.keysPressed; let mDir = new THREE.Vector2(0, 0);
          if (keys['w'] || keys['arrowup']) mDir.y -= 1; if (keys['s'] || keys['arrowdown']) mDir.y += 1;
          if (keys['a'] || keys['arrowleft']) mDir.x -= 1; if (keys['d'] || keys['arrowright']) mDir.x += 1;
          let isMoving = false;
          let stairPassage = null;
          if (!doorTransit && mDir.length() > 0) {
              isMoving = true;
              const motion = mDir.normalize().rotateAround(new THREE.Vector2(), game.currentRotation - Math.PI / 4);
              game.targetMurinOffset.addScaledVector(motion, MOVEMENT_SPEED);
              if (!game.isEditMode && game.isMurinSpawned) {
                  stairPassage = findStairPassage(game.rooms, game.selectedRoomIndex, game.targetMurinOffset, motion);
                  if (stairPassage && game.rooms[stairPassage.nextRoomIndex].pos[1] > game.rooms[game.selectedRoomIndex].pos[1]
                      && (murinSupportRoom !== game.selectedRoomIndex || murinSupportY < ROOM_SIZE - 1.5)) {
                      stairPassage = null;
                  }
              }
              const direction = stairPassage?.direction;
              const exitLimit = STAIR_CROSSING + 0.25;
              game.targetMurinOffset.x = THREE.MathUtils.clamp(game.targetMurinOffset.x, direction?.x < 0 ? -exitLimit : -WALK_LIMIT, direction?.x > 0 ? exitLimit : WALK_LIMIT);
              game.targetMurinOffset.y = THREE.MathUtils.clamp(game.targetMurinOffset.y, direction?.y < 0 ? -exitLimit : -WALK_LIMIT, direction?.y > 0 ? exitLimit : WALK_LIMIT);
          }

          game.murinOffset.lerp(game.targetMurinOffset, MOVEMENT_LERP);
          if (!doorTransit && !stairPassage && isMoving && !game.isEditMode && game.isMurinSpawned && murinSupportY <= FLOOR_SURFACE_Y + 0.55) {
              const touched = findTouchedDoor(game.rooms, game.selectedRoomIndex, game.murinOffset, mDir);
              if (touched && doorHinge(touched.source) && doorHinge(touched.destination)) {
                  doorTransit = { ...touched, startedAt: doorTime, arrived: false };
                  game.isMovingThroughDoor = true;
                  const door = game.rooms[game.selectedRoomIndex].furniture[touched.source.doorIndex];
                  const along = doorAlongWall(door);
                  game.targetMurinOffset.set(isLeftWall(door.rotation) ? -WALK_LIMIT : along, isLeftWall(door.rotation) ? along : -WALK_LIMIT);
              }
          }
          if (stairPassage && game.murinOffset.dot(stairPassage.direction) >= STAIR_CROSSING) {
              const from = game.rooms[game.selectedRoomIndex].pos;
              const to = game.rooms[stairPassage.nextRoomIndex].pos;
              const originShift = new THREE.Vector2(to[0] - from[0], to[2] - from[2]);
              game.murinOffset.sub(originShift);
              game.targetMurinOffset.sub(originShift);
              murinSupportY += from[1] - to[1];
              murinDisplayY += from[1] - to[1];
              murinClimb = null;
              murinSupportRoom = stairPassage.nextRoomIndex;
              game.selectedRoomIndex = stairPassage.nextRoomIndex;
              setSelectedRoomIndex(stairPassage.nextRoomIndex);
          }
          game.currentRotation = THREE.MathUtils.lerp(game.currentRotation, game.targetRotation, 0.1); house.rotation.y = game.currentRotation;
          const targetRoomForCam = stateRef.current.rooms[stateRef.current.selectedRoomIndex] || {pos: [0,0,0]}; const center = new THREE.Vector3(targetRoomForCam.pos[0], targetRoomForCam.pos[1] + 6, targetRoomForCam.pos[2]).applyEuler(house.rotation); stateRef.current.cameraFocusPoint.lerp(center, 0.08); camera.position.copy(stateRef.current.cameraFocusPoint).add(new THREE.Vector3(1000, 1000, 1000)); camera.lookAt(stateRef.current.cameraFocusPoint); camera.zoom = THREE.MathUtils.lerp(camera.zoom, stateRef.current.targetZoom, 0.1); camera.updateProjectionMatrix();

          const targetRoom = stateRef.current.rooms[stateRef.current.selectedRoomIndex];
          if (targetRoom && refs.current.murin) {
              const murinVisible = !stateRef.current.isEditMode && stateRef.current.isMurinSpawned;
              refs.current.murin.visible = murinVisible;
              refs.current.murin.traverse(child => { child.visible = murinVisible; });
              if (refs.current.shadow) refs.current.shadow.visible = murinVisible;
              let targetRotZ = 0;
              let scaleX = MURIN_SIZE;
              let scaleY = MURIN_SIZE;
              let jumpVal = 0;
              let spinProgress = 0;
              let pose = 'idle';
              if (game.spawnStartTime) {
                  const elapsed = time - game.spawnStartTime;
                  if (elapsed < 800) {
                      const progress = elapsed / 800;
                      const spring = progress === 0 ? 0 : Math.pow(2, -10 * progress) * Math.sin((progress * 10 - 0.75) * (2 * Math.PI / 3)) + 1;
                      scaleX = scaleY = MURIN_SIZE * spring;
                  } else game.spawnStartTime = null;
              } else if (isMoving) {
                  const stride = Math.sin(time * 0.015);
                  targetRotZ = stride * 0.125;
                  jumpVal = Math.abs(stride) * 0.4;
                  scaleX = MURIN_SIZE * (1 - Math.abs(stride) * 0.05);
                  scaleY = MURIN_SIZE * (1 + Math.abs(stride) * 0.05);
              } else {
                  jumpVal = Math.abs(Math.sin(time * 0.002)) * 0.05;
                  scaleX = MURIN_SIZE * (1 + Math.sin(time * 0.003) * 0.02);
                  scaleY = MURIN_SIZE * (1 - Math.sin(time * 0.003) * 0.02);
              }

              if (game.murinJumpStartedAt !== null) {
                  const progress = (doorTime - game.murinJumpStartedAt) / MURIN_JUMP_MS;
                  if (progress >= 1) game.murinJumpStartedAt = null;
                  else {
                      spinProgress = Math.PI * THREE.MathUtils.clamp(progress, 0, 1);
                      const rise = Math.sin(spinProgress);
                      jumpVal = MURIN_JUMP_HEIGHT * rise;
                      scaleX *= 1 - rise * 0.1;
                      scaleY *= 1 + rise * 0.1;
                      if (game.murinJumpCelebration) pose = 'spin';
                  }
              }

              if (refs.current.murin.visible) {
                  animateMurinParts(refs.current.murinParts, { time, isMoving, status: pose, spinProgress, bodyTilt: targetRotZ });
                  const roomIndex = stateRef.current.selectedRoomIndex;
                  const x = targetRoom.pos[0] + stateRef.current.murinOffset.x;
                  const z = targetRoom.pos[2] + stateRef.current.murinOffset.y;
                  const { height: surfaceY, stair } = findMurinSupport(targetRoom, roomIndex, x, z);
                  if (roomIndex !== murinSupportRoom) {
                    murinDisplayY = surfaceY;
                    murinClimb = null;
                  } else if (!stair && surfaceY > murinSupportY + 0.16) {
                    murinClimb = { from: murinDisplayY, to: surfaceY, start: doorTime };
                  } else if (stair || (murinClimb && surfaceY < murinClimb.to - 0.16)) {
                    murinClimb = null;
                  }
                  if (murinClimb) {
                    const progress = THREE.MathUtils.clamp((doorTime - murinClimb.start) / 280, 0, 1);
                    const eased = 1 - (1 - progress) ** 2;
                    murinDisplayY = THREE.MathUtils.lerp(murinClimb.from, murinClimb.to, eased) + 0.36 * Math.sin(Math.PI * progress);
                    if (progress === 1) murinClimb = null;
                  } else {
                    murinDisplayY = THREE.MathUtils.lerp(murinDisplayY, surfaceY, 0.3);
                  }
                  murinSupportY = surfaceY;
                  murinSupportRoom = roomIndex;
                  const murinLocalPos = new THREE.Vector3(x, targetRoom.pos[1] + murinDisplayY + 1.5 - FLOOR_SURFACE_Y + jumpVal, z);
                  const murin = refs.current.murin;
                  house.localToWorld(murin.position.copy(murinLocalPos));
                  murin.quaternion.copy(camera.quaternion);
                  murin.scale.set(scaleX, scaleY, 1);

                  const bubble = murinBubbleRef.current;
                  if (bubble) {
                    camera.updateMatrixWorld();
                    const projected = projectedMurin.copy(murin.position).project(camera);
                    const screenX = (projected.x * 0.5 + 0.5) * viewportWidth;
                    const screenY = (projected.y * -0.5 + 0.5) * viewportHeight;
                    const halfHeight = (scaleY * viewportHeight * camera.zoom) / (2 * (camera.top - camera.bottom));
                    bubble.style.transform = `translate3d(${screenX}px, ${screenY - halfHeight - 26}px, 0) translate(-50%, -100%)`;
                    bubble.style.visibility = 'visible';
                  }
                  if (refs.current.shadow) {
                    refs.current.shadow.position.set(x, targetRoom.pos[1] + surfaceY + 0.02, z);
                    refs.current.shadow.scale.setScalar((surfaceY > FLOOR_SURFACE_Y + 0.1 ? 0.55 : 1) * (1 - jumpVal * 0.2));
                  }
              }
          }
      }
      if (stateRef.current.gameState !== 'playing') { const targetRoomForCam = stateRef.current.rooms[stateRef.current.selectedRoomIndex] || {pos: [0,0,0]}; const center = new THREE.Vector3(targetRoomForCam.pos[0], targetRoomForCam.pos[1] + 6, targetRoomForCam.pos[2]).applyEuler(house.rotation); stateRef.current.cameraFocusPoint.lerp(center, 0.08); camera.position.copy(stateRef.current.cameraFocusPoint).add(new THREE.Vector3(1000, 1000, 1000)); camera.lookAt(stateRef.current.cameraFocusPoint); camera.zoom = THREE.MathUtils.lerp(camera.zoom, stateRef.current.targetZoom, 0.1); camera.updateProjectionMatrix(); }
      if (refs.current.previewRoomGroup) { const pulse = 0.3 + Math.abs(Math.sin(time * 0.004)) * 0.5; refs.current.previewRoomGroup.traverse(child => { if (child.isMesh && child.material) { child.material.opacity = pulse; child.material.emissive = new THREE.Color('#4f46e5'); child.material.emissiveIntensity = pulse * 0.6; } }); }
      const renderStartedAt = samplePerformance ? performance.now() : 0;
      renderer.clear();
      renderer.render(scene, camera);
      samplePerformance?.(frameStartedAt, renderStartedAt, renderer);
    }; animate();
    
    const handleKeyDown = (event) => {
      const game = stateRef.current;
      if (game.gameState !== 'playing') return;
      const key = event.key.toLowerCase();
      if (key === ' ') {
        if (event.target instanceof HTMLElement && event.target.closest('button, input, select, textarea, [contenteditable="true"]')) return;
        event.preventDefault();
        if (!event.repeat) jump(game);
        return;
      }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(key)) event.preventDefault();
      game.keysPressed[key] = true;
      if (key === 'escape' && game.previewPos) {
        setPreviewPos(null);
        return;
      }
      if (!game.activeFurniture) return;
      if (key === 'escape') game.cancelPlacement();
      if (key === 'r') {
        const item = findFurnitureModelInfo(game.activeFurniture);
        if (!item?.isWallMount && !item?.isStair) {
          game.activeRotation += Math.PI / 2;
          setRotationTrigger(value => value + 1);
        }
      }
    };
    const handleKeyUp = (event) => { stateRef.current.keysPressed[event.key.toLowerCase()] = false; };
    const handleWheel = (e) => { if (stateRef.current.gameState !== 'playing') return; e.preventDefault(); const zoomSpeed = 0.0015; stateRef.current.targetZoom = THREE.MathUtils.clamp(stateRef.current.targetZoom - e.deltaY * zoomSpeed, 0.4, 4.0); };
    let initialPinchDist = null;
    const handleTouchStart = (e) => { if (stateRef.current.gameState !== 'playing') return; if (e.touches.length >= 2) { initialPinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); stateRef.current.isDraggingView = false; } };
    const handleTouchMove = (e) => { if (stateRef.current.gameState !== 'playing') return; if (e.touches.length >= 2 && initialPinchDist !== null) { e.preventDefault(); const currentDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); const delta = initialPinchDist - currentDist; stateRef.current.targetZoom = THREE.MathUtils.clamp(stateRef.current.targetZoom - delta * 0.015, 0.4, 4.0); initialPinchDist = currentDist; } };
    const handleTouchEnd = (e) => { if (e.touches.length < 2) initialPinchDist = null; };
    const handleResize = () => { if (!container || !camera || !renderer) return; const w = viewportWidth = container.clientWidth; const h = viewportHeight = container.clientHeight; if (!w || !h) return; const newAspect = w / h; camera.left = -d * newAspect; camera.right = d * newAspect; camera.top = d; camera.bottom = -d; camera.updateProjectionMatrix(); renderer.setSize(w, h); };
    container.addEventListener('wheel', handleWheel, { passive: false }); container.addEventListener('touchstart', handleTouchStart, { passive: false }); container.addEventListener('touchmove', handleTouchMove, { passive: false }); const observer = new ResizeObserver(handleResize); observer.observe(container); container.addEventListener('touchend', handleTouchEnd); window.addEventListener('keydown', handleKeyDown); window.addEventListener('keyup', handleKeyUp); window.addEventListener('resize', handleResize);
    return () => { observer.disconnect(); cancelAnimationFrame(animationId); renderer.dispose(); if (container && renderer.domElement && container.contains(renderer.domElement)) container.removeChild(renderer.domElement); container.removeEventListener('wheel', handleWheel); container.removeEventListener('touchstart', handleTouchStart); container.removeEventListener('touchmove', handleTouchMove); container.removeEventListener('touchend', handleTouchEnd); window.removeEventListener('keydown', handleKeyDown); window.removeEventListener('keyup', handleKeyUp); window.removeEventListener('resize', handleResize); }
  }, []); 

  const updatePreviewPosition = (clientX, clientY) => {
    if (!stateRef.current.activeFurniture || !refs.current.furniturePreview || !refs.current.renderer) return; const rect = refs.current.renderer.domElement.getBoundingClientRect(); refs.current.mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1; refs.current.mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1; refs.current.raycaster.setFromCamera(refs.current.mouse, refs.current.camera); const hits = refs.current.raycaster.intersectObjects(refs.current.houseGroup.children, true);
    let floorHit = null; let surfaceHit = null; let wallHit = null; let isAccessory = false; let isWallMount = false; let activeGridSize = [2, 2]; let isWindow = false; let isStair = false;
    FURNITURE_CATEGORIES.forEach(c => c.items.forEach(i => { if(i.id === stateRef.current.activeFurniture) { isAccessory = i.isAccessory; isWallMount = i.isWallMount; activeGridSize = i.gridSize; isWindow = i.isWindow; isStair = i.isStair; } }));
    for (let h of hits) { if (h.object.userData.index === stateRef.current.selectedRoomIndex) { if (h.object.userData.type === 'room_floor' && !floorHit) floorHit = h; if ((h.object.userData.type === 'room_wall_L' || h.object.userData.type === 'room_wall_B') && !wallHit) wallHit = h; } if (isAccessory && !surfaceHit && h.object.userData.type === 'placed_furniture' && h.object.userData.roomId === stateRef.current.selectedRoomIndex) { if (h.face && h.face.normal.y > 0.5) surfaceHit = h; } }
    if (isStair && !isWallMount) {
        const stairHit = floorHit || hits.find(h => h.object.userData.index === stateRef.current.selectedRoomIndex && h.object.userData.type?.startsWith('room_'));
        if (stairHit) {
            const roomPos = stateRef.current.rooms[stateRef.current.selectedRoomIndex].pos;
            const localPoint = stairHit.point.clone(); refs.current.houseGroup.worldToLocal(localPoint);
            const localX = localPoint.x - roomPos[0];
            const localZ = localPoint.z - roomPos[2];
            const hitWallType = wallHit?.object?.userData?.type;
            const wallSide = hitWallType === 'room_wall_L' ? 'left' : hitWallType === 'room_wall_B' ? 'back' : Math.abs(localX + ROOM_SIZE / 2) <= Math.abs(localZ + ROOM_SIZE / 2) ? 'left' : 'back';
            const pose = getStairWallSnapPose(stateRef.current.activeFurniture, wallSide);
            refs.current.furniturePreview.position.set(pose.x, pose.y, pose.z);
            refs.current.furniturePreview.rotation.y = pose.rotation;
            stateRef.current.activeRotation = pose.rotation;
            refs.current.lastPreviewPos = [pose.x, pose.y, pose.z];
            const collided = checkCollision(pose.x, pose.y, pose.z, stateRef.current.activeFurniture, stateRef.current.selectedRoomIndex, pose.rotation);
            stateRef.current.isCollision = collided;
            setIsCollision(collided);
            refs.current.furniturePreview.userData.previewTintColor = collided ? INVALID_COLOR : VALID_COLOR;
            applyPreviewTint(refs.current.furniturePreview, collided ? INVALID_COLOR : VALID_COLOR);
        }
        return;
    }
    if (isWallMount) {
        if (wallHit) {
            const roomPos = stateRef.current.rooms[stateRef.current.selectedRoomIndex].pos; const localPoint = wallHit.point.clone(); refs.current.houseGroup.worldToLocal(localPoint);
            let lx, ly, lz, rot; let [gw, gd] = activeGridSize;
            if (DOOR_IDS.has(stateRef.current.activeFurniture)) gd = gw;
            if (wallHit.object.userData.type === 'room_wall_L') { lx = isWindow ? -ROOM_SIZE/2 - WALL_THICKNESS/2 : -ROOM_SIZE/2 + WALL_THICKNESS/2 + 0.1; lz = Math.round((localPoint.z - roomPos[2]) / CELL_SIZE) * CELL_SIZE; ly = Math.round((localPoint.y - roomPos[1]) / CELL_SIZE) * CELL_SIZE; rot = Math.PI / 2; if (gd % 2 !== 0) lz = (Math.floor((localPoint.z - roomPos[2]) / CELL_SIZE) + 0.5) * CELL_SIZE; lz = Math.max(-ROOM_SIZE/2 + (gd*CELL_SIZE)/2, Math.min(ROOM_SIZE/2 - (gd*CELL_SIZE)/2, lz));
            } else { lz = isWindow ? -ROOM_SIZE/2 - WALL_THICKNESS/2 : -ROOM_SIZE/2 + WALL_THICKNESS/2 + 0.1; lx = Math.round((localPoint.x - roomPos[0]) / CELL_SIZE) * CELL_SIZE; ly = Math.round((localPoint.y - roomPos[1]) / CELL_SIZE) * CELL_SIZE; rot = 0; if (gw % 2 !== 0) lx = (Math.floor((localPoint.x - roomPos[0]) / CELL_SIZE) + 0.5) * CELL_SIZE; lx = Math.max(-ROOM_SIZE/2 + (gw*CELL_SIZE)/2, Math.min(ROOM_SIZE/2 - (gw*CELL_SIZE)/2, lx)); }
            if (stateRef.current.activeFurniture === 'stair_1') {
                const side = wallHit.object.userData.type === 'room_wall_L' ? 'left' : 'back';
                const pose = getWallLadderPose(side, side === 'left' ? lz : lx);
                [lx, ly, lz] = pose.pos;
                rot = pose.rotation;
            } else if (DOOR_IDS.has(stateRef.current.activeFurniture)) {
                ly = DOOR_CENTER_Y;
                if (isLeftWall(rot)) lx = DOOR_WALL_DEPTH;
                else lz = DOOR_WALL_DEPTH;
            } else {
                ly = Math.max(WALL_THICKNESS, Math.min(ROOM_SIZE - 2, ly));
            }
            refs.current.furniturePreview.position.set(lx, ly, lz); refs.current.furniturePreview.rotation.y = rot; stateRef.current.activeRotation = rot; refs.current.lastPreviewPos = [lx, ly, lz];
            const collided = checkCollision(lx, ly, lz, stateRef.current.activeFurniture, stateRef.current.selectedRoomIndex, rot); stateRef.current.isCollision = collided; setIsCollision(collided); refs.current.furniturePreview.userData.previewTintColor = collided ? INVALID_COLOR : VALID_COLOR; applyPreviewTint(refs.current.furniturePreview, collided ? INVALID_COLOR : VALID_COLOR);
        } return; 
    }
    const finalHit = surfaceHit || floorHit;
    if (finalHit) {
        const roomPos = stateRef.current.rooms[stateRef.current.selectedRoomIndex].pos; const localPoint = finalHit.point.clone(); refs.current.houseGroup.worldToLocal(localPoint);
        let lx = Math.round((localPoint.x - roomPos[0]) / CELL_SIZE) * CELL_SIZE; let lz = Math.round((localPoint.z - roomPos[2]) / CELL_SIZE) * CELL_SIZE;
        let [gw, gd] = activeGridSize; if (Math.abs(Math.sin(stateRef.current.activeRotation)) > 0.5) [gw, gd] = [gd, gw];
        if (gw % 2 !== 0) lx = (Math.floor((localPoint.x - roomPos[0]) / CELL_SIZE) + 0.5) * CELL_SIZE; if (gd % 2 !== 0) lz = (Math.floor((localPoint.z - roomPos[2]) / CELL_SIZE) + 0.5) * CELL_SIZE;
        const hW = (gw * CELL_SIZE)/2; const hD = (gd * CELL_SIZE)/2; lx = Math.max(-ROOM_SIZE/2+hW, Math.min(ROOM_SIZE/2-hW, lx)); lz = Math.max(-ROOM_SIZE/2+hD, Math.min(ROOM_SIZE/2-hD, lz));
        let ly = WALL_THICKNESS / 2; if (surfaceHit && surfaceHit === finalHit) ly = localPoint.y - roomPos[1]; 
        refs.current.furniturePreview.position.set(lx, ly, lz); refs.current.lastPreviewPos = [lx, ly, lz];
        const collided = checkCollision(lx, ly, lz, stateRef.current.activeFurniture, stateRef.current.selectedRoomIndex, stateRef.current.activeRotation); stateRef.current.isCollision = collided; setIsCollision(collided); refs.current.furniturePreview.userData.previewTintColor = collided ? INVALID_COLOR : VALID_COLOR;
        applyPreviewTint(refs.current.furniturePreview, collided ? INVALID_COLOR : VALID_COLOR);
    }
  };

  const focusRoom = useCallback((roomIndex) => {
    const targetRoom = stateRef.current.rooms[roomIndex] || rooms[roomIndex];
    if (!targetRoom) return;

    setSelectedRoomIndex(roomIndex);
    stateRef.current.selectedRoomIndex = roomIndex;
    stateRef.current.targetMurinOffset.set(0, 0);

  }, [rooms]);

  const takeStair = useCallback((roomIndex, stair) => {
    const currentRoom = stateRef.current.rooms[roomIndex];
    if (!currentRoom || !stair) return false;

    const normalizedRot = (((stair.rotation || 0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const dirIndex = Math.round(normalizedRot / (Math.PI / 2)) % 4;
    const stairDirs = [
      [0, -1],
      [-1, 0],
      [0, 1],
      [1, 0],
    ];
    const [dx, dz] = stairDirs[dirIndex];
    const [roomX, roomY, roomZ] = currentRoom.pos;
    const candidatePositions = [
      [roomX + dx * H_OFFSET, roomY + V_OFFSET, roomZ + dz * H_OFFSET],
      [roomX - dx * H_OFFSET, roomY - V_OFFSET, roomZ - dz * H_OFFSET],
    ];

    const selectedIndex = stateRef.current.selectedRoomIndex;
    const selectedRoom = stateRef.current.rooms[selectedIndex];
    const selectedIsConnected = selectedIndex !== roomIndex && selectedRoom && candidatePositions.some(pos => (
      Math.hypot(selectedRoom.pos[0] - pos[0], selectedRoom.pos[1] - pos[1], selectedRoom.pos[2] - pos[2]) < 1
    ));

    const targetIndex = selectedIsConnected
      ? roomIndex
      : candidatePositions
        .map(pos => stateRef.current.rooms.findIndex(room => Math.hypot(room.pos[0] - pos[0], room.pos[1] - pos[1], room.pos[2] - pos[2]) < 1))
        .find(index => index >= 0);

    if (targetIndex === undefined) {
      showNotification('\uC5F0\uACB0\uB41C \uC704/\uC544\uB798\uCE35 \uBC29\uC774 \uC5C6\uC5B4\uC694!');
      return false;
    }

    const targetRoom = stateRef.current.rooms[targetIndex];
    const startRoom = selectedIsConnected && selectedRoom ? selectedRoom : currentRoom;
    const goingUp = targetRoom.pos[1] > startRoom.pos[1];
    focusRoom(targetIndex);
    stateRef.current.murinJumpStartedAt = performance.now();
    stateRef.current.murinJumpCelebration = false;
    showMurinChat(goingUp ? '\uACC4\uB2E8\uC73C\uB85C \uC704\uCE35\uC5D0 \uC62C\uB77C\uC654\uC5B4\uC694!' : '\uACC4\uB2E8\uC73C\uB85C \uC544\uB798\uCE35\uC5D0 \uB0B4\uB824\uC654\uC5B4\uC694!', 1800);
    return true;
  }, [focusRoom, showNotification, showMurinChat]);

  const handlePointerDown = (e) => {
    if (!e.isPrimary) return; if (stateRef.current.gameState !== 'playing') return;
    if (stateRef.current.isMovingThroughDoor) return;
    if (e.button === 2 && stateRef.current.activeFurniture) { let isWall = false; let isStair = false; FURNITURE_CATEGORIES.forEach(c => c.items.forEach(i => { if(i.id === stateRef.current.activeFurniture) { isWall = i.isWallMount; isStair = i.isStair; } })); if (!isWall && !isStair) { stateRef.current.activeRotation += Math.PI/2; setRotationTrigger(t => t+1); } return; }
    if (!refs.current.renderer) return; const rect = refs.current.renderer.domElement.getBoundingClientRect(); refs.current.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1; refs.current.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1; refs.current.raycaster.setFromCamera(refs.current.mouse, refs.current.camera); const hits = refs.current.raycaster.intersectObjects(refs.current.houseGroup.children, true);
    if (!stateRef.current.isEditMode) {
      const { murin, murinParts, raycaster } = refs.current;
      if (e.button === 0 && murin?.visible) {
        const { body, leftEar, rightEar, tail } = murinParts;
        const [murinHit] = raycaster.intersectObjects([body, leftEar, rightEar, tail], true);
        const occluder = hits.find(({ object }) => object.isMesh && object.visible && object.material.depthWrite);
        if (murinHit && (!occluder || murinHit.distance < occluder.distance)) {
          stateRef.current.murinJumpStartedAt = performance.now();
          stateRef.current.murinJumpCelebration = true;
          showMurinChat(MURIN_QUOTES[Math.floor(Math.random() * MURIN_QUOTES.length)], 2000);
          spawnParticles(e.clientX, e.clientY);
          return;
        }
      }

      const stairHit = hits.find(h => h.object.userData.type === 'placed_furniture');
      if (stairHit) {
        const { roomId, furnitureIndex } = stairHit.object.userData;
        const targetFurniture = stateRef.current.rooms[roomId]?.furniture?.[furnitureIndex];
        const stairItem = targetFurniture ? FURNITURE_CATEGORIES.flatMap(c => c.items).find(item => item.id === targetFurniture.id) : null;
        if (stairItem?.isStair) {
          if (stairItem.isWallMount) takeStair(roomId, getPlacedFurniturePose(targetFurniture));
          return;
        }
      }
      const roomHit = hits.find(h => h.object.userData.type?.startsWith('room_'));
      if (roomHit && typeof roomHit.object.userData.index === 'number') focusRoom(roomHit.object.userData.index);
    }
    const addBtn = hits.find(h => h.object.userData.type === 'add_btn'); if (addBtn) { setPreviewPos(addBtn.object.userData.pos); setIsFurnitureMenuOpen(false); return; }
    if (stateRef.current.isEditMode) {
        if (stateRef.current.activeFurniture) { const previewHit = hits.find(h => h.object.userData.type === 'preview_furniture' || (h.object.parent && h.object.parent.userData && h.object.parent.userData.type === 'preview_furniture')); if (previewHit) { isDraggingFurnitureRef.current = true; if (mountRef.current) mountRef.current.style.cursor = 'grabbing'; return; }
        } else {
            const fHit = hits.find(h => h.object.userData.type === 'placed_furniture');
            if (fHit) {
                const { roomId, furnitureIndex } = fHit.object.userData;
                if (roomId === stateRef.current.selectedRoomIndex) { const target = getPlacedFurniturePose(stateRef.current.rooms[roomId].furniture[furnitureIndex]); refs.current.lastPreviewPos = null; setRelocatingData({ index: furnitureIndex, original: {...target} }); setActiveFurniture(target.id); setActiveColor(target.color); stateRef.current.activeRotation = target.rotation || 0; setRooms(prevRooms => prevRooms.map((room, idx) => { if (idx === roomId) return { ...room, furniture: room.furniture.filter((_, fIdx) => fIdx !== furnitureIndex) }; return room; })); isDraggingFurnitureRef.current = true; if (mountRef.current) mountRef.current.style.cursor = 'grabbing'; updatePreviewPosition(e.clientX, e.clientY); return; }
            }
            const roomHit = hits.find(h => h.object.userData.type?.startsWith('room_')); if (roomHit && typeof roomHit.object.userData.index === 'number') focusRoom(roomHit.object.userData.index);
        }
    }
    stateRef.current.isDraggingView = true; stateRef.current.lastInputX = e.clientX; if (mountRef.current) mountRef.current.style.cursor = 'grabbing';
  };

  const handlePointerMove = (e) => { if (!e.isPrimary) return; if (stateRef.current.isDraggingView && stateRef.current.gameState === 'playing') { stateRef.current.targetRotation += (e.clientX - stateRef.current.lastInputX) * 0.008; stateRef.current.lastInputX = e.clientX; } if (isDraggingFurnitureRef.current && stateRef.current.activeFurniture && stateRef.current.gameState === 'playing') updatePreviewPosition(e.clientX, e.clientY); };
  const handlePointerUp = (e) => { if (!e.isPrimary) return; stateRef.current.isDraggingView = false; isDraggingFurnitureRef.current = false; if (mountRef.current) { mountRef.current.style.cursor = stateRef.current.activeFurniture ? 'grab' : 'default'; } };


  useEffect(() => {
    if (isFurnitureMenuOpen) {
      const timer = setTimeout(() => {
        if (furnitureHorizontalScroll.ref.current) {
          globalPreviewManager.scrollContainer = furnitureHorizontalScroll.ref.current;
        }
      }, 50);
      return () => clearTimeout(timer);
    } else {
      globalPreviewManager.scrollContainer = null;
    }
  }, [isFurnitureMenuOpen, selectedCategory]);

  useEffect(() => {
    if (!refs.current.houseGroup) return;
    try {
      const graph = refs.current;
      const markHouseChanged = () => { graph.houseRevision = (graph.houseRevision ?? 0) + 1; };
      markHouseChanged();
      const previousRooms = graph.roomMeshes;
      if (graph.furniturePreview) {
        disposeThreeObject(graph.furniturePreview);
        graph.furniturePreview.removeFromParent();
      }
      for (const room of previousRooms) {
        const guides = room.getObjectByName('roomEditGuides');
        if (guides) { disposeThreeObject(guides); room.remove(guides); }
      }
      if (refs.current.previewRoomGroup) { disposeThreeObject(refs.current.previewRoomGroup); refs.current.houseGroup.remove(refs.current.previewRoomGroup); refs.current.previewRoomGroup = null; }
      refs.current.roomMeshes = rooms.map((r, i) => {
        const doorConnections = r.furniture.map((item, index) => DOOR_IDS.has(item.id) && Boolean(getDoorDestination(rooms, i, index))).join();
        const previous = previousRooms[i];
        if (previous?.userData.roomData === r && previous.userData.doorConnections === doorConnections) return previous;

        const roomGroup = createRoomMesh(i, r);
        roomGroup.userData.roomData = r;
        roomGroup.userData.doorConnections = doorConnections;
        r.furniture.forEach((savedFurniture, idx) => { const f = getPlacedFurniturePose(savedFurniture); let it = null; FURNITURE_CATEGORIES.forEach(c => c.items.forEach(cItem => { if(cItem.id === f.id) it = cItem; })); if (it) { const f3d = create3DFurniture(it.typeId, f.color); const meshUserData = { type: 'placed_furniture', roomId: i, furnitureIndex: idx, murinStair: Boolean(it.isStair && !it.isWallMount), murinDesk: it.id.startsWith('desk_') }; f3d.userData.meshUserData = meshUserData; f3d.userData.onModelReady = markHouseChanged; f3d.userData.murinWalkable = !it.isWallMount && !it.isFloorLight; const fPosY = f.pos[1] !== undefined ? f.pos[1] : WALL_THICKNESS/2; f3d.position.set(f.pos[0], fPosY, f.pos[2]); f3d.rotation.y = f.rotation || 0; f3d.traverse(c => { if(c.isMesh) c.userData = { ...c.userData, ...meshUserData }; }); roomGroup.add(f3d); } });

        graph.houseGroup.add(roomGroup);
        return roomGroup;
      });
      previousRooms.forEach((room, index) => {
        if (room === graph.roomMeshes[index]) return;
        disposeThreeObject(room);
        graph.houseGroup.remove(room);
      });
      if (isEditMode && graph.roomMeshes[selectedRoomIndex]) {
        const roomGroup = graph.roomMeshes[selectedRoomIndex];
        const guides = new THREE.Group();
        guides.name = 'roomEditGuides';
        for (const [position, axis, angle] of [
          [[0, FLOOR_SURFACE_Y + 0.02, 0], 'y', 0],
          [[-ROOM_SIZE / 2 + 0.02, ROOM_SIZE / 2 - FLOOR_SURFACE_Y, 0], 'z', -Math.PI / 2],
          [[0, ROOM_SIZE / 2 - FLOOR_SURFACE_Y, -ROOM_SIZE / 2 + 0.02], 'x', Math.PI / 2],
        ]) {
          const grid = new THREE.GridHelper(ROOM_SIZE, GRID_COUNT, 0x888888, 0xbbbbbb);
          grid.position.set(...position);
          grid.rotation[axis] = angle;
          grid.material.opacity = 0.15;
          grid.material.transparent = true;
          guides.add(grid);
        }
        roomGroup.add(guides);
      }
      if (activeFurniture) {
        let it = null; FURNITURE_CATEGORIES.forEach(c => c.items.forEach(i => {if(i.id === activeFurniture) it = i;}));
        if(it) { 
            const preview = create3DFurniture(it.typeId, activeColor, 0.5); preview.userData.onModelReady = markHouseChanged; preview.userData.meshUserData = { type: 'preview_furniture' }; preview.rotation.y = stateRef.current.activeRotation; preview.traverse(c => { if(c.isMesh || c.isSprite) c.userData = { ...c.userData, ...preview.userData.meshUserData }; });
            if (refs.current.lastPreviewPos) { preview.position.set(...refs.current.lastPreviewPos); } else if (relocatingData) { preview.position.set(relocatingData.original.pos[0], relocatingData.original.pos[1], relocatingData.original.pos[2]); } else { if (it.id === 'stair_1') { const pose = getWallLadderPose('back'); preview.position.set(...pose.pos); stateRef.current.activeRotation = pose.rotation; preview.rotation.y = pose.rotation; } else if (it.isWallMount) { const lz = it.isDoor ? DOOR_WALL_DEPTH : it.isWindow ? -ROOM_SIZE/2 - WALL_THICKNESS/2 : -ROOM_SIZE/2 + WALL_THICKNESS/2 + 0.1; const ly = it.isDoor ? DOOR_CENTER_Y : Math.max(WALL_THICKNESS, Math.round((ROOM_SIZE / 2) / CELL_SIZE) * CELL_SIZE); preview.position.set(0, ly, lz); stateRef.current.activeRotation = 0; preview.rotation.y = 0; } else if (it.isStair) { const pose = getStairWallSnapPose(it.id, 'left'); preview.position.set(pose.x, pose.y, pose.z); stateRef.current.activeRotation = pose.rotation; preview.rotation.y = pose.rotation; } else { preview.position.set(0, WALL_THICKNESS/2, 0); } }
            refs.current.roomMeshes[selectedRoomIndex]?.add(preview); refs.current.furniturePreview = preview; const p = preview.position; const collided = checkCollision(p.x, p.y, p.z, activeFurniture, selectedRoomIndex, stateRef.current.activeRotation); setIsCollision(collided); stateRef.current.isCollision = collided; preview.userData.previewTintColor = collided ? INVALID_COLOR : VALID_COLOR; applyPreviewTint(preview, collided ? INVALID_COLOR : VALID_COLOR, true);
        }
      } else { refs.current.furniturePreview = null; }
      refs.current.plusButtons.forEach(b => { disposeThreeObject(b); refs.current.houseGroup.remove(b); }); refs.current.plusButtons = [];
      if (isEditMode && !activeFurniture) {
        if (previewPos) { const previewRoom = createRoomMesh('preview', { id: 'preview', pos: previewPos, color: '#6366f1', furniture: [] }, true); previewRoom.traverse(c => { if (c.isMesh && c.material) { c.material.transparent = true; c.material.depthWrite = false; } }); refs.current.houseGroup.add(previewRoom); refs.current.previewRoomGroup = previewRoom;
        } else {
            const sel = rooms[selectedRoomIndex];
            if (sel) { const dirs = [[-H_OFFSET, V_OFFSET, 0], [0, V_OFFSET, -H_OFFSET], [-H_OFFSET, 0, H_OFFSET], [H_OFFSET, 0, -H_OFFSET], [0, -V_OFFSET, H_OFFSET], [H_OFFSET, -V_OFFSET, 0]]; dirs.forEach(d => { const p = [sel.pos[0]+d[0], sel.pos[1]+d[1], sel.pos[2]+d[2]]; if (!rooms.some(r => Math.hypot(r.pos[0]-p[0], r.pos[1]-p[1], r.pos[2]-p[2]) < 1)) { const b = new THREE.Mesh(new THREE.SphereGeometry(1.2), new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.6 })); b.position.set(p[0], p[1] + ROOM_SIZE/2, p[2]); b.userData = { type: 'add_btn', pos: p }; refs.current.houseGroup.add(b); refs.current.plusButtons.push(b); } }); }
        }
      }
    } catch (error) {}
  }, [rooms, selectedRoomIndex, activeFurniture, activeColor, isEditMode, rotationTrigger, previewPos, relocatingData]);

  const confirmRoomPlacement = useCallback(() => {
    if (!previewPos) return;
    if (credits < ROOM_EXPANSION_COST) {
      showNotification('크레딧 부족!');
      return;
    }

    const nextRoom = {
      id: Date.now(),
      pos: previewPos,
      color: '#ffffff',
      furniture: [],
    };

    setRooms(prevRooms => [...prevRooms, nextRoom]);
    setCredits(currentCredits => currentCredits - ROOM_EXPANSION_COST);
    setSelectedRoomIndex(rooms.length);
    setPreviewPos(null);
    setIsFurnitureMenuOpen(true);
  }, [credits, previewPos, rooms.length, showNotification]);

  const cancelRoomPlacement = useCallback(() => {
    setPreviewPos(null);
    setIsFurnitureMenuOpen(true);
  }, []);

  const toggleEditMode = () => { const newEditState = !isEditMode; if (!newEditState) { if (stateRef.current.relocatingData) { stateRef.current.cancelPlacement(); } refs.current.lastPreviewPos = null; setActiveFurniture(null); setIsFurnitureMenuOpen(false); setPreviewPos(null); } else { setIsFurnitureMenuOpen(true); } setIsEditMode(newEditState); };
  const handleDirDown = (e, dir) => { e.preventDefault(); stateRef.current.keysPressed[dir] = true; }; const handleDirUp = (e, dir) => { e.preventDefault(); stateRef.current.keysPressed[dir] = false; };

  const handleTitleClick = async () => {
    if (gameState !== 'title' || !isAuthReady) return;

    if (authMode === 'google' || authMode === 'guest') {
      const enteredSession = await enterRememberedSession();
      if (enteredSession) return;
    }

    setGameState('login');
  };

  const textColor = isNight ? 'text-white' : 'text-slate-900'; const bgColor = isNight ? 'bg-slate-900/80' : 'bg-white/80'; const borderColor = isNight ? 'border-white/10' : 'border-slate-200'; const transitionClass = "transition-colors duration-700 ease-in-out";
  const visibleFurnitureList = selectedCategory ? (FURNITURE_CATEGORIES.find(c => c.id === selectedCategory)?.items || []) : FURNITURE_CATEGORIES.flatMap(c => c.items);
  const isMenuVisible = isEditMode && isFurnitureMenuOpen;

  return (
    <div data-playing={gameState === "playing"} data-edit={isEditMode} className="house-screen relative w-full h-screen overflow-hidden bg-slate-950 mx-auto select-none" 
         style={{ maxWidth: '1280px', userSelect: 'none', WebkitUserSelect: 'none' }}
         onContextMenu={(e) => e.preventDefault()}
         onDragStart={(e) => e.preventDefault()}>
      <style>
        {`
          @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Noto+Sans+KR:wght@300;400;500;700;900&display=swap');
          .font-bebas { font-family: 'Bebas Neue', sans-serif; }
          .font-noto { font-family: 'Noto Sans KR', sans-serif; }
          @keyframes starTwinkle { 0% { opacity: 0.1; transform: scale(0.6); } 100% { opacity: 0.8; transform: scale(1.4); } }
          .static-star { position: absolute; background: white; border-radius: 50%; box-shadow: 0 0 6px 1px rgba(255,255,255,0.4); animation: starTwinkle 3s ease-in-out infinite alternate; }
          @keyframes meteorFall { 0% { transform: translate(0, 0); opacity: 0; } 10% { opacity: 1; } 80% { opacity: 1; } 100% { transform: translate(calc(0px - max(120vw, 120vh)), max(120vw, 120vh)); opacity: 0; } }
          @keyframes meteorBlink { 0% { opacity: 0.4; transform: scale(0.8); } 100% { opacity: 1; transform: scale(1.2); } }
          .shooting-star-wrapper { position: absolute; top: -10%; left: var(--start-x); animation: meteorFall var(--duration) linear infinite; animation-delay: var(--delay); opacity: 0; }
          .shooting-star { transform: rotate(-45deg) scale(var(--scale)); display: flex; align-items: center; }
          .meteor-head { width: 3px; height: 3px; background: white; border-radius: 50%; box-shadow: 0 0 8px 2px rgba(255,255,255,0.65); animation: meteorBlink var(--blink-duration) alternate infinite; }
          .meteor-tail { width: 150px; height: 0.6px; background: linear-gradient(to right, rgba(255,255,255,0.9), transparent); }
          @keyframes popupEnter { 0% { opacity: 0; transform: scale(0.9) translateY(32px); } 100% { opacity: 1; transform: scale(1) translateY(0); } }
          .tutorial-enter { animation: popupEnter 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) forwards; }
          @keyframes backdropFade { 0% { opacity: 0; } 100% { opacity: 1; } }
          .backdrop-enter { animation: backdropFade 0.5s ease-out forwards; }
          .no-scrollbar::-webkit-scrollbar { display: none; }
          .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
          .custom-scrollbar-x::-webkit-scrollbar { height: 6px; }
          .custom-scrollbar-x::-webkit-scrollbar-track { background: rgba(100, 116, 139, 0.1); border-radius: 8px; }
          .custom-scrollbar-x::-webkit-scrollbar-thumb { background: rgba(99, 102, 241, 0.4); border-radius: 8px; }
          .custom-scrollbar-x::-webkit-scrollbar-thumb:hover { background: rgba(99, 102, 241, 0.7); }
          @keyframes particleFloat { 0% { transform: translateY(0) scale(0.5) rotate(0deg); opacity: 1; } 50% { transform: translateY(-40px) scale(1.2) rotate(90deg); opacity: 0.9; } 100% { transform: translateY(-80px) scale(0) rotate(180deg); opacity: 0; } }
          .animate-particle-float { animation: particleFloat 1.2s ease-out forwards; }
        `}
      </style>

      {/* 3D 씬 배경 */}
      <div className="absolute inset-0 bg-gradient-to-br from-sky-300 to-sky-100 transition-opacity duration-1000 ease-in-out pointer-events-none" style={{ opacity: !isNight ? 1 : 0 }} />
      <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 transition-opacity duration-1000 ease-in-out pointer-events-none" style={{ opacity: isNight ? 1 : 0 }} />

      <div className={`absolute inset-0 z-[5] pointer-events-none overflow-hidden transition-opacity duration-1000 ease-in-out ${isNight && !gameState.startsWith('minigame') ? 'opacity-100' : 'opacity-0'}`}>
          {isNight && !gameState.startsWith('minigame') && stars.filter(s => s.isShooting).map(star => ( <div key={`shoot-${star.id}`} className="shooting-star-wrapper" style={{ '--start-x': star.shootX, '--delay': star.shootDelay, '--duration': star.shootDuration }}><div className="shooting-star" style={{ '--scale': star.shootScale }}><div className="meteor-head" style={{ '--blink-duration': star.blinkDuration }}></div><div className="meteor-tail"></div></div></div> ))}
      </div>
      <div className={`absolute inset-0 z-[5] pointer-events-none overflow-hidden transition-opacity duration-1000 ease-in-out ${isNight ? 'opacity-100' : 'opacity-0'}`}>
          {stars.filter(s => !s.isShooting).map(star => ( <div key={`static-${star.id}`} className="static-star" style={{ left: star.x, top: star.y, width: `${star.size}px`, height: `${star.size}px`, animationDelay: star.delay }}></div> ))}
      </div>

      <div ref={mountRef} className={`w-full h-full touch-none relative z-10 ${gameState.startsWith('minigame') || gameState === 'game_selection' ? 'hidden' : ''}`} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} style={{ cursor: stateRef.current.isDraggingView ? 'grabbing' : (activeFurniture ? 'grab' : 'default') }} />

      {/* 미니게임 라우팅 */}
      {gameState === 'playing' && authMode === 'google' && (
        <AccountPerformanceMonitor user={user} rooms={rooms} renderSampleRef={renderSampleRef} />
      )}
      {gameState === 'game_selection' && ( <GameSelection onSelect={(game) => setGameState(game)} onBack={() => setGameState('playing')} /> )}
      {gameState === 'minigame_match3' && ( <Match3Game onComplete={(earned) => { setCredits(c => c + earned); setGameState('playing'); }} /> )}
      {gameState === 'minigame_pixel_puzzle' && ( <PixelPuzzleGame onComplete={(earned) => { setCredits(c => c + earned); setGameState('playing'); }} /> )}
      {gameState === 'minigame_gravity_tetris' && ( <GravityTetrisGame onComplete={(earned) => { setCredits(c => c + earned); setGameState('playing'); }} /> )}

      {/* 좌상단 공통 UI (사운드/낮밤 토글 및 저장 상태) */}
      {(gameState === 'playing' || gameState === 'title' || gameState === 'transition' || gameState === 'login') && (
        <div className="house-tools absolute top-4 left-4 z-[250] flex flex-col gap-3 pointer-events-none sm:top-7 sm:left-7">
            <div className={`flex h-[52px] gap-2 px-2 ${bgColor} backdrop-blur-2xl rounded-full border ${borderColor} shadow-2xl w-fit max-w-[calc(100vw_-_2rem)] pointer-events-auto items-center ${transitionClass}`} onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} >
            <button type="button" aria-label="낮/밤 테마 변경" className="relative h-[34px] w-[76px] shrink-0 appearance-none rounded-full bg-slate-500/10 leading-none outline-none focus:outline-none" onClick={() => setIsNight(!isNight)}>
                <span className={`absolute left-[5px] top-1/2 h-7 w-7 -translate-y-1/2 rounded-full shadow-md transition-transform duration-500 ease-out ${!isNight ? 'translate-x-0 bg-amber-400 shadow-amber-400/30' : 'translate-x-[38px] bg-indigo-500 shadow-indigo-500/30'}`} />
                <span className="absolute inset-0 z-10 grid grid-cols-2 place-items-center">
                    <span className={`grid h-7 w-7 place-items-center transition-colors duration-300 ${!isNight ? 'text-white' : 'text-slate-400'}`}><Sun size={15} className="block" /></span>
                    <span className={`grid h-7 w-7 place-items-center transition-colors duration-300 ${isNight ? 'text-white' : 'text-slate-400'}`}><Moon size={15} className="block" /></span>
                </span>
            </button>
            <div className="h-6 w-px shrink-0 bg-slate-400/20" />
            <MusicPlayer playerRef={audioRef} isNight={isNight} />
            {gameState === 'playing' && ( <button onClick={() => { stateRef.current.targetRotation = 0; stateRef.current.targetZoom = 1.2; }} aria-label="카메라 각도와 확대 초기화" className="-ml-1 h-10 w-8 shrink-0 flex items-center justify-center rounded-full bg-white/5 text-slate-500 hover:text-indigo-400 transition-colors"><RotateCcw size={20}/></button> )}
            
            {/* 클라우드 저장 상태 표시기 (구글 로그인 시에만 표시) */}
            {gameState === 'playing' && authMode === 'google' && (
                <div className="group relative -ml-1 flex h-9 w-7 shrink-0 items-center justify-center">
                    {saveStatus === 'saving' && <CloudUpload size={18} className="text-indigo-400 animate-pulse" />}
                    {saveStatus === 'saved' && <CheckCircle2 size={18} className="text-emerald-500" />}
                    {saveStatus === 'error' && <Cloud size={18} className="text-rose-500" />}
                    
                    {/* Tooltip */}
                    <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 bg-slate-800 text-white text-[10px] px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap font-noto">
                        {saveStatus === 'saving' ? '클라우드에 저장 중...' : saveStatus === 'saved' ? '안전하게 저장됨' : '저장 실패'}
                    </div>
                </div>
            )}
            </div>
        </div>
      )}

      {/* 타이틀 화면 */}
      {gameState === 'title' && (
        <div className="absolute inset-0 z-[200] flex flex-col items-center justify-start pt-[12vh] cursor-pointer" onClick={handleTitleClick}>
          <div className="flex items-center gap-4 mb-4 opacity-90">
            <div className={`w-8 sm:w-16 h-[1px] transition-all duration-1000 ease-out ${isFontReady ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'} ${isNight ? 'bg-[#373bad]' : 'bg-white shadow-sm'}`} style={{ transformOrigin: 'center' }}></div>
            <div className={`flex text-xs sm:text-sm tracking-[0.3em] font-noto font-light uppercase transition-colors duration-1000 ${isNight ? 'text-[#373bad]' : 'text-white drop-shadow-sm'}`}>
                {"Moorin's".split('').map((char, index) => ( <span key={index} className={`inline-block transition-all duration-[1000ms] ease-out ${isFontReady ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-4 scale-95'}`} style={{ transitionDelay: `${index * 50}ms` }}>{char === ' ' ? '\u00A0' : char}</span> ))}
            </div>
            <div className={`w-8 sm:w-16 h-[1px] transition-all duration-1000 ease-out ${isFontReady ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'} ${isNight ? 'bg-[#373bad]' : 'bg-white shadow-sm'}`} style={{ transformOrigin: 'center' }}></div>
          </div>
          <h1 className={`flex text-5xl sm:text-6xl md:text-7xl leading-none tracking-wider font-bebas font-normal transition-colors duration-1000 ${isNight ? 'text-[#373bad]' : 'text-white drop-shadow-lg'}`}>
              {"Cube House".split('').map((char, index) => ( <span key={index} className={`inline-block transition-all duration-[1200ms] ease-out ${isFontReady ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-8 scale-95'}`} style={{ transitionDelay: `${400 + index * 60}ms` }}>{char === ' ' ? '\u00A0' : char}</span> ))}
          </h1>
          <div className={`mt-6 text-sm tracking-[0.2em] font-bebas transition-all duration-1000 ${isFontReady ? 'opacity-60 animate-pulse' : 'opacity-0'} ${isNight ? 'text-[#373bad]' : 'text-white'}`}>
              CLICK ANYWHERE TO START
          </div>
        </div>
      )}

      {/* 로그인 및 계정/닉네임 설정 */}
      {gameState === 'login' && (
        <div className="absolute inset-0 z-[250] flex items-center justify-center bg-slate-900/60 backdrop-blur-md pointer-events-auto backdrop-enter">
          <div className="bg-slate-800 p-8 rounded-3xl shadow-2xl border border-white/10 w-full max-w-sm mx-4 tutorial-enter">
              
             {/* 1단계: 로그인 방법 선택 */}
             {loginStep === 'method' && (
                 <>
                     <div className="flex justify-center mb-6">
                         <div className="w-16 h-16 bg-indigo-500/20 rounded-full flex items-center justify-center text-indigo-400">
                             <LogIn size={32} />
                         </div>
                     </div>
                     <h2 className="text-2xl font-black text-white text-center font-noto mb-2">어떻게 플레이할까요?</h2>
                     <p className="text-slate-400 text-center text-sm mb-8 font-noto leading-relaxed">
                         Google 로그인 시 다른 기기에서도 이어서 플레이할 수 있습니다.
                     </p>

                     <div className="space-y-4">
                         <button 
                            onClick={handleGoogleLogin} 
                            className="w-full py-4 bg-white hover:bg-slate-100 text-slate-800 font-black font-noto rounded-xl transition-colors shadow-lg active:scale-95 flex items-center justify-center gap-3"
                         >
                             <svg className="w-5 h-5" viewBox="0 0 24 24">
                                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                             </svg>
                             Google 계정으로 시작
                         </button>

                         <button 
                            onClick={handleGuestPlay} 
                            className="w-full py-4 bg-slate-700 hover:bg-slate-600 text-white font-black font-noto rounded-xl transition-colors shadow-lg active:scale-95"
                         >
                             게스트로 플레이 (이 브라우저에 저장)
                         </button>
                     </div>
                 </>
             )}

             {/* 2단계: 닉네임 입력 */}
             {loginStep === 'nickname' && (
                 <div className="flex flex-col items-center gap-4 animate-in fade-in duration-300">
                     <h3 className="text-xl font-bold text-white mb-2 font-noto">게임 닉네임 설정</h3>
                     <p className="text-slate-400 text-sm mb-4 font-noto text-center leading-relaxed">
                         게임에서 사용할 멋진 닉네임을 확인하거나<br/>원하는 이름으로 변경해주세요.
                     </p>
                     <input 
                         type="text" 
                         value={nicknameInput}
                         onChange={(e) => setNicknameInput(e.target.value)}
                         className="px-4 py-4 rounded-xl w-full text-center bg-slate-900 text-white border border-white/20 font-bold focus:outline-none focus:border-indigo-500 transition-colors shadow-inner select-text"
                         placeholder="닉네임 입력 (최대 12자)"
                         maxLength={12}
                         onKeyDown={(e) => e.key === 'Enter' && handleNicknameSubmit()}
                     />
                     <button 
                         onClick={handleNicknameSubmit}
                         className="w-full py-4 mt-4 bg-indigo-500 hover:bg-indigo-600 text-white rounded-xl font-black transition-all shadow-lg hover:scale-105 active:scale-95 font-noto"
                     >
                         이름으로 시작하기
                     </button>
                 </div>
             )}
          </div>
        </div>
      )}


      {saveConflict && (
        <div className="absolute inset-0 z-[260] flex items-center justify-center bg-slate-950/55 backdrop-blur-md" onKeyDown={(event) => { if (event.key === 'Escape') void closeAccountPrompt(); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="save-conflict-title" aria-busy={isGuestLinkBusy} className="mx-4 w-full max-w-sm space-y-4 rounded-3xl border border-white/15 bg-slate-800 p-6 text-left font-noto text-white shadow-2xl">
            <h2 id="save-conflict-title" className="text-xl font-bold text-white!">어느 저장을 사용할까요?</h2>
            <p className="text-sm leading-relaxed text-slate-300">이 계정에 Google 저장이 있어요. 게스트 저장을 선택하면 기존 Google 저장을 덮어써요.</p>
            <div className="grid gap-2">
              <button type="button" autoFocus disabled={isGuestLinkBusy} onClick={() => handleGuestGoogleLogin('google')} className="rounded-xl bg-indigo-500 px-4 py-3 text-left font-semibold hover:bg-indigo-400 disabled:opacity-60">
                기존 Google 저장 사용
                <span className="mt-1 block text-xs font-normal">방 {saveConflict.data.rooms?.length ?? 0}개 · {(saveConflict.data.credits ?? DEFAULT_CREDITS).toLocaleString()} 크레딧</span>
              </button>
              <button type="button" disabled={isGuestLinkBusy} onClick={() => handleGuestGoogleLogin('guest')} className="rounded-xl border border-rose-300/30 bg-rose-500/10 px-4 py-3 text-left font-semibold text-rose-100 hover:bg-rose-500/20 disabled:opacity-60">
                게스트 저장으로 덮어쓰기
                <span className="mt-1 block text-xs font-normal">방 {rooms.length}개 · {credits.toLocaleString()} 크레딧</span>
              </button>
            </div>
            <button type="button" disabled={isGuestLinkBusy} onClick={closeAccountPrompt} className="rounded-lg px-2 py-1 text-sm text-slate-300 hover:text-white disabled:opacity-60">취소하고 게스트로 계속</button>
          </section>
        </div>
      )}

      {accountPrompt && !saveConflict && (
        <div className="absolute inset-0 z-[260] flex items-center justify-center bg-slate-950/55 backdrop-blur-md pointer-events-auto backdrop-enter" onClick={closeAccountPrompt}>
          <div className="w-full max-w-sm mx-4 rounded-3xl border border-white/10 bg-slate-800 p-6 shadow-2xl tutorial-enter" onClick={(e) => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between gap-4">
              <h2 className="font-noto text-xl font-black text-white">{accountPrompt === 'googleLogout' ? 'Log out?' : 'Google로 저장할까요?'}</h2>
              <button type="button" disabled={isGuestLinkBusy} onClick={closeAccountPrompt} className="rounded-full bg-white/10 p-2 text-white/70 transition-colors hover:bg-white/20 hover:text-white"><X size={18} /></button>
            </div>

            {accountPrompt === 'googleLogout' ? (
              <p className="font-noto text-sm leading-relaxed text-slate-300">Google 계정에서 로그아웃하고 메인 화면으로 돌아갈까요? 클라우드에 저장된 데이터는 삭제되지 않아요.</p>
            ) : (
              <p className="font-noto text-sm leading-relaxed text-slate-300">게스트 플레이는 Google 계정에 저장되지 않아요. 브라우저 데이터가 지워지면 이어서 플레이하기 어려울 수 있어요.</p>
            )}

            <div className="mt-7 flex gap-3">
              <button type="button" disabled={isGuestLinkBusy} onClick={closeAccountPrompt} className="flex-1 rounded-xl bg-white/10 py-3 font-noto text-sm font-bold text-slate-200 transition-colors hover:bg-white/15 active:scale-95">취소</button>
              {accountPrompt === 'googleLogout' ? (
                <button type="button" onClick={handleGoogleLogout} className="flex-1 rounded-xl bg-rose-500 py-3 font-noto text-sm font-black text-white shadow-lg shadow-rose-500/20 transition-colors hover:bg-rose-400 active:scale-95">Log out</button>
              ) : (
                <button type="button" disabled={isGuestLinkBusy} onClick={() => handleGuestGoogleLogin()} className="flex-1 rounded-xl bg-indigo-500 py-3 font-noto text-sm font-black text-white shadow-lg shadow-indigo-500/20 transition-colors hover:bg-indigo-400 active:scale-95 disabled:opacity-60">{isGuestLinkBusy ? '저장 확인 중…' : 'Google 로그인'}</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 튜토리얼 팝업 */}
      {tutorialState !== 'closed' && gameState === 'playing' && (
        <div className="pointer-events-auto absolute inset-0 z-[150] flex items-center justify-center">
          <div aria-hidden="true" className={`absolute inset-0 bg-slate-950/25 transition-opacity duration-500 ease-out ${tutorialState === 'closing' ? 'opacity-0' : 'backdrop-enter'}`} />
          <div className={`relative mx-4 w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl border p-4 backdrop-blur-[14px] transition-all duration-500 ${isNight ? 'border-white/20 bg-slate-900/60 shadow-[inset_0_1px_0_#ffffff20,0_20px_50px_#02061766]' : 'border-white/70 bg-white/65 shadow-[inset_0_1px_0_#ffffff99,0_20px_50px_#0f172a38]'} ${tutorialState === 'closing' ? 'scale-90 opacity-0 translate-y-8' : 'tutorial-enter'}`}>
            <div className="flex justify-between items-center mb-3">
              <h2 className={`text-xl font-black font-noto flex items-center gap-2 ${isNight ? 'text-white!' : 'text-black!'}`}><Info size={24} /> 튜토리얼을 확인하세요!</h2>
              <button onClick={handleCloseTutorial} className={`p-2 rounded-full transition-colors ${isNight ? 'bg-white/10 hover:bg-white/20 text-white/70' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}><X size={18} /></button>
            </div>
            <div className={`space-y-3 text-left text-sm leading-relaxed font-noto ${isNight ? 'text-slate-300' : 'text-slate-700'}`}>
              <div className="flex items-start gap-3"><div className={`p-2 rounded-xl shrink-0 shadow-sm ${isNight ? 'bg-amber-400/20 text-amber-400' : 'bg-amber-100 text-amber-600'}`}><Moon size={20} /></div><div><strong className={`mb-1 block text-base font-semibold leading-tight ${isNight ? 'text-white' : 'text-slate-900'}`}>낮/밤 테마 변경</strong> 왼쪽 위 토글을 눌러보세요. 밤이 되면 램프에 예쁜 불이 들어와요!</div></div>
              <div className="flex items-start gap-3"><div className={`p-2 rounded-xl shrink-0 shadow-sm ${isNight ? 'bg-rose-400/20 text-rose-400' : 'bg-rose-100 text-rose-600'}`}><Hammer size={20} /></div><div><strong className={`mb-1 block text-base font-semibold leading-tight ${isNight ? 'text-white' : 'text-slate-900'}`}>편집 & 가구 배치</strong> <span className="pc-controls">아래 망치 버튼</span><span className="mobile-hint">하단 꾸미기 버튼</span>을 눌러 편집 모드를 켜고, 룸을 증축하거나 다양한 가구를 배치하세요.</div></div>
              <div className="flex items-start gap-3"><div className={`p-2 rounded-xl shrink-0 shadow-sm ${isNight ? 'bg-indigo-400/20 text-indigo-400' : 'bg-indigo-100 text-indigo-600'}`}><Palette size={20} /></div><div><strong className={`mb-1 block text-base font-semibold leading-tight ${isNight ? 'text-white' : 'text-slate-900'}`}>컬러 & 방향 전환</strong> 가구를 놓기 전, 오른쪽 패널에서 색상과 바꿀 수 있어요.</div></div>
              <div className="flex items-start gap-3"><div className={`p-2 rounded-xl shrink-0 shadow-sm ${isNight ? 'bg-emerald-400/20 text-emerald-400' : 'bg-emerald-100 text-emerald-600'}`}><Briefcase size={20} /></div><div><strong className={`mb-1 block text-base font-semibold leading-tight ${isNight ? 'text-white' : 'text-slate-900'}`}>가구값 벌기 (파트타임)</strong> 서류가방 아이콘을 눌러 미니게임을 하고 크레딧을 버세요!</div></div>
            </div>
            <label className={`mt-4 flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold font-noto transition-colors ${isNight ? 'bg-white/5 text-slate-200' : 'bg-slate-50 text-slate-700'}`}>
              <input
                type="checkbox"
                checked={dontShowTutorialForWeek}
                onChange={(e) => setDontShowTutorialForWeek(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-indigo-500"
              />
              <span>7일간 보지 않기</span>
            </label>
            <button onClick={handleCloseTutorial} className={`mt-2 w-full px-4 py-2.5 text-left text-white font-bold rounded-xl transition-all shadow-lg font-noto tracking-wide active:scale-95 ${isNight ? 'bg-indigo-500 hover:bg-indigo-400 shadow-indigo-500/30' : 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/30'}`}>확인했어요!</button>
          </div>
        </div>
      )}

      {/* 무린이 말풍선 */}
      {murinChat && !isEditMode && gameState === 'playing' && (
        <div ref={murinBubbleRef} className="pointer-events-none invisible absolute top-0 left-0 z-50 w-max max-w-[min(20rem,calc(100vw-2rem))]">
          <div className={`rounded-2xl border px-5 py-2 backdrop-blur-[8px] animate-in zoom-in duration-300 ${isNight ? 'border-indigo-100/40 bg-indigo-950/30 text-white [text-shadow:0_1px_3px_#0f172a] shadow-[inset_0_1px_0_#ffffff30,0_4px_12px_#0f172a25]' : 'border-white/70 bg-white/25 text-slate-900 shadow-[inset_0_1px_0_#ffffff80,0_4px_12px_#3341551a]'}`}>
            <p className="whitespace-pre-wrap font-noto text-xs font-bold">{murinChat}</p>
          </div>
        </div>
      )}

      {/* 인게임 UI */}
      {gameState === 'playing' && (
        <div className="absolute inset-0 z-40 pointer-events-none max-w-[1280px] mx-auto">
            
            {previewPos && !activeFurniture && (
                <div className="edit-actions absolute top-1/2 -translate-y-1/2 right-4 sm:right-6 z-[60] pointer-events-auto" onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()}>
                    <div className={`w-[220px] rounded-2xl border p-4 shadow-2xl backdrop-blur-xl animate-in slide-in-from-right-4 ${isNight ? 'bg-slate-900/90 border-indigo-400/30 text-white' : 'bg-white/95 border-indigo-200 text-slate-800'}`}>
                        <div className="mb-3 flex items-center gap-2">
                            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${isNight ? 'bg-indigo-500/20 text-indigo-300' : 'bg-indigo-100 text-indigo-600'}`}><AppWindow size={18} /></div>
                            <div className="flex min-h-9 items-center">
                                <p className="font-noto text-[13px] font-black leading-snug">방을 배치할까요?</p>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2">
                            <button type="button" aria-label="방 배치 취소" onClick={cancelRoomPlacement} className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors active:scale-95 ${isNight ? 'bg-white/10 text-slate-200 hover:bg-white/20' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}><X size={18} /></button>
                            <button type="button" aria-label="방 배치 확정" onClick={confirmRoomPlacement} className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/25 transition-colors hover:bg-indigo-400 active:scale-95"><Check size={19} /></button>
                        </div>
                    </div>
                </div>
            )}
            {/* 가구 편집 메뉴 */}
            {activeFurniture && (
                <div className="edit-actions absolute top-1/2 -translate-y-1/2 right-4 sm:right-6 z-[60] flex flex-col items-end gap-2 pointer-events-none" onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()}>
                    <div className={`pointer-events-auto transition-all duration-300 origin-bottom-right ${isColorPickerOpen ? 'scale-100 opacity-100 mb-2' : 'scale-50 opacity-0 h-0 overflow-hidden mb-0'}`}>
                        <div className={`grid grid-cols-6 gap-2 p-3 backdrop-blur-xl rounded-2xl border shadow-2xl place-items-center w-[200px] sm:w-[240px] ${isNight ? 'bg-slate-900/90 border-white/20' : 'bg-white/90 border-slate-200'}`}>
                            {VIVID_PASTELS.map(c => ( <button key={c} onClick={() => setActiveColor(c)} className={`w-6 h-6 rounded-full flex-shrink-0 border-[2px] transition-all shadow-inner ${activeColor === c ? 'border-white scale-125 shadow-lg' : 'border-transparent opacity-50 hover:opacity-100'}`} style={{ backgroundColor: c }} /> ))}
                        </div>
                    </div>
                    <div className="flex gap-2 items-center">
                    <button onClick={() => setIsColorPickerOpen(!isColorPickerOpen)} className={`pointer-events-auto w-10 h-10 rounded-full flex items-center justify-center shadow-2xl transition-all border-2 ${isColorPickerOpen ? 'bg-indigo-500 border-indigo-400 text-white' : (isNight ? 'bg-slate-800/90 backdrop-blur-md border-white/20 text-white/80 hover:bg-slate-700' : 'bg-white/90 backdrop-blur-md border-slate-200 text-slate-600 hover:bg-slate-50')}`}><Palette size={18} /></button>
                    <div className={`backdrop-blur-xl p-1 rounded-full shadow-2xl flex items-center gap-1 border pointer-events-auto animate-in slide-in-from-right-4 ${isNight ? 'bg-indigo-900/90 border-indigo-400/30' : 'bg-white/90 border-indigo-200'}`}>
                        <button onClick={cancelPlacement} className={`w-10 h-10 flex justify-center items-center rounded-full transition-colors active:scale-90 ${isNight ? 'bg-white/10 text-white/80 hover:bg-slate-500 hover:text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-800'}`}><X size={18}/></button>
                        {relocatingData && ( <button onClick={deleteFurniture} className={`w-10 h-10 flex justify-center items-center rounded-full transition-colors active:scale-90 ${isNight ? 'bg-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white' : 'bg-rose-100 text-rose-500 hover:bg-rose-500 hover:text-white'}`}><Trash2 size={18}/></button> )}
                        <button onClick={() => { let isWall = false; let isStair = false; FURNITURE_CATEGORIES.forEach(c => c.items.forEach(i => { if(i.id === activeFurniture) { isWall = i.isWallMount; isStair = i.isStair; } })); if(isWall) { showNotification("벽걸이/창문은 회전할 수 없어요!"); return; } if(isStair) { showNotification("계단은 벽면에 맞춰 자동 회전돼요!"); return; } stateRef.current.activeRotation += Math.PI/2; setRotationTrigger(t=>t+1); }} className={`w-10 h-10 flex justify-center items-center rounded-full transition-colors active:scale-90 ${isNight ? 'bg-white/10 text-white/80 hover:bg-indigo-500 hover:text-white' : 'bg-slate-100 text-slate-600 hover:bg-indigo-500 hover:text-white'}`}><RotateCw size={18}/></button>
                        <button onClick={confirmPlacement} className={`w-10 h-10 flex justify-center items-center rounded-full text-white shadow-lg transition-all active:scale-90 ${isCollision ? 'bg-rose-500/50 opacity-50' : 'bg-emerald-500 hover:bg-emerald-400'}`}><Check size={20}/></button>
                    </div>
                    </div>
                </div>
            )}
            {/* 크레딧 */}
            <div className="house-account absolute right-4 top-4 z-40 flex flex-col items-stretch gap-3 sm:right-7 sm:top-7">
              {userName && (
                <button
                  type="button"
                  onClick={handleAccountBadgeClick}
                  className="pointer-events-auto select-none rounded-full border border-white/20 bg-white/10 px-4 py-2 shadow-lg backdrop-blur-md transition-all hover:bg-white/20 active:scale-95"
                >
                  <span className="font-noto text-sm font-bold tracking-wide text-white/90">{userName}님의 방 🏡</span>
                </button>
              )}
                <div className={`house-coins flex h-[52px] items-center justify-between gap-3 px-2 pr-4 ${bgColor} backdrop-blur-2xl rounded-full border ${borderColor} shadow-2xl box-border ${transitionClass}`}>
                <div className="w-10 h-10 rounded-full bg-amber-400 flex items-center justify-center shadow-lg shadow-amber-400/20 shrink-0"><Coins size={20} className="text-amber-900" /></div>
                <div className="flex flex-col justify-center">
                    <span className="text-[8px] font-bold text-slate-400 uppercase tracking-widest leading-none mb-0.5 mt-0.5 font-noto">Total Credits</span>
                    <span className={`text-base font-black ${textColor} leading-none tabular-nums ${transitionClass}`}>{credits.toLocaleString()}</span>
                </div>
                </div>
            </div>
            {/* 컬러 바 */}
            <div className={`house-palette absolute left-0 right-0 z-30 flex justify-center pointer-events-none px-6 transition-all ${userName ? 'top-[146px]' : 'top-[92px]'}`} onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()}>
                <div className={`transition-all duration-500 max-w-full sm:max-w-[450px] ${isEditMode && !previewPos ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-10 pointer-events-none'}`}>
                    <div ref={colorScroll.ref} {...colorScroll.props} className={`flex gap-3 p-4 ${bgColor} backdrop-blur-3xl rounded-[2.5rem] border ${borderColor} ${isEditMode && !previewPos ? 'pointer-events-auto' : 'pointer-events-none'} shadow-2xl overflow-x-auto flex-nowrap no-scrollbar touch-pan-x ${transitionClass}`}>
                    {ROOM_COLORS.map(c => ( <button key={c} onClick={(e) => colorScroll.handleChildClick(e, () => { setRooms(prevRooms => prevRooms.map((r, i) => i === selectedRoomIndex ? { ...r, color: c } : r)); })} className={`h-8 w-8 shrink-0 rounded-full border-2 transition-all ${rooms[selectedRoomIndex]?.color === c ? 'border-indigo-500 scale-110 shadow-md' : 'border-transparent opacity-60 hover:opacity-100'}`} style={{ backgroundColor: c }} /> ))}
                    </div>
                </div>
            </div>

            <MobileControls gameRef={stateRef} night={isNight} edit={isEditMode} toggleEdit={toggleEditMode}
              play={() => setGameState('game_selection')} account={handleAccountBadgeClick} />
            <div className="pc-controls absolute left-6 z-50 pointer-events-auto flex items-end gap-3 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]" 
                style={{ transform: `translateY(-${isEditMode ? (previewPos ? 80 : isFurnitureMenuOpen ? 240 : 80) : 24}px)`, bottom: 0 }}
                onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()}>
                <button onClick={toggleEditMode} className={`group relative flex items-center justify-center w-12 h-12 rounded-full transition-all duration-300 shadow-2xl border-2 ${isEditMode ? 'bg-rose-500 border-white text-white scale-110' : `${bgColor} border ${borderColor} ${isNight ? 'text-indigo-400' : 'text-indigo-500'} backdrop-blur-xl hover:bg-indigo-500 hover:text-white ${transitionClass}`}`}>
                    {isEditMode ? <Eye size={24}/> : <Hammer size={24}/>}
                </button>
                
                {!isEditMode && ( 
                    <>
                        <button onClick={() => setIsJoystickVisible(!isJoystickVisible)} className={`w-12 h-12 rounded-full flex items-center justify-center shadow-2xl transition-all border-2 ${isJoystickVisible ? 'bg-indigo-600 border-white text-white rotate-90' : (isNight ? 'bg-white/20 border-white/30 text-indigo-300 backdrop-blur-md hover:bg-white/30' : 'bg-white/80 border-slate-200 text-indigo-500 backdrop-blur-md hover:bg-slate-50')}`}>
                            <Gamepad2 size={20} />
                        </button>
                        
                        <button onClick={() => setGameState('game_selection')} className={`w-12 h-12 rounded-full flex items-center justify-center shadow-2xl transition-all border-2 bg-amber-400 border-white text-amber-900 hover:bg-amber-300 hover:-translate-y-1`}>
                            <Briefcase size={20} />
                        </button>
                    </>
                )}
            </div>

            <div className={`house-sheet absolute bottom-0 left-0 w-full z-40 pointer-events-none flex flex-col justify-end transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${isEditMode && !previewPos ? 'translate-y-0' : 'translate-y-full'}`} onPointerDown={e => e.stopPropagation()} onPointerMove={e => e.stopPropagation()}>
                <div className={`w-full ${bgColor} backdrop-blur-2xl border-t ${borderColor} shadow-[0_-20px_40px_-15px_rgba(0,0,0,0.3)] ${isEditMode && !previewPos ? 'pointer-events-auto' : 'pointer-events-none'} flex flex-col ${transitionClass}`}>
                {isFurnitureMenuOpen ? ( <div className="w-full flex justify-center py-2 cursor-pointer" onClick={() => setIsFurnitureMenuOpen(false)}><div className={`w-12 h-1.5 rounded-full ${isNight ? 'bg-slate-400/30' : 'bg-slate-300'}`} /></div> ) : ( <div className="flex justify-between items-center px-6 py-4 cursor-pointer" onClick={() => setIsFurnitureMenuOpen(true)}><div className="flex items-center gap-3"><div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400"><Hammer size={20} /></div><span className={`font-bold font-noto ${isNight ? 'text-slate-400' : 'text-slate-600'}`}>가구 배치</span></div><ChevronUp size={20} className={isNight ? 'text-slate-400' : 'text-slate-500'} /></div> )}
                <div className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${isFurnitureMenuOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                    <div className="overflow-hidden">
                    <div className={`flex flex-col h-[200px] ${isNight ? 'bg-slate-800/50' : 'bg-slate-50/90'}`}>
                        {/* Category Nav */}
                        <div ref={categoryScroll.ref} {...categoryScroll.props} className={`flex gap-2 px-4 py-3 overflow-x-auto no-scrollbar border-b touch-pan-x ${isNight ? 'border-slate-700/50' : 'border-slate-200'}`}>
                            {FURNITURE_CATEGORIES.map(cat => (
                                <button key={cat.id} onClick={(e) => categoryScroll.handleChildClick(e, () => setSelectedCategory(selectedCategory === cat.id ? null : cat.id))} className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full whitespace-nowrap transition-all shadow-sm ${selectedCategory === cat.id ? 'bg-indigo-500 text-white font-bold' : (isNight ? 'bg-slate-700/50 hover:bg-slate-600 text-slate-300 border border-slate-600/50' : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200')}`}>
                                    <cat.icon size={15} /> <span className="font-noto text-[13px]">{cat.label}</span>
                                </button>
                            ))}
                        </div>
                        
                        {/* Furniture List */}
                        <div ref={furnitureHorizontalScroll.ref} {...furnitureHorizontalScroll.props} className="flex gap-3 px-4 pt-3 pb-5 overflow-x-auto no-scrollbar items-center touch-pan-x flex-1">
                            {visibleFurnitureList.map(item => (
                                <div key={item.id} className="flex flex-col items-center gap-1.5 shrink-0 group" onClick={(e) => furnitureHorizontalScroll.handleChildClick(e, () => { setActiveFurniture(item.id); setIsFurnitureMenuOpen(true); stateRef.current.activeRotation = 0; })}>
                                    <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center transition-all border-2 cursor-pointer shadow-md overflow-hidden relative ${activeFurniture === item.id ? 'border-indigo-400 bg-indigo-500/20 shadow-[0_0_15px_rgba(99,102,241,0.3)]' : (isNight ? 'bg-slate-800/80 border-transparent hover:border-slate-500 hover:bg-slate-700' : 'bg-white border-transparent hover:border-slate-300 hover:bg-slate-50')}`}>
                                        <div className={`absolute top-1 right-1 text-[8px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-md font-noto ${isNight ? 'text-slate-400 bg-slate-900/80' : 'text-slate-500 bg-slate-100/80'}`}>-{COST_FURNITURE}</div>
                                        <FurniturePreviewItem item={item} isActive={activeFurniture === item.id} />
                                    </div>
                                    <span className={`text-[10px] sm:text-[11px] whitespace-nowrap font-noto transition-colors ${activeFurniture === item.id ? 'text-indigo-500 font-bold' : (isNight ? 'text-slate-400 group-hover:text-slate-300' : 'text-slate-600 group-hover:text-slate-900')}`}>{item.label}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                    </div>
                </div>
                </div>
            </div>

            {/* 온스크린 조이스틱 (컨트롤러 방향키) */}
            {isJoystickVisible && !isEditMode && gameState === 'playing' && (
                <div className="pc-controls absolute bottom-32 left-6 z-[45] pointer-events-auto animate-in slide-in-from-bottom-4 touch-none"
                     onPointerDown={(e) => { e.stopPropagation(); onJoystickDragStart(e); }} 
                     style={{ transform: `translate(${joystickOffset.x}px, ${joystickOffset.y}px)` }}>
                    <div className={`p-3 rounded-3xl backdrop-blur-md border shadow-2xl ${isNight ? 'bg-slate-800/80 border-slate-700' : 'bg-white/80 border-slate-200'}`}>
                        <div className="grid grid-cols-3 gap-1.5">
                            <div />
                            <button onPointerDown={(e) => { e.stopPropagation(); handleDirDown(e, 'w'); }} onPointerUp={(e) => handleDirUp(e, 'w')} onPointerLeave={(e) => handleDirUp(e, 'w')} className={`w-12 h-12 rounded-xl flex items-center justify-center active:scale-95 transition-transform shadow-sm ${isNight ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}><ArrowUp size={24} /></button>
                            <div />
                            <button onPointerDown={(e) => { e.stopPropagation(); handleDirDown(e, 'a'); }} onPointerUp={(e) => handleDirUp(e, 'a')} onPointerLeave={(e) => handleDirUp(e, 'a')} className={`w-12 h-12 rounded-xl flex items-center justify-center active:scale-95 transition-transform shadow-sm ${isNight ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}><ArrowLeft size={24} /></button>
                            <button onPointerDown={(e) => { e.stopPropagation(); handleDirDown(e, 's'); }} onPointerUp={(e) => handleDirUp(e, 's')} onPointerLeave={(e) => handleDirUp(e, 's')} className={`w-12 h-12 rounded-xl flex items-center justify-center active:scale-95 transition-transform shadow-sm ${isNight ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}><ArrowDown size={24} /></button>
                            <button onPointerDown={(e) => { e.stopPropagation(); handleDirDown(e, 'd'); }} onPointerUp={(e) => handleDirUp(e, 'd')} onPointerLeave={(e) => handleDirUp(e, 'd')} className={`w-12 h-12 rounded-xl flex items-center justify-center active:scale-95 transition-transform shadow-sm ${isNight ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}><ArrowRight size={24} /></button>
                        </div>
                    </div>
                </div>
            )}
          </div>
        )}

        {/* Error Message Notification */}
        {errorMessage && (
            <div className="absolute top-24 left-1/2 -translate-x-1/2 z-[300] bg-rose-500/90 text-white px-6 py-3 rounded-full font-bold shadow-2xl backdrop-blur-md animate-in slide-in-from-top-4 fade-in duration-300 font-noto flex items-center gap-2 border border-rose-400/50">
                <Info size={18} /> {errorMessage}
            </div>
        )}
    </div>
  );
};

export default App;
function MobileControls({ gameRef, edit, toggleEdit, play, account, night }) {
  const [pad, setPad] = useState(true);
  useEffect(() => {
    const release = () => {
      for (const key of 'wasd') gameRef.current.keysPressed[key] = false;
    };
    window.addEventListener('blur', release);
    return () => { release(); window.removeEventListener('blur', release); };
  }, [gameRef, pad, edit]);
  return <div className="mobile-controls" data-night={night}>
    {!edit && pad && <>
      <div className="move-pad">
        {[[ 'w', ArrowUp, '위'], ['a', ArrowLeft, '왼쪽'], ['s', ArrowDown, '아래'], ['d', ArrowRight, '오른쪽']].map(([key, Icon, label]) =>
          <button key={key} aria-label={label + ' 이동'}
            onPointerDown={e => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              gameRef.current.keysPressed[key] = true;
            }}
            onLostPointerCapture={() => { gameRef.current.keysPressed[key] = false; }}>
            <Icon size={21}/>
          </button>)}
      </div>
      <button className="jump-key" aria-label="점프" onPointerDown={() => jump(gameRef.current)}
        onClick={e => { if (!e.detail) jump(gameRef.current); }}><ArrowUp size={24}/>점프</button>
    </>}
    <nav aria-label="게임 메뉴" className="game-dock">
      {edit ? <button onClick={toggleEdit}><Check size={20}/>편집 완료</button> : <>
        <button onClick={() => { gameRef.current.targetRotation = 0; gameRef.current.targetZoom = 1.2; }}><RotateCcw size={19}/>시점</button>
        <button onClick={toggleEdit}><Armchair size={20}/>꾸미기</button>
        <button onClick={play}><Briefcase size={19}/>게임</button>
        <button aria-pressed={pad} onClick={() => setPad(!pad)}><Gamepad2 size={21}/>조작</button>
        <button onClick={account}><UserRound size={19}/>계정</button>
      </>}
    </nav>
  </div>;
}

function jump(game) {
  if (!game.isEditMode && !game.isMovingThroughDoor && game.isMurinSpawned && game.murinJumpStartedAt === null) {
    game.murinJumpStartedAt = performance.now();
    game.murinJumpCelebration = false;
  }
}

