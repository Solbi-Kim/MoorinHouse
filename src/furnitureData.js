export const BASE_BEDS = [
  { id: 'bed_1', label: '싱글 베드', gridSize: [8, 14] },
  { id: 'bed_2', label: '화이트 트윈', gridSize: [12, 14] },
  { id: 'bed_3', label: '킹 베드', gridSize: [16, 16] },
];

export const BASE_SOFAS = [
  { id: 'sofa_1', label: '2인용 소파', gridSize: [12, 6] },
  { id: 'sofa_2', label: '1인용 체어', gridSize: [8, 8] },
  { id: 'sofa_3', label: 'L자 소파', gridSize: [14, 14] },
];

export const BASE_CHAIRS = [
  { id: 'chair_1', label: '흔들의자', gridSize: [5, 6] },
  { id: 'chair_2', label: '식탁의자', gridSize: [4, 4] },
  { id: 'chair_3', label: '컴퓨터 의자', gridSize: [5, 5] },
];

export const BASE_DESKS = [
  { id: 'desk_1', label: '나무 책상', gridSize: [12, 8] },
  { id: 'desk_2', label: '게이밍 데스크', gridSize: [18, 8] },
  { id: 'desk_3', label: '원형 식탁', gridSize: [12, 12] },
];

export const BASE_WINDOWS = [
  { id: 'win_1', label: '와이드 슬라이드', gridSize: [12, 8], isWallMount: true, isWindow: true },
  { id: 'win_2', label: '초대형 파노라마', gridSize: [22, 10], isWallMount: true, isWindow: true },
  { id: 'win_3', label: '대형 격자창', gridSize: [14, 14], isWallMount: true, isWindow: true },
];

export const BASE_DOORS = [
  { id: 'door_1', label: '원목 패널문', gridSize: [8, 10], isWallMount: true, isDoor: true },
  { id: 'door_2', label: '모던 유리문', gridSize: [8, 10], isWallMount: true, isDoor: true },
  { id: 'door_3', label: '아치형 문', gridSize: [8, 10], isWallMount: true, isDoor: true },
];

export const BASE_ELECTRONICS = [
  { id: 'elec_1', label: '브라운관 TV', gridSize: [6, 6], isAccessory: true },
  { id: 'elec_2', label: '벽걸이 패널', gridSize: [10, 2], isWallMount: true },
  { id: 'elec_3', label: '데스크탑 PC', gridSize: [6, 4], isAccessory: true },
];

export const BASE_FRAMES = [
  { id: 'frame_1', label: '풍경화 액자', gridSize: [6, 4], isWallMount: true },
  { id: 'frame_2', label: '추상화 액자', gridSize: [5, 6], isWallMount: true },
  { id: 'frame_3', label: '무린 포스터', gridSize: [5, 5], isWallMount: true },
];

export const BASE_PLANTS = [
  { id: 'plant_1', label: '몬스테라', gridSize: [6, 6] },
  { id: 'plant_2', label: '산세베리아', gridSize: [4, 4], isAccessory: true },
  { id: 'plant_3', label: '해바라기', gridSize: [8, 8] },
];

export const BASE_STAIRS = [
  { id: 'stair_1', label: '벽걸이 사다리', gridSize: [4, 4], isStair: true, isWallMount: true, modelUrl: `${import.meta.env.BASE_URL}models/stairs/stair_1.glb` },
  { id: 'stair_2', label: '모던 계단', gridSize: [5, 24], isStair: true, modelUrl: `${import.meta.env.BASE_URL}models/stairs/stair_2.glb` },
  { id: 'stair_3', label: '선반 계단', gridSize: [10, 22], isStair: true, modelUrl: `${import.meta.env.BASE_URL}models/stairs/stair_3.glb` },
];

export const BASE_LAMPS = [
  { id: 'lamp_1', label: '플로어 램프', gridSize: [6, 6] },
  { id: 'lamp_2', label: '테이블 램프', gridSize: [4, 4], isAccessory: true },
  { id: 'lamp_3', label: '박스 조명', gridSize: [4, 4] },
  { id: 'lamp_4', label: '벽걸이 램프', gridSize: [4, 4], isWallMount: true },
  { id: 'lamp_5', label: '바닥 매립 조명', gridSize: [8, 2], isFloorLight: true },
];
