export const ROOM_SIZE = 12;
export const GRID_COUNT = 24;
export const CELL_SIZE = ROOM_SIZE / GRID_COUNT;
export const WALL_THICKNESS = 0.5;

export const COST_ROOM = 100;
export const COST_FURNITURE = 10;

export const ROOM_COLORS = [
  '#ffffff',
  '#F0FDF4',
  '#FEF2F2',
  '#FFFBEB',
  '#F0F9FF',
  '#F5F3FF',
  '#ffbe98',
  '#6667ab',
  '#ff6f61',
  '#0f4c81',
  '#009473',
  '#f7cac9',
  '#475569',
  '#1e293b',
  '#334155',
  '#27272a',
  '#18181b',
  '#000000',
];

export const VIVID_PASTELS = [
  '#cbd5e1',
  '#94a3b8',
  '#fecdd3',
  '#fbcfe8',
  '#fde047',
  '#fcd34d',
  '#bbf7d0',
  '#86efac',
  '#99f6e4',
  '#a5f3fc',
  '#bae6fd',
  '#93c5fd',
  '#e9d5ff',
  '#d8b4fe',
  '#d6d3d1',
  '#a8a29e',
  '#fca5a5',
  '#fdba74',
];

export const MURIN_QUOTES = [
  '앗 간지러워요! 😆',
  '바깥 구경하기 딱 좋은 창문이네요! ✨',
  '조명이 너무 따뜻해요! 💡',
  '사뿐사뿐! 🎵',
  '우와! 밖이 엄청 잘 보여요! 🖼️',
];

export const H_OFFSET = ROOM_SIZE + WALL_THICKNESS;
export const V_OFFSET = ROOM_SIZE;
export const MURIN_SIZE = 3;
export const ISO_ANGLE = Math.atan(1 / Math.sqrt(2));
export const MOVEMENT_SPEED = 0.11;
export const MOVEMENT_LERP = 0.1;

export const VALID_COLOR = 0x4ade80;
export const INVALID_COLOR = 0xff4444;

export const MATCH3_SIZE = 7;
export const MATCH3_TYPES = ['🍎', '🍊', '🍇', '🍉', '⭐', '💎'];
export const GAME_TIME = 60;
