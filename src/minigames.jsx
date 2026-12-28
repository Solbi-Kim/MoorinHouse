import { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  Clock,
  Move,
  Package,
  RotateCcw,
  RotateCw,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import { GAME_TIME, MATCH3_SIZE, MATCH3_TYPES } from './gameConfig';

// --- [미니게임 1: 매치3 컴포넌트] ---
const MATCH3_SCORE_PER_TILE = 10;
const getMatch3Credits = (score) => Math.floor(score / 10) * 5;
const MATCH3_SWAP_DELAY = 180;
const MATCH3_CLEAR_DELAY = 220;
const MATCH3_DROP_DELAY = 220;
const MATCH3_DRAG_THRESHOLD = 28;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const createEmptyMatchMask = () => Array.from({ length: MATCH3_SIZE }, () => Array(MATCH3_SIZE).fill(false));
const cloneMatch3Board = (board) => board.map((row) => [...row]);
const getRandomMatch3Type = () => MATCH3_TYPES[Math.floor(Math.random() * MATCH3_TYPES.length)];

const findMatch3Cells = (board) => {
    const matched = createEmptyMatchMask();
    let count = 0;

    const markCell = (r, c) => {
        if (!matched[r][c]) {
            matched[r][c] = true;
            count += 1;
        }
    };

    for (let r = 0; r < MATCH3_SIZE; r++) {
        let c = 0;
        while (c < MATCH3_SIZE) {
            const tile = board[r][c];
            if (!tile) {
                c += 1;
                continue;
            }

            let end = c + 1;
            while (end < MATCH3_SIZE && board[r][end] === tile) end += 1;
            if (end - c >= 3) {
                for (let matchC = c; matchC < end; matchC++) markCell(r, matchC);
            }
            c = end;
        }
    }

    for (let c = 0; c < MATCH3_SIZE; c++) {
        let r = 0;
        while (r < MATCH3_SIZE) {
            const tile = board[r][c];
            if (!tile) {
                r += 1;
                continue;
            }

            let end = r + 1;
            while (end < MATCH3_SIZE && board[end][c] === tile) end += 1;
            if (end - r >= 3) {
                for (let matchR = r; matchR < end; matchR++) markCell(matchR, c);
            }
            r = end;
        }
    }

    return { hasMatch: count > 0, matched, count };
};

const areAdjacentMatch3Cells = (r1, c1, r2, c2) => Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1;

const swapMatch3Cells = (board, r1, c1, r2, c2) => {
    const nextBoard = cloneMatch3Board(board);
    const temp = nextBoard[r1][c1];
    nextBoard[r1][c1] = nextBoard[r2][c2];
    nextBoard[r2][c2] = temp;
    return nextBoard;
};

const hasMatch3Move = (board) => {
    for (let r = 0; r < MATCH3_SIZE; r++) {
        for (let c = 0; c < MATCH3_SIZE; c++) {
            if (c + 1 < MATCH3_SIZE && findMatch3Cells(swapMatch3Cells(board, r, c, r, c + 1)).hasMatch) return true;
            if (r + 1 < MATCH3_SIZE && findMatch3Cells(swapMatch3Cells(board, r, c, r + 1, c)).hasMatch) return true;
        }
    }
    return false;
};

const generateMatch3Board = () => {
    let attempts = 0;

    while (attempts < 80) {
        const newBoard = [];
        for (let r = 0; r < MATCH3_SIZE; r++) {
            const row = [];
            for (let c = 0; c < MATCH3_SIZE; c++) {
                let type;
                do {
                    type = getRandomMatch3Type();
                } while (
                    (c >= 2 && row[c - 1] === type && row[c - 2] === type) ||
                    (r >= 2 && newBoard[r - 1][c] === type && newBoard[r - 2][c] === type)
                );
                row.push(type);
            }
            newBoard.push(row);
        }

        if (hasMatch3Move(newBoard)) return newBoard;
        attempts += 1;
    }

    return Array.from({ length: MATCH3_SIZE }, () => Array.from({ length: MATCH3_SIZE }, getRandomMatch3Type));
};

const clearMatch3Cells = (board, matched) => board.map((row, r) => row.map((tile, c) => (matched[r][c] ? null : tile)));

const dropMatch3Cells = (board) => {
    const nextBoard = Array.from({ length: MATCH3_SIZE }, () => Array(MATCH3_SIZE).fill(null));

    for (let c = 0; c < MATCH3_SIZE; c++) {
        const columnTiles = [];
        for (let r = MATCH3_SIZE - 1; r >= 0; r--) {
            if (board[r][c]) columnTiles.push(board[r][c]);
        }

        for (let r = MATCH3_SIZE - 1; r >= 0; r--) {
            nextBoard[r][c] = columnTiles[MATCH3_SIZE - 1 - r] || getRandomMatch3Type();
        }
    }

    return nextBoard;
};

const Match3Game = ({ onComplete }) => {
    const [board, setBoard] = useState(() => generateMatch3Board());
    const [matchedCells, setMatchedCells] = useState(() => createEmptyMatchMask());
    const [selected, setSelected] = useState(null);
    const [score, setScore] = useState(0);
    const [timeLeft, setTimeLeft] = useState(GAME_TIME);
    const [isResolving, setIsResolving] = useState(false);
    const [isGameOver, setIsGameOver] = useState(false);
    const [swapAnim, setSwapAnim] = useState(null);
    const boardRef = useRef(board);
    const scoreRef = useRef(0);
    const dragStartPos = useRef(null);
    const backgroundFruits = useRef(
        Array.from({ length: 24 }, (_, i) => ({
            id: i,
            fruit: MATCH3_TYPES[Math.floor(Math.random() * MATCH3_TYPES.length)],
            left: Math.random() * 100,
            top: Math.random() * 100,
            rotate: Math.random() * 360,
        }))
    ).current;

    const commitBoard = useCallback((nextBoard) => {
        const clonedBoard = cloneMatch3Board(nextBoard);
        boardRef.current = clonedBoard;
        setBoard(clonedBoard);
    }, []);

    const addScore = useCallback((points) => {
        scoreRef.current += points;
        setScore(scoreRef.current);
    }, []);

    useEffect(() => {
        if (isGameOver) return undefined;

        const timer = setInterval(() => {
            setTimeLeft((currentTime) => {
                if (currentTime <= 1) {
                    setIsGameOver(true);
                    setIsResolving(false);
                    setSelected(null);
                    setSwapAnim(null);
                    dragStartPos.current = null;
                    return 0;
                }
                return currentTime - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [isGameOver]);

    const resolveBoard = useCallback(async (startBoard) => {
        setIsResolving(true);
        let currentBoard = cloneMatch3Board(startBoard);
        let combo = 1;

        while (true) {
            const matchResult = findMatch3Cells(currentBoard);
            if (!matchResult.hasMatch) break;

            setMatchedCells(matchResult.matched);
            addScore(matchResult.count * MATCH3_SCORE_PER_TILE * combo);
            await delay(MATCH3_CLEAR_DELAY);

            currentBoard = clearMatch3Cells(currentBoard, matchResult.matched);
            commitBoard(currentBoard);
            await delay(MATCH3_DROP_DELAY);

            currentBoard = dropMatch3Cells(currentBoard);
            commitBoard(currentBoard);
            setMatchedCells(createEmptyMatchMask());
            await delay(MATCH3_DROP_DELAY);
            combo += 1;
        }

        if (!hasMatch3Move(currentBoard)) {
            currentBoard = generateMatch3Board();
            commitBoard(currentBoard);
        }

        setMatchedCells(createEmptyMatchMask());
        setIsResolving(false);
    }, [addScore, commitBoard]);

    const handleSwapAttempt = useCallback(async (r1, c1, r2, c2) => {
        if (isResolving || isGameOver || !areAdjacentMatch3Cells(r1, c1, r2, c2)) return;

        const currentBoard = cloneMatch3Board(boardRef.current);
        setIsResolving(true);
        setSelected(null);
        setSwapAnim({ r1, c1, r2, c2 });
        await delay(MATCH3_SWAP_DELAY);

        const swappedBoard = swapMatch3Cells(currentBoard, r1, c1, r2, c2);
        commitBoard(swappedBoard);
        setSwapAnim(null);

        if (findMatch3Cells(swappedBoard).hasMatch) {
            await resolveBoard(swappedBoard);
            return;
        }

        setSwapAnim({ r1: r2, c1: c2, r2: r1, c2: c1 });
        await delay(MATCH3_SWAP_DELAY);
        commitBoard(currentBoard);
        setSwapAnim(null);
        setIsResolving(false);
    }, [commitBoard, isGameOver, isResolving, resolveBoard]);

    const handleCellTap = (r, c) => {
        if (isResolving || isGameOver) return;

        if (!selected) {
            setSelected({ r, c });
            return;
        }

        if (selected.r === r && selected.c === c) {
            setSelected(null);
            return;
        }

        if (areAdjacentMatch3Cells(selected.r, selected.c, r, c)) {
            handleSwapAttempt(selected.r, selected.c, r, c);
            return;
        }

        setSelected({ r, c });
    };

    const handlePointerDown = (e, r, c) => {
        if (isResolving || isGameOver) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragStartPos.current = { x: e.clientX, y: e.clientY, r, c };
    };

    const handlePointerUp = (e) => {
        if (!dragStartPos.current) return;

        try {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
        } catch {}

        const start = dragStartPos.current;
        dragStartPos.current = null;

        if (isResolving || isGameOver) return;

        const deltaX = e.clientX - start.x;
        const deltaY = e.clientY - start.y;

        if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) >= MATCH3_DRAG_THRESHOLD) {
            let nextR = start.r;
            let nextC = start.c;
            if (Math.abs(deltaX) > Math.abs(deltaY)) nextC += deltaX > 0 ? 1 : -1;
            else nextR += deltaY > 0 ? 1 : -1;

            if (nextR >= 0 && nextR < MATCH3_SIZE && nextC >= 0 && nextC < MATCH3_SIZE) {
                handleSwapAttempt(start.r, start.c, nextR, nextC);
            } else {
                setSelected(null);
            }
            return;
        }

        handleCellTap(start.r, start.c);
    };

    const handlePointerCancel = (e) => {
        try {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
        } catch {}
        dragStartPos.current = null;
    };

    const earnedCredits = getMatch3Credits(score);
    const inputLocked = isResolving || isGameOver;

    return (
        <div className="absolute inset-0 z-[300] bg-slate-900 flex items-center justify-center pointer-events-auto select-none">
            <div className="absolute top-4 left-4 sm:top-8 sm:left-8 z-[350]">
                <button onClick={() => onComplete(getMatch3Credits(scoreRef.current))} className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-rose-500 text-white border border-white/10 hover:border-rose-500 rounded-full font-bold transition-all shadow-lg active:scale-95 font-noto">
                    <X size={18} /> 그만하기
                </button>
            </div>
            <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-20">
                {backgroundFruits.map((fruit) => (
                    <div key={fruit.id} className="absolute text-4xl" style={{ left: fruit.left + '%', top: fruit.top + '%', transform: 'rotate(' + fruit.rotate + 'deg)' }}>{fruit.fruit}</div>
                ))}
            </div>
            {!isGameOver ? (
                <div className="relative z-10 flex flex-col items-center bg-slate-800/80 p-6 sm:p-8 rounded-3xl border border-white/10 shadow-2xl backdrop-blur-xl max-w-[95vw] animate-in zoom-in-95 duration-500 ease-out">
                    <div className="flex justify-between w-full mb-5 text-white font-bebas text-3xl tracking-wider px-2">
                        <div className="flex items-center gap-2 text-indigo-400"><Trophy size={28} /> {score}</div>
                        <div className={['flex items-center gap-2', timeLeft <= 10 ? 'text-rose-500 animate-pulse' : 'text-emerald-400'].join(' ')}><Clock size={28} /> {timeLeft}s</div>
                    </div>
                    <div className="grid gap-1.5 p-2 bg-slate-900 rounded-xl relative touch-none shadow-inner border border-white/5" style={{ gridTemplateColumns: 'repeat(' + MATCH3_SIZE + ', minmax(0, 1fr))' }}>
                        {board.map((row, r) => row.map((cell, c) => {
                            const isSelected = selected?.r === r && selected?.c === c;
                            const isMatched = matchedCells[r]?.[c];
                            const transformParts = [];
                            const style = { touchAction: 'none' };

                            if (swapAnim) {
                                if (swapAnim.r1 === r && swapAnim.c1 === c) {
                                    const dx = swapAnim.c2 - swapAnim.c1;
                                    const dy = swapAnim.r2 - swapAnim.r1;
                                    transformParts.push('translate(calc(' + (dx * 100) + '% + ' + (dx * 0.375) + 'rem), calc(' + (dy * 100) + '% + ' + (dy * 0.375) + 'rem))');
                                    style.zIndex = 10;
                                } else if (swapAnim.r2 === r && swapAnim.c2 === c) {
                                    const dx = swapAnim.c1 - swapAnim.c2;
                                    const dy = swapAnim.r1 - swapAnim.r2;
                                    transformParts.push('translate(calc(' + (dx * 100) + '% + ' + (dx * 0.375) + 'rem), calc(' + (dy * 100) + '% + ' + (dy * 0.375) + 'rem))');
                                    style.zIndex = 10;
                                }
                            }

                            if (!cell || isMatched) {
                                transformParts.push('scale(0.45)');
                                style.opacity = 0;
                            } else if (isSelected) {
                                transformParts.push('scale(1.1)');
                                style.opacity = 1;
                            } else {
                                style.opacity = 1;
                            }

                            if (transformParts.length) style.transform = transformParts.join(' ');

                            return (
                                <button
                                    key={r + '-' + c}
                                    type="button"
                                    aria-label={(cell || '빈 칸') + ' ' + (r + 1) + '행 ' + (c + 1) + '열'}
                                    disabled={inputLocked || !cell}
                                    onPointerDown={(e) => handlePointerDown(e, r, c)}
                                    onPointerUp={handlePointerUp}
                                    onPointerCancel={handlePointerCancel}
                                    draggable={false}
                                    style={style}
                                    className={[
                                        'w-10 h-10 sm:w-14 sm:h-14 md:w-16 md:h-16 flex items-center justify-center text-2xl sm:text-3xl md:text-4xl rounded-xl transition-all duration-200 ease-out select-none touch-none border',
                                        isSelected ? 'bg-white/20 shadow-[0_0_18px_rgba(255,255,255,0.35)] border-white/60' : 'bg-slate-800 hover:bg-slate-700 border-white/5',
                                        isMatched ? 'ring-2 ring-amber-300/80' : '',
                                        inputLocked ? 'cursor-default' : 'cursor-pointer active:scale-95'
                                    ].join(' ')}
                                >
                                    {cell}
                                </button>
                            );
                        }))}
                    </div>
                    <p className="mt-5 text-slate-400 font-noto text-sm text-center">인접한 과일을 바꿔서 가로 또는 세로로 3개 이상 맞추세요!</p>
                </div>
            ) : (
                <div className="relative z-10 flex flex-col items-center bg-slate-800 p-10 rounded-[2rem] border border-white/10 shadow-2xl text-center animate-in zoom-in-95 duration-500">
                    <h2 className="text-4xl font-bebas text-white mb-2 tracking-wider">TIME OVER</h2>
                    <p className="text-slate-400 font-noto mb-8">과일 맞추기가 끝났어요.</p>
                    <div className="flex items-center gap-4 bg-indigo-500/20 px-6 py-4 rounded-2xl mb-8"><Trophy size={32} className="text-amber-400" /><div className="text-left"><div className="text-sm text-indigo-300 font-bold font-noto mb-1">최종 점수 / 획득 크레딧</div><div className="text-3xl font-black text-white font-bebas tracking-wide">{score} <span className="text-xl text-slate-400">/ +{earnedCredits} CR</span></div></div></div>
                    <button onClick={() => onComplete(getMatch3Credits(scoreRef.current))} className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white font-black font-noto rounded-xl transition-colors shadow-lg shadow-indigo-600/30 active:scale-95">집으로 돌아가기</button>
                </div>
            )}
        </div>
    );
};


// --- [미니게임 2: Pixel Puzzle 컴포넌트] ---
const PIXEL_BOARD_SIZE = 7;
const PIXEL_GAME_TIME = 60;
const PIXEL_COMPLETE_DELAY = 3000;
const PIXEL_CELL_KEY = (r, c) => r + ':' + c;
const getPixelRoundReward = (elapsedMs) => {
    if (elapsedMs <= 10_000) return { stars: 3, credits: 30 };
    if (elapsedMs <= 20_000) return { stars: 2, credits: 10 };
    return { stars: 1, credits: 5 };
};

const PIXEL_SHAPES = {
    line: { label: 'Line', color: '#38bdf8', cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    square: { label: 'Box', color: '#f59e0b', cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    l: { label: 'Corner', color: '#a78bfa', cells: [[0, 0], [1, 0], [2, 0], [2, 1]] },
    j: { label: 'Hook', color: '#60a5fa', cells: [[0, 1], [1, 1], [2, 0], [2, 1]] },
    t: { label: 'Tee', color: '#34d399', cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
    zig: { label: 'Zig', color: '#fb7185', cells: [[0, 1], [0, 2], [1, 0], [1, 1]] },
    zag: { label: 'Zag', color: '#f472b6', cells: [[0, 0], [0, 1], [1, 1], [1, 2]] },
};

const PIXEL_PUZZLES = [
    {
        id: 'steps',
        name: 'Steps',
        width: 6,
        height: 6,
        pieces: [
            { shape: 'j', row: 0, col: 2, rotation: 2 },
            { shape: 'square', row: 2, col: 0, rotation: 0 },
            { shape: 't', row: 2, col: 4, rotation: 3 },
            { shape: 'zag', row: 4, col: 0, rotation: 0 },
            { shape: 'l', row: 4, col: 3, rotation: 3 },
        ],
    },
    {
        id: 'hook',
        name: 'Hook',
        width: 7,
        height: 5,
        pieces: [
            { shape: 'zag', row: 0, col: 0, rotation: 1 },
            { shape: 'l', row: 0, col: 2, rotation: 1 },
            { shape: 'square', row: 0, col: 5, rotation: 0 },
            { shape: 'zig', row: 2, col: 3, rotation: 0 },
            { shape: 'line', row: 4, col: 1, rotation: 0 },
        ],
    },
    {
        id: 'cove',
        name: 'Cove',
        width: 7,
        height: 5,
        pieces: [
            { shape: 'square', row: 0, col: 0, rotation: 0 },
            { shape: 'zig', row: 0, col: 3, rotation: 1 },
            { shape: 'zag', row: 0, col: 5, rotation: 1 },
            { shape: 'l', row: 1, col: 0, rotation: 3 },
            { shape: 'j', row: 2, col: 2, rotation: 0 },
        ],
    },
    {
        id: 'bridge',
        name: 'Bridge',
        width: 6,
        height: 6,
        pieces: [
            { shape: 'zig', row: 0, col: 2, rotation: 0 },
            { shape: 'square', row: 1, col: 4, rotation: 0 },
            { shape: 'line', row: 2, col: 0, rotation: 0 },
            { shape: 'j', row: 3, col: 0, rotation: 0 },
            { shape: 'l', row: 3, col: 2, rotation: 1 },
        ],
    },
    {
        id: 'wing',
        name: 'Wing',
        width: 5,
        height: 7,
        pieces: [
            { shape: 'zag', row: 0, col: 0, rotation: 0 },
            { shape: 'l', row: 1, col: 1, rotation: 3 },
            { shape: 't', row: 3, col: 1, rotation: 0 },
            { shape: 'square', row: 4, col: 3, rotation: 0 },
            { shape: 'zig', row: 5, col: 0, rotation: 0 },
        ],
    },
    {
        id: 'spire',
        name: 'Spire',
        width: 6,
        height: 6,
        pieces: [
            { shape: 'line', row: 0, col: 0, rotation: 1 },
            { shape: 'square', row: 0, col: 3, rotation: 0 },
            { shape: 'zag', row: 1, col: 1, rotation: 1 },
            { shape: 'zig', row: 2, col: 4, rotation: 1 },
            { shape: 't', row: 3, col: 1, rotation: 1 },
        ],
    },
    {
        id: 'arc',
        name: 'Arc',
        width: 7,
        height: 5,
        pieces: [
            { shape: 'square', row: 0, col: 0, rotation: 0 },
            { shape: 'l', row: 0, col: 2, rotation: 0 },
            { shape: 'j', row: 0, col: 5, rotation: 0 },
            { shape: 'zag', row: 3, col: 1, rotation: 0 },
            { shape: 'line', row: 3, col: 3, rotation: 0 },
        ],
    },
    {
        id: 'trail',
        name: 'Trail',
        width: 7,
        height: 5,
        pieces: [
            { shape: 'l', row: 0, col: 0, rotation: 0 },
            { shape: 'zig', row: 0, col: 1, rotation: 0 },
            { shape: 'line', row: 1, col: 3, rotation: 0 },
            { shape: 'j', row: 2, col: 2, rotation: 2 },
            { shape: 'square', row: 3, col: 3, rotation: 0 },
        ],
    },
    {
        id: 'mesa',
        name: 'Mesa',
        width: 6,
        height: 6,
        pieces: [
            { shape: 'zig', row: 0, col: 0, rotation: 1 },
            { shape: 'l', row: 0, col: 2, rotation: 3 },
            { shape: 'line', row: 2, col: 2, rotation: 0 },
            { shape: 'zag', row: 3, col: 1, rotation: 1 },
            { shape: 'j', row: 3, col: 3, rotation: 1 },
        ],
    },
    {
        id: 'key',
        name: 'Key',
        width: 5,
        height: 7,
        pieces: [
            { shape: 'line', row: 0, col: 1, rotation: 0 },
            { shape: 'square', row: 1, col: 0, rotation: 0 },
            { shape: 'zig', row: 2, col: 1, rotation: 0 },
            { shape: 't', row: 3, col: 0, rotation: 3 },
            { shape: 'j', row: 5, col: 1, rotation: 3 },
        ],
    },
    {
        id: 'wave',
        name: 'Wave',
        width: 7,
        height: 5,
        pieces: [
            { shape: 'square', row: 0, col: 0, rotation: 0 },
            { shape: 'line', row: 0, col: 2, rotation: 0 },
            { shape: 'j', row: 2, col: 0, rotation: 0 },
            { shape: 'zig', row: 2, col: 2, rotation: 1 },
            { shape: 't', row: 3, col: 4, rotation: 0 },
        ],
    },
    {
        id: 'nook',
        name: 'Nook',
        width: 5,
        height: 7,
        pieces: [
            { shape: 'line', row: 0, col: 0, rotation: 0 },
            { shape: 'j', row: 1, col: 0, rotation: 1 },
            { shape: 'l', row: 2, col: 2, rotation: 3 },
            { shape: 'square', row: 3, col: 0, rotation: 0 },
            { shape: 't', row: 4, col: 1, rotation: 1 },
        ],
    },
];

const normalizePixelCells = (cells) => {
    const minR = Math.min(...cells.map(([r]) => r));
    const minC = Math.min(...cells.map(([, c]) => c));
    return cells
        .map(([r, c]) => [r - minR, c - minC])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
};

const rotatePixelCells = (cells) => normalizePixelCells(cells.map(([r, c]) => [c, -r]));

const getPixelShapeCells = (shape, rotation = 0) => {
    let cells = PIXEL_SHAPES[shape].cells;
    for (let i = 0; i < ((rotation % 4) + 4) % 4; i++) cells = rotatePixelCells(cells);
    return cells;
};

const getPixelCellBounds = (cells) => ({
    width: Math.max(...cells.map(([, c]) => c)) + 1,
    height: Math.max(...cells.map(([r]) => r)) + 1,
});

const getPixelPieceAbsoluteCells = (piece, row = piece.row, col = piece.col, rotation = piece.rotation) => (
    getPixelShapeCells(piece.shape, rotation).map(([r, c]) => ({ r: r + row, c: c + col }))
);

const createPixelTargetCells = (puzzle) => {
    const cellMap = new Map();
    puzzle.pieces.forEach((piece) => {
        getPixelPieceAbsoluteCells(piece, piece.row, piece.col, piece.rotation).forEach((cell) => {
            cellMap.set(PIXEL_CELL_KEY(cell.r, cell.c), cell);
        });
    });
    return [...cellMap.values()].sort((a, b) => a.r - b.r || a.c - b.c);
};

const createPixelTargetSet = (targetCells) => new Set(targetCells.map((cell) => PIXEL_CELL_KEY(cell.r, cell.c)));

const createPixelPlacedCellMap = (pieces) => {
    const placedCellMap = new Map();
    pieces.forEach((piece) => {
        if (!piece.placed) return;
        getPixelPieceAbsoluteCells(piece).forEach((cell) => {
            placedCellMap.set(PIXEL_CELL_KEY(cell.r, cell.c), piece);
        });
    });
    return placedCellMap;
};

const canPlacePixelPiece = (pieces, targetSet, piece, row, col, rotation) => {
    const cells = getPixelPieceAbsoluteCells(piece, row, col, rotation);
    const occupiedCells = createPixelPlacedCellMap(pieces.filter((other) => other.instanceId !== piece.instanceId));

    return cells.every((cell) => {
        const key = PIXEL_CELL_KEY(cell.r, cell.c);
        return (
            cell.r >= 0 &&
            cell.r < PIXEL_BOARD_SIZE &&
            cell.c >= 0 &&
            cell.c < PIXEL_BOARD_SIZE &&
            targetSet.has(key) &&
            !occupiedCells.has(key)
        );
    });
};

const rotatePixelPuzzleLayout = (puzzle, rotation) => {
    const normalizedRotation = ((rotation % 4) + 4) % 4;
    const nextWidth = normalizedRotation % 2 === 0 ? puzzle.width : puzzle.height;
    const nextHeight = normalizedRotation % 2 === 0 ? puzzle.height : puzzle.width;

    const transformCell = (r, c) => {
        if (normalizedRotation === 1) return { r: c, c: puzzle.height - 1 - r };
        if (normalizedRotation === 2) return { r: puzzle.height - 1 - r, c: puzzle.width - 1 - c };
        if (normalizedRotation === 3) return { r: puzzle.width - 1 - c, c: r };
        return { r, c };
    };

    return {
        ...puzzle,
        width: nextWidth,
        height: nextHeight,
        pieces: puzzle.pieces.map((piece) => {
            const transformedCells = getPixelPieceAbsoluteCells(piece, piece.row, piece.col, piece.rotation)
                .map((cell) => transformCell(cell.r, cell.c));
            const row = Math.min(...transformedCells.map((cell) => cell.r));
            const col = Math.min(...transformedCells.map((cell) => cell.c));

            return {
                ...piece,
                row,
                col,
                rotation: (piece.rotation + normalizedRotation) % 4,
            };
        }),
    };
};

const createPixelRound = (previousPuzzleId = null) => {
    const candidates = PIXEL_PUZZLES.filter((puzzle) => puzzle.id !== previousPuzzleId);
    const basePuzzle = candidates[Math.floor(Math.random() * candidates.length)] || PIXEL_PUZZLES[0];
    const puzzle = rotatePixelPuzzleLayout(basePuzzle, Math.floor(Math.random() * 4));
    const offsetRow = Math.floor(Math.random() * (PIXEL_BOARD_SIZE - puzzle.height + 1));
    const offsetCol = Math.floor(Math.random() * (PIXEL_BOARD_SIZE - puzzle.width + 1));
    const solvedPieces = puzzle.pieces.map((piece) => ({
        ...piece,
        row: piece.row + offsetRow,
        col: piece.col + offsetCol,
    }));
    const targetCells = createPixelTargetCells({ ...puzzle, pieces: solvedPieces });
    const pieces = solvedPieces.map((piece, index) => ({
        instanceId: puzzle.id + '-' + index + '-' + piece.shape,
        shape: piece.shape,
        label: PIXEL_SHAPES[piece.shape].label,
        color: PIXEL_SHAPES[piece.shape].color,
        rotation: piece.rotation,
        placed: false,
        row: 0,
        col: 0,
    })).sort(() => Math.random() - 0.5);

    return { puzzle, targetCells, pieces };
};

const PixelPiecePreview = ({ piece, size = 14 }) => {
    const cells = getPixelShapeCells(piece.shape, piece.rotation);
    const bounds = getPixelCellBounds(cells);
    const cellSet = new Set(cells.map(([r, c]) => PIXEL_CELL_KEY(r, c)));

    return (
        <div className="grid gap-0.5 place-content-center" style={{ gridTemplateColumns: 'repeat(' + bounds.width + ', ' + size + 'px)' }}>
            {Array.from({ length: bounds.width * bounds.height }, (_, index) => {
                const r = Math.floor(index / bounds.width);
                const c = index % bounds.width;
                const filled = cellSet.has(PIXEL_CELL_KEY(r, c));
                return (
                    <span
                        key={index}
                        className="rounded-[4px]"
                        style={{
                            width: size,
                            height: size,
                            backgroundColor: filled ? piece.color : 'transparent',
                            boxShadow: filled ? 'inset 0 0 0 1px rgba(255,255,255,0.28)' : 'none',
                        }}
                    />
                );
            })}
        </div>
    );
};

const PixelPuzzleGame = ({ onComplete }) => {
    const [round, setRound] = useState(() => createPixelRound());
    const [selectedPieceId, setSelectedPieceId] = useState(null);
    const [draggingPiece, setDraggingPiece] = useState(null);
    const [timeLeft, setTimeLeft] = useState(PIXEL_GAME_TIME);
    const [completedCount, setCompletedCount] = useState(0);
    const [isGameOver, setIsGameOver] = useState(false);
    const [roundReward, setRoundReward] = useState(null);
    const [earnedCredits, setEarnedCredits] = useState(0);
    const boardRef = useRef(null);
    const dragStateRef = useRef(null);
    const roundAdvanceTimerRef = useRef(null);
    const roundStartedAtRef = useRef(null);
    const lastPlacementAtRef = useRef(null);

    const targetSet = createPixelTargetSet(round.targetCells);
    const actualPlacedCellMap = createPixelPlacedCellMap(round.pieces);
    const placedCellMap = createPixelPlacedCellMap(round.pieces.filter((piece) => piece.instanceId !== draggingPiece?.pieceId));
    const selectedPiece = round.pieces.find((piece) => piece.instanceId === selectedPieceId) || null;
    const dragPreviewPiece = draggingPiece ? round.pieces.find((piece) => piece.instanceId === draggingPiece.pieceId) : null;
    const dragPreviewCellSet = new Set(draggingPiece?.cellKeys || []);
    const filledCount = round.targetCells.filter((cell) => actualPlacedCellMap.has(PIXEL_CELL_KEY(cell.r, cell.c))).length;
    const isSolved = round.targetCells.length > 0 && filledCount === round.targetCells.length;
    const inputLocked = isGameOver || Boolean(roundReward);

    const getDragPlacement = (clientX, clientY, piece, anchorRow, anchorCol, pieces = round.pieces, currentTargetSet = targetSet) => {
        const boardElement = boardRef.current;
        if (!boardElement || !piece) return { row: null, col: null, valid: false, cellKeys: [] };

        const rect = boardElement.getBoundingClientRect();
        const cellSize = rect.width / PIXEL_BOARD_SIZE;
        const boardRow = Math.floor((clientY - rect.top) / cellSize);
        const boardCol = Math.floor((clientX - rect.left) / cellSize);
        const row = boardRow - anchorRow;
        const col = boardCol - anchorCol;
        const overBoard = clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
        const previewCells = getPixelPieceAbsoluteCells(piece, row, col, piece.rotation);
        const cellKeys = previewCells
            .filter((cell) => cell.r >= 0 && cell.r < PIXEL_BOARD_SIZE && cell.c >= 0 && cell.c < PIXEL_BOARD_SIZE)
            .map((cell) => PIXEL_CELL_KEY(cell.r, cell.c));

        return {
            row,
            col,
            valid: overBoard && canPlacePixelPiece(pieces, currentTargetSet, piece, row, col, piece.rotation),
            cellKeys,
        };
    };

    const updateDraggingPiece = (clientX, clientY) => {
        const dragState = dragStateRef.current;
        if (!dragState) return;

        const piece = round.pieces.find((candidate) => candidate.instanceId === dragState.pieceId);
        const placement = getDragPlacement(clientX, clientY, piece, dragState.anchorRow, dragState.anchorCol);
        setDraggingPiece({
            pieceId: dragState.pieceId,
            x: clientX,
            y: clientY,
            row: placement.row,
            col: placement.col,
            valid: placement.valid,
            cellKeys: placement.cellKeys,
        });
    };

    const startDraggingPiece = (e, piece, anchorRow, anchorCol) => {
        if (inputLocked || !piece) return;

        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        dragStateRef.current = { pieceId: piece.instanceId, pointerId: e.pointerId, anchorRow, anchorCol };
        setSelectedPieceId(piece.instanceId);

        const placement = getDragPlacement(e.clientX, e.clientY, piece, anchorRow, anchorCol);
        setDraggingPiece({
            pieceId: piece.instanceId,
            x: e.clientX,
            y: e.clientY,
            row: placement.row,
            col: placement.col,
            valid: placement.valid,
            cellKeys: placement.cellKeys,
        });
    };

    const handleDragMove = (e) => {
        const dragState = dragStateRef.current;
        if (!dragState || dragState.pointerId !== e.pointerId) return;

        e.preventDefault();
        updateDraggingPiece(e.clientX, e.clientY);
    };

    const handleDragEnd = (e) => {
        const dragState = dragStateRef.current;
        if (!dragState || dragState.pointerId !== e.pointerId) return;

        e.preventDefault();
        const piece = round.pieces.find((candidate) => candidate.instanceId === dragState.pieceId);
        const placement = getDragPlacement(e.clientX, e.clientY, piece, dragState.anchorRow, dragState.anchorCol);

        if (!inputLocked && piece && placement.valid) {
            lastPlacementAtRef.current = performance.now();
            setRound((currentRound) => {
                const currentPiece = currentRound.pieces.find((candidate) => candidate.instanceId === piece.instanceId);
                const currentTargetSet = createPixelTargetSet(currentRound.targetCells);
                if (!currentPiece || !canPlacePixelPiece(currentRound.pieces, currentTargetSet, currentPiece, placement.row, placement.col, currentPiece.rotation)) {
                    return currentRound;
                }

                return {
                    ...currentRound,
                    pieces: currentRound.pieces.map((candidate) => (
                        candidate.instanceId === currentPiece.instanceId
                            ? { ...candidate, placed: true, row: placement.row, col: placement.col }
                            : candidate
                    )),
                };
            });
        }

        dragStateRef.current = null;
        setDraggingPiece(null);
    };

    const handleDragCancel = (e) => {
        if (dragStateRef.current?.pointerId !== e.pointerId) return;
        dragStateRef.current = null;
        setDraggingPiece(null);
    };

    useEffect(() => {
        if (isGameOver) return undefined;
        roundStartedAtRef.current ??= performance.now();

        const timer = setInterval(() => {
            setTimeLeft((currentTime) => {
                if (currentTime <= 1) {
                    setIsGameOver(true);
                    setSelectedPieceId(null);
                    dragStateRef.current = null;
                    setDraggingPiece(null);
                    return 0;
                }
                return currentTime - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [isGameOver]);

    useEffect(() => {
        if (!isSolved || roundReward || roundAdvanceTimerRef.current || lastPlacementAtRef.current === null) return;

        const reward = getPixelRoundReward(lastPlacementAtRef.current - roundStartedAtRef.current);
        setRoundReward(reward);
        setEarnedCredits((total) => total + reward.credits);
        setCompletedCount((count) => count + 1);
        setSelectedPieceId(null);
        dragStateRef.current = null;
        setDraggingPiece(null);
        roundAdvanceTimerRef.current = setTimeout(() => {
            roundAdvanceTimerRef.current = null;
            roundStartedAtRef.current = performance.now();
            lastPlacementAtRef.current = null;
            setRound((currentRound) => createPixelRound(currentRound.puzzle.id));
            setRoundReward(null);
        }, PIXEL_COMPLETE_DELAY);
    }, [roundReward, isSolved]);

    useEffect(() => () => {
        if (roundAdvanceTimerRef.current) clearTimeout(roundAdvanceTimerRef.current);
    }, []);

    const returnSelectedPiece = () => {
        if (!selectedPieceId || inputLocked || draggingPiece) return;
        setRound((currentRound) => ({
            ...currentRound,
            pieces: currentRound.pieces.map((piece) => (
                piece.instanceId === selectedPieceId ? { ...piece, placed: false, row: 0, col: 0 } : piece
            )),
        }));
    };

    const loadNewPuzzle = () => {
        if (inputLocked) return;
        roundStartedAtRef.current = performance.now();
        lastPlacementAtRef.current = null;
        setSelectedPieceId(null);
        dragStateRef.current = null;
        setDraggingPiece(null);
        setRound((currentRound) => createPixelRound(currentRound.puzzle.id));
    };

    const startDraggingFromTray = (e, piece) => {
        const cells = getPixelShapeCells(piece.shape, piece.rotation);
        const bounds = getPixelCellBounds(cells);
        startDraggingPiece(e, piece, Math.floor(bounds.height / 2), Math.floor(bounds.width / 2));
    };

    const startDraggingFromBoard = (e, owner, r, c) => {
        if (!owner) return;
        startDraggingPiece(e, owner, r - owner.row, c - owner.col);
    };

    return (
        <div
            className="pointer-events-auto absolute inset-0 z-[300] flex items-center justify-center overflow-hidden bg-slate-950 p-2 select-none sm:p-4"
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragCancel}
        >
            {!isGameOver || roundReward ? (
                <div className="relative z-10 flex h-full max-h-[38rem] w-full max-w-5xl flex-col gap-2 rounded-3xl border border-white/10 bg-slate-900/88 p-2 shadow-2xl backdrop-blur-xl sm:gap-3 sm:p-4">
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-white">
                        <div>
                            <div className="font-bebas text-2xl leading-none tracking-wider text-cyan-300 sm:text-3xl">PIXEL PUZZLE</div>
                            <div className="font-noto text-xs font-bold uppercase tracking-[0.25em] text-slate-500">{round.puzzle.name}</div>
                        </div>
                        <div className="flex items-center gap-2 font-bebas text-xl tracking-wider sm:gap-4 sm:text-2xl">
                            <div className="flex items-center gap-1 text-amber-400"><CheckCircle2 size={18} /> {completedCount}</div>
                            <div className={['flex items-center gap-1', timeLeft <= 10 ? 'text-rose-500 animate-pulse' : 'text-emerald-400'].join(' ')}><Clock size={18} /> {timeLeft}s</div>
                            <button type="button" onClick={() => onComplete(earnedCredits)} aria-label="그만하기" title="그만하기" className="rounded-full border border-white/10 bg-slate-800 p-1.5 text-white transition-colors hover:bg-rose-500">
                                <X size={18} />
                            </button>
                        </div>
                    </div>

                    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-2 min-[560px]:grid-cols-[minmax(0,1fr)_minmax(210px,300px)] min-[560px]:grid-rows-1 sm:gap-3">
                        <div className="grid min-h-0 min-w-0 place-items-center rounded-2xl border border-cyan-400/20 bg-slate-950/70 p-2 shadow-inner [container-type:size]">
                            <div ref={boardRef} className="grid w-[min(100cqw,100cqh,430px)] touch-none gap-0.5 sm:gap-1" style={{ gridTemplateColumns: 'repeat(' + PIXEL_BOARD_SIZE + ', minmax(0, 1fr))' }}>
                                {Array.from({ length: PIXEL_BOARD_SIZE * PIXEL_BOARD_SIZE }, (_, index) => {
                                    const r = Math.floor(index / PIXEL_BOARD_SIZE);
                                    const c = index % PIXEL_BOARD_SIZE;
                                    const key = PIXEL_CELL_KEY(r, c);
                                    const isTarget = targetSet.has(key);
                                    const owner = placedCellMap.get(key);
                                    const isSelectedOwner = owner && owner.instanceId === selectedPieceId;
                                    const isDragPreview = dragPreviewCellSet.has(key);
                                    const cellColor = owner ? owner.color : (isDragPreview ? dragPreviewPiece?.color : undefined);

                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            onPointerDown={(e) => startDraggingFromBoard(e, owner, r, c)}
                                            className={[
                                                'aspect-square rounded-lg border transition-all duration-150 touch-none',
                                                isTarget || isDragPreview ? 'border-cyan-300/20 bg-slate-800/80' : 'border-white/5 bg-slate-950/45 opacity-35',
                                                owner ? 'opacity-100 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)]' : '',
                                                isSelectedOwner ? 'ring-2 ring-white scale-95' : '',
                                                isDragPreview && draggingPiece?.valid ? 'opacity-90 ring-2 ring-cyan-200/80 border-cyan-100/80' : '',
                                                isDragPreview && !draggingPiece?.valid ? 'opacity-80 ring-2 ring-rose-400/80 border-rose-300/80' : '',
                                                owner && !inputLocked ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
                                            ].join(' ')}
                                            style={{ backgroundColor: cellColor }}
                                            aria-label={owner ? owner.label + ' 블록' : '퍼즐 칸'}
                                        />
                                    );
                                })}
                            </div>
                        </div>

                        <div className="flex min-w-0 flex-col gap-2 self-center">
                            <div className="rounded-2xl border border-white/10 bg-white/5 p-2 sm:p-3">

                                <div className="grid grid-cols-3 gap-1.5 min-[560px]:grid-cols-2">
                                    {round.pieces.map((piece) => {
                                        const isSelected = piece.instanceId === selectedPieceId;
                                        const isDraggingThisPiece = draggingPiece?.pieceId === piece.instanceId;
                                        return (
                                            <button
                                                key={piece.instanceId}
                                                type="button"
                                                onPointerDown={(e) => startDraggingFromTray(e, piece)}
                                                disabled={inputLocked}
                                                className={[
                                                    'flex min-h-10 min-w-0 touch-none items-center gap-1.5 rounded-xl border p-1.5 text-left transition-all',
                                                    isSelected ? 'border-white bg-white/15 shadow-[0_0_20px_rgba(255,255,255,0.12)]' : 'border-white/10 bg-slate-800/80 hover:border-cyan-300/50',
                                                    piece.placed ? 'opacity-70' : 'opacity-100',
                                                    isDraggingThisPiece ? 'scale-95 opacity-50' : '',
                                                    inputLocked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing',
                                                ].join(' ')}
                                            >
                                                <PixelPiecePreview piece={piece} size={8} />
                                                <div className="min-w-0 flex-1">
                                                    <div className="font-noto text-xs font-black text-white">{piece.label}</div>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="mt-2 grid grid-cols-2 gap-2">
                                    <button type="button" onClick={returnSelectedPiece} disabled={!selectedPiece || inputLocked || Boolean(draggingPiece)} className="rounded-xl bg-white/10 px-3 py-2.5 font-noto text-xs font-black text-slate-200 transition-colors hover:bg-white/15 disabled:bg-white/5 disabled:text-slate-600">꺼내기</button>
                                    <button type="button" onClick={loadNewPuzzle} disabled={inputLocked || Boolean(draggingPiece)} className="rounded-xl bg-white/10 px-3 py-2.5 font-noto text-xs font-black text-slate-200 transition-colors hover:bg-white/15 disabled:bg-white/5 disabled:text-slate-600">새 퍼즐</button>
                                </div>
                            </div>

                            <div className="rounded-xl border border-white/10 bg-slate-800/60 px-3 py-2">
                                <div className="mb-2 flex items-center justify-between font-noto text-xs font-bold text-slate-400">
                                    <span>Fill</span>
                                    <span>{filledCount}/{round.targetCells.length}</span>
                                </div>
                                <div className="h-2 overflow-hidden rounded-full bg-slate-950">
                                    <div className="h-full rounded-full bg-cyan-400 transition-all duration-300" style={{ width: (filledCount / round.targetCells.length) * 100 + '%' }} />
                                </div>
                            </div>
                        </div>
                    </div>

                    {roundReward && (
                        <div className="absolute inset-0 z-50 flex items-center justify-center rounded-[2rem] bg-cyan-400/10 backdrop-blur-sm animate-in fade-in duration-300 pointer-events-none">
                            <div role="status" className="flex flex-col items-center gap-2 rounded-2xl border border-white/15 bg-slate-950/90 px-7 py-4 font-noto text-white shadow-2xl">
                                <div className="flex gap-2" role="img" aria-label={`별 ${roundReward.stars}개`}>
                                    {[1, 2, 3].map((star) => (
                                        <Star key={star} size={26} aria-hidden="true" className={star <= roundReward.stars ? 'fill-amber-400 text-amber-400' : 'text-slate-500'} />
                                    ))}
                                </div>
                                <div className="text-xl font-bold text-cyan-300">+{roundReward.credits} 크레딧</div>
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div className="relative z-10 my-auto flex w-full max-w-sm shrink-0 flex-col items-center rounded-[2rem] border border-white/10 bg-slate-800 p-5 text-center shadow-2xl animate-in zoom-in-95 duration-500 sm:p-10">
                    <h2 className="text-4xl font-bebas text-cyan-300 mb-2 tracking-wider">TIME OVER</h2>
                    <p className="text-slate-400 font-noto mb-8">Pixel Puzzle이 끝났어요.</p>
                    <div className="flex items-center gap-4 bg-cyan-400/15 px-6 py-4 rounded-2xl mb-8">
                        <CheckCircle2 size={32} className="text-cyan-300" />
                        <div className="text-left">
                            <div className="text-sm text-cyan-200 font-bold font-noto mb-1">완성 퍼즐 / 획득 크레딧</div>
                            <div className="text-3xl font-black text-white font-bebas tracking-wide">{completedCount} <span className="text-xl text-slate-400">/ +{earnedCredits} CR</span></div>
                        </div>
                    </div>
                    <button onClick={() => onComplete(earnedCredits)} className="w-full py-4 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black font-noto rounded-xl transition-colors shadow-lg shadow-cyan-500/20 active:scale-95">집으로 돌아가기</button>
                </div>
            )}

            {draggingPiece && dragPreviewPiece && (
                <div
                    className="pointer-events-none fixed z-[600] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/30 bg-slate-950/80 p-3 shadow-2xl backdrop-blur-md"
                    style={{ left: draggingPiece.x, top: draggingPiece.y }}
                >
                    <PixelPiecePreview piece={dragPreviewPiece} size={18} />
                </div>
            )}
        </div>
    );
};

// --- [미니게임 3: 중력 테트리스 (블럭 쌓기)] ---
// Matter computes the mass-weighted center of the combined rectangular parts.
const LANDING_STEPS = 18;
const applyLandingBalance = (engine, unit, frame) => {
    const supports = new Map();
    for (const pair of engine.pairs.list) {
        if (!pair.isActive || pair.isSensor) continue;
        const { normal, bodyA, bodyB, supports: contacts } = pair.collision;
        if (Math.abs(normal.y) < 0.8) continue;
        const upper = normal.y < 0 ? bodyA : bodyB;
        const lower = upper === bodyA ? bodyB : bodyA;
        const block = upper.parent;
        if (!block.plugin.isGameBlock || block.isSleeping || frame >= block.plugin.balanceUntil) continue;
        block.plugin.balanceUntil ??= frame + LANDING_STEPS;

        // Treat nearly level faces as a span even if the solver reports one corner.
        const span = supports.get(block) ?? { left: Infinity, right: -Infinity };
        const level = part => Math.abs(Math.sin(2 * part.angle)) < 0.05;
        if (level(upper) && level(lower)) {
            span.left = Math.min(span.left, Math.max(upper.bounds.min.x, lower.bounds.min.x));
            span.right = Math.max(span.right, Math.min(upper.bounds.max.x, lower.bounds.max.x));
        } else {
            for (const contact of contacts) {
                span.left = Math.min(span.left, contact.x);
                span.right = Math.max(span.right, contact.x);
            }
        }
        supports.set(block, span);
    }

    for (const [block, { left, right }] of supports) {
        const remaining = block.plugin.balanceUntil - frame;
        if (right < left || Math.abs(block.angularVelocity) > 0.04) continue;
        const offset = block.position.x - (left + right) / 2;
        const halfSpan = Math.max((right - left) / 2, unit * 0.2);
        // Leave the middle half alone. Near the edge, shift the effective load
        // outward by up to a small fraction of a cell during the landing only.
        const risk = Math.min(1, Math.max(0, Math.abs(offset) / halfSpan * 2 - 1));
        const weight = block.mass * engine.gravity.y * engine.gravity.scale;
        block.torque += Math.sign(offset) * weight * unit * 0.22 * risk ** 2 * (remaining / LANDING_STEPS);
    }
};


const GravityTetrisGame = ({ onComplete }) => {
    const containerRef = useRef(null);
    const engineRef = useRef(null);
    const renderRef = useRef(null);
    const cleanupRef = useRef(null);
    const rotateCurrentBlockRef = useRef(null);
    const scoreRef = useRef(0);
    const currentHeightRef = useRef(0);
    const isGameOverRef = useRef(false);

    const GAME_WIDTH = 560;
    const GAME_HEIGHT = 760;
    const UNIT = 32;
    const FLOOR_WIDTH = GAME_WIDTH / 3;
    const FLOOR_HEIGHT = 28;
    const FLOOR_Y = GAME_HEIGHT - 76;
    const FLOOR_TOP = FLOOR_Y - FLOOR_HEIGHT / 2;
    const DROP_Y = 74;
    const PHYSICS_STEP_MS = 1000 / 60;
    const STABLE_FRAME_LIMIT = 22;
    const FORCE_NEXT_MS = 10000;
    const COUNTDOWN_START_MS = 5000;

    const BLOCK_TYPES = [
        { id: 'i', label: 'I', color: '#c8925d', cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
        { id: 'o', label: 'O', color: '#e0ad73', cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
        { id: 't', label: 'T', color: '#b87845', cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
        { id: 'l', label: 'L', color: '#d39b62', cells: [[0, 0], [1, 0], [2, 0], [2, 1]] },
        { id: 'j', label: 'J', color: '#a96f45', cells: [[0, 1], [1, 1], [2, 0], [2, 1]] },
        { id: 's', label: 'S', color: '#c7844d', cells: [[0, 1], [0, 2], [1, 0], [1, 1]] },
        { id: 'z', label: 'Z', color: '#8f5a38', cells: [[0, 0], [0, 1], [1, 1], [1, 2]] },
    ];

    const normalizeCells = (cells) => {
        const minR = Math.min(...cells.map(([r]) => r));
        const minC = Math.min(...cells.map(([, c]) => c));
        return cells
            .map(([r, c]) => [r - minR, c - minC])
            .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    };

    const rotateCells = (cells) => normalizeCells(cells.map(([r, c]) => [c, -r]));

    const getBlockType = (id) => BLOCK_TYPES.find((block) => block.id === id) || BLOCK_TYPES[0];

    const getBlockCells = (typeId, rotation = 0) => {
        let cells = getBlockType(typeId).cells;
        for (let i = 0; i < rotation; i++) cells = rotateCells(cells);
        return cells;
    };

    const getCellBounds = (cells) => ({
        width: Math.max(...cells.map(([, c]) => c)) + 1,
        height: Math.max(...cells.map(([r]) => r)) + 1,
    });

    const createRandomBlock = () => {
        const type = BLOCK_TYPES[Math.floor(Math.random() * BLOCK_TYPES.length)];
        return { typeId: type.id, rotation: Math.floor(Math.random() * 4) };
    };

    const [score, setScore] = useState(0);
    const [currentHeight, setCurrentHeight] = useState(0);
    const [isGameOver, setIsGameOver] = useState(false);
    const [isSettling, setIsSettling] = useState(false);
    const [settleCountdown, setSettleCountdown] = useState(null);
    const [nextBlockDisplay, setNextBlockDisplay] = useState(() => createRandomBlock());
    const [gameSeed, setGameSeed] = useState(0);

    const endGame = (stateRef) => {
        if (isGameOverRef.current) return;
        isGameOverRef.current = true;
        if (stateRef) stateRef.current = 'gameover';
        setIsSettling(false);
        setSettleCountdown(null);
        setScore(scoreRef.current);
        setIsGameOver(true);
    };

    const resetGame = () => {
        cleanupRef.current?.();
        cleanupRef.current = null;
        rotateCurrentBlockRef.current = null;
        engineRef.current = null;
        renderRef.current = null;
        scoreRef.current = 0;
        currentHeightRef.current = 0;
        isGameOverRef.current = false;
        setScore(0);
        setCurrentHeight(0);
        setIsGameOver(false);
        setIsSettling(false);
        setSettleCountdown(null);
        setNextBlockDisplay(createRandomBlock());
        setGameSeed((seed) => seed + 1);
    };

    useEffect(() => {
        let cancelled = false;
        let script;

        const bootMatter = (Matter) => {
            if (!cancelled && Matter) initMatter(Matter);
        };

        if (window.Matter) {
            bootMatter(window.Matter);
        } else {
            script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/matter-js/0.19.0/matter.min.js';
            script.async = true;
            script.onload = () => bootMatter(window.Matter);
            document.body.appendChild(script);
        }

        return () => {
            cancelled = true;
            cleanupRef.current?.();
            cleanupRef.current = null;
            if (script && script.parentNode) script.parentNode.removeChild(script);
        };
    }, [gameSeed]);

    const initMatter = (Matter) => {
        const { Engine, Render, Bodies, Body, Composite, Events } = Matter;
        const engine = Engine.create();
        engine.enableSleeping = true;
        engine.gravity.y = 0.92;
        engine.positionIterations = 14;
        engine.velocityIterations = 10;
        engine.constraintIterations = 4;
        engineRef.current = engine;

        const render = Render.create({
            element: containerRef.current,
            engine,
            options: {
                width: GAME_WIDTH,
                height: GAME_HEIGHT,
                wireframes: false,
                background: '#e0f2fe',
                pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
            },
        });
        renderRef.current = render;

        const canvasElement = render.canvas;
        canvasElement.style.width = '100%';
        canvasElement.style.height = '100%';
        canvasElement.style.display = 'block';
        canvasElement.style.touchAction = 'none';

        const floor = Bodies.rectangle(GAME_WIDTH / 2, FLOOR_Y, FLOOR_WIDTH, FLOOR_HEIGHT, {
            isStatic: true,
            friction: 0.95,
            frictionStatic: 1.35,
            restitution: 0,
            render: { visible: false },
            plugin: { isFloor: true },
        });
        Composite.add(engine.world, floor);

        let mouseX = GAME_WIDTH / 2;
        let currentBlock = createRandomBlock();
        let nextBlock = createRandomBlock();
        let state = 'aiming';
        let stableFrames = 0;
        let frame = 0;
        let settleStartedAt = 0;
        let lastCountdownValue = null;
        const stateRef = { get current() { return state; }, set current(value) { state = value; } };
        setNextBlockDisplay(nextBlock);

        const clampDropX = (x, block) => {
            const cells = getBlockCells(block.typeId, block.rotation);
            const bounds = getCellBounds(cells);
            const halfWidth = (bounds.width * UNIT) / 2;
            return Math.max(halfWidth + 8, Math.min(x, GAME_WIDTH - halfWidth - 8));
        };

        const rotateCurrentBlock = () => {
            if (state !== 'aiming' || isGameOverRef.current) return;
            currentBlock = { ...currentBlock, rotation: (currentBlock.rotation + 1) % 4 };
            mouseX = clampDropX(mouseX, currentBlock);
        };
        rotateCurrentBlockRef.current = rotateCurrentBlock;

        const updateMousePosition = (clientX) => {
            if (state !== 'aiming' || isGameOverRef.current) return;
            const rect = canvasElement.getBoundingClientRect();
            const scaleX = GAME_WIDTH / rect.width;
            mouseX = clampDropX((clientX - rect.left) * scaleX, currentBlock);
        };

        const getGameBlocks = () => Composite.allBodies(engine.world).filter((body) => body.plugin?.isGameBlock);

        const calculateHeight = (blocks) => {
            if (!blocks.length) return 0;
            const highestY = Math.min(...blocks.map((body) => body.bounds.min.y));
            return Math.max(0, Math.round(((FLOOR_TOP - highestY) / UNIT) * 10) / 10);
        };

        const createCompoundBlock = (block, x, y) => {
            const blockType = getBlockType(block.typeId);
            const cells = getBlockCells(block.typeId, block.rotation);
            const bounds = getCellBounds(cells);
            // Merge touching cells so flat faces don't generate contacts at every cell seam.
            const remaining = new Set(cells.map(([row, col]) => row * bounds.width + col));
            const parts = [];
            for (const [row, col] of cells) {
                if (!remaining.has(row * bounds.width + col)) continue;
                let width = 1;
                while (col + width < bounds.width && remaining.has(row * bounds.width + col + width)) width += 1;
                const columns = Array.from({ length: width }, (_, index) => col + index);
                let height = 1;
                while (columns.every(column => remaining.has((row + height) * bounds.width + column))) height += 1;
                for (let offset = 0; offset < height; offset += 1) {
                    for (const column of columns) remaining.delete((row + offset) * bounds.width + column);
                }
                const partX = x + (col + (width - bounds.width) / 2) * UNIT;
                const partY = y + (row + (height - bounds.height) / 2) * UNIT;
                parts.push(Bodies.rectangle(partX, partY, width * UNIT, height * UNIT, {
                    friction: 0.9,
                    frictionStatic: 1.25,
                    restitution: 0,
                    slop: 0.05,
                    render: {
                        fillStyle: blockType.color,
                        strokeStyle: blockType.color,
                        lineWidth: 0,
                    },
                }));
            }

            const body = Body.create({
                parts,
                friction: 0.9,
                frictionStatic: 1.25,
                frictionAir: 0.03,
                restitution: 0,
                density: 0.0035,
                slop: 0.05,
                sleepThreshold: 40,
                render: {
                    fillStyle: blockType.color,
                    strokeStyle: blockType.color,
                    lineWidth: 0,
                },
                plugin: { isGameBlock: true, typeId: block.typeId },
            });
            Body.setVelocity(body, { x: 0, y: 1.2 });
            return body;
        };

        const commitStableHeight = (height) => {
            if (Math.abs(height - scoreRef.current) < 0.05) return;
            scoreRef.current = height;
            setScore(height);
        };

        const allowNextBlock = (height) => {
            commitStableHeight(height);
            state = 'aiming';
            stableFrames = 0;
            lastCountdownValue = null;
            setIsSettling(false);
            setSettleCountdown(null);
        };

        const handlePointerMove = (e) => {
            e.preventDefault();
            updateMousePosition(e.clientX);
        };

        const handleTouchMove = (e) => {
            e.preventDefault();
            if (e.touches[0]) updateMousePosition(e.touches[0].clientX);
        };

        const dropBlock = (clientX) => {
            if (state !== 'aiming' || isGameOverRef.current) return;
            updateMousePosition(clientX);
            const clampedX = clampDropX(mouseX, currentBlock);
            const body = createCompoundBlock(currentBlock, clampedX, DROP_Y);
            Composite.add(engine.world, body);
            state = 'settling';
            stableFrames = 0;
            settleStartedAt = performance.now();
            lastCountdownValue = null;
            setIsSettling(true);
            setSettleCountdown(null);
            currentBlock = nextBlock;
            nextBlock = createRandomBlock();
            setNextBlockDisplay(nextBlock);
        };

        const handlePointerDown = (e) => {
            e.preventDefault();
            if (e.button !== 0) return;
            dropBlock(e.clientX);
        };

        const handleTouchStart = (e) => {
            e.preventDefault();
            if (e.touches[0]) dropBlock(e.touches[0].clientX);
        };

        const handleContextMenu = (e) => {
            e.preventDefault();
            updateMousePosition(e.clientX);
            rotateCurrentBlock();
        };

        canvasElement.addEventListener('pointermove', handlePointerMove);
        canvasElement.addEventListener('pointerdown', handlePointerDown);
        canvasElement.addEventListener('contextmenu', handleContextMenu);
        canvasElement.addEventListener('touchmove', handleTouchMove, { passive: false });
        canvasElement.addEventListener('touchstart', handleTouchStart, { passive: false });

        Events.on(render, 'afterRender', () => {
            const ctx = render.context;
            ctx.save();

            ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
            ctx.lineWidth = 1;
            for (let x = 0; x <= GAME_WIDTH; x += UNIT) {
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, GAME_HEIGHT);
                ctx.stroke();
            }
            for (let y = DROP_Y; y <= FLOOR_TOP; y += UNIT) {
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.lineTo(GAME_WIDTH, y);
                ctx.stroke();
            }

            ctx.fillStyle = '#0f172a';
            ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
            ctx.shadowBlur = 18;
            ctx.shadowOffsetY = 8;
            if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(GAME_WIDTH / 2 - FLOOR_WIDTH / 2, FLOOR_Y - FLOOR_HEIGHT / 2, FLOOR_WIDTH, FLOOR_HEIGHT, 8);
                ctx.fill();
            } else {
                ctx.fillRect(GAME_WIDTH / 2 - FLOOR_WIDTH / 2, FLOOR_Y - FLOOR_HEIGHT / 2, FLOOR_WIDTH, FLOOR_HEIGHT);
            }
            ctx.shadowColor = 'transparent';

            ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
            ctx.font = '700 13px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('받침대', GAME_WIDTH / 2, FLOOR_Y + 34);

            getGameBlocks().forEach((body) => {
                body.parts.slice(1).forEach((part) => {
                    const minX = part.bounds.min.x;
                    const maxX = part.bounds.max.x;
                    const minY = part.bounds.min.y;
                    const maxY = part.bounds.max.y;

                    ctx.save();
                    ctx.beginPath();
                    part.vertices.forEach((vertex, index) => {
                        if (index === 0) ctx.moveTo(vertex.x, vertex.y);
                        else ctx.lineTo(vertex.x, vertex.y);
                    });
                    ctx.closePath();
                    ctx.clip();

                    ctx.globalAlpha = 0.14;
                    ctx.strokeStyle = 'rgba(72, 42, 18, 0.55)';
                    ctx.lineWidth = 1;
                    for (let y = minY + 7; y < maxY; y += 8) {
                        const wobble = Math.sin((part.id + y) * 0.08) * 1.4;
                        ctx.beginPath();
                        ctx.moveTo(minX + 4, y + wobble);
                        ctx.bezierCurveTo(minX + 12, y - 2, maxX - 12, y + 2, maxX - 4, y - wobble);
                        ctx.stroke();
                    }

                    ctx.globalAlpha = 0.12;
                    ctx.fillStyle = 'rgba(255, 244, 214, 0.75)';
                    ctx.fillRect(minX + 4, minY + 4, Math.max(0, maxX - minX - 8), 3);
                    ctx.restore();
                });
            });

            const stableY = FLOOR_TOP - scoreRef.current * UNIT;
            if (scoreRef.current > 0) {
                ctx.beginPath();
                ctx.setLineDash([6, 6]);
                ctx.moveTo(0, stableY);
                ctx.lineTo(GAME_WIDTH, stableY);
                ctx.strokeStyle = 'rgba(37, 99, 235, 0.45)';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.setLineDash([]);
            }

            if (state === 'aiming' && !isGameOverRef.current) {
                const blockType = getBlockType(currentBlock.typeId);
                const cells = getBlockCells(currentBlock.typeId, currentBlock.rotation);
                const bounds = getCellBounds(cells);
                const clampedX = clampDropX(mouseX, currentBlock);
                const topX = clampedX - (bounds.width * UNIT) / 2;
                const topY = DROP_Y - (bounds.height * UNIT) / 2;

                ctx.globalAlpha = 0.55;
                cells.forEach(([r, c]) => {
                    const x = topX + c * UNIT;
                    const y = topY + r * UNIT;
                    ctx.fillStyle = blockType.color;
                    ctx.fillRect(x, y, UNIT, UNIT);
                });

                ctx.beginPath();
                ctx.setLineDash([5, 6]);
                ctx.moveTo(clampedX, DROP_Y + (bounds.height * UNIT) / 2);
                ctx.lineTo(clampedX, FLOOR_TOP);
                ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.globalAlpha = 1;
            }

            ctx.restore();
        });

        Events.on(engine, 'afterUpdate', () => {
            if (isGameOverRef.current) return;
            applyLandingBalance(engine, UNIT, frame);
            frame += 1;
            const blocks = getGameBlocks();
            const height = calculateHeight(blocks);

            if (frame % 8 === 0 && Math.abs(height - currentHeightRef.current) >= 0.1) {
                currentHeightRef.current = height;
                setCurrentHeight(height);
            }

            const collapsed = blocks.some((body) => (
                body.position.y > FLOOR_TOP + UNIT * 2.2 ||
                body.bounds.max.x < -UNIT ||
                body.bounds.min.x > GAME_WIDTH + UNIT
            ));
            if (collapsed) {
                endGame(stateRef);
                return;
            }

            if (state === 'settling') {
                const elapsed = performance.now() - settleStartedAt;
                const countdownValue = elapsed >= FORCE_NEXT_MS - COUNTDOWN_START_MS
                    ? Math.max(1, Math.ceil((FORCE_NEXT_MS - elapsed) / 1000))
                    : null;

                if (countdownValue !== lastCountdownValue) {
                    lastCountdownValue = countdownValue;
                    setSettleCountdown(countdownValue);
                }

                if (elapsed >= FORCE_NEXT_MS) {
                    allowNextBlock(height);
                    return;
                }
            }

            const stable = blocks.length === 0 || blocks.every((body) => (
                body.isSleeping || (body.speed < 0.16 && Math.abs(body.angularVelocity) < 0.018)
            ));

            if (stable) {
                stableFrames += 1;
                if (stableFrames > STABLE_FRAME_LIMIT) {
                    if (state === 'settling') {
                        allowNextBlock(height);
                    } else {
                        commitStableHeight(height);
                    }
                }
            } else {
                stableFrames = 0;
            }
        });

        let physicsFrameId;
        let previousTime = performance.now();
        let accumulatedTime = 0;
        const tickPhysics = (time) => {
            accumulatedTime += Math.min(Math.max(0, time - previousTime), PHYSICS_STEP_MS * 4);
            previousTime = time;
            while (accumulatedTime >= PHYSICS_STEP_MS) {
                Engine.update(engine, PHYSICS_STEP_MS);
                accumulatedTime -= PHYSICS_STEP_MS;
            }
            physicsFrameId = requestAnimationFrame(tickPhysics);
        };
        physicsFrameId = requestAnimationFrame(tickPhysics);
        Render.run(render);

        cleanupRef.current = () => {
            canvasElement.removeEventListener('pointermove', handlePointerMove);
            canvasElement.removeEventListener('pointerdown', handlePointerDown);
            canvasElement.removeEventListener('contextmenu', handleContextMenu);
            canvasElement.removeEventListener('touchmove', handleTouchMove);
            canvasElement.removeEventListener('touchstart', handleTouchStart);
            Events.off(render);
            Events.off(engine);
            Render.stop(render);
            cancelAnimationFrame(physicsFrameId);
            Composite.clear(engine.world, false);
            Engine.clear(engine);
            if (render.canvas?.parentNode) render.canvas.parentNode.removeChild(render.canvas);
            render.textures = {};
            rotateCurrentBlockRef.current = null;
        };
    };

    const earnedCredits = Math.floor(score * 5);
    const nextPreviewCells = getBlockCells(nextBlockDisplay.typeId, nextBlockDisplay.rotation);
    const nextPreviewBounds = getCellBounds(nextPreviewCells);
    const nextPreviewSet = new Set(nextPreviewCells.map(([r, c]) => r + ':' + c));
    const nextPreviewType = getBlockType(nextBlockDisplay.typeId);

    return (
        <div className="absolute inset-0 z-[300] bg-slate-950 flex items-center justify-center pointer-events-auto overflow-hidden">
            <div className="absolute top-4 left-4 sm:top-8 sm:left-8 z-[350]">
                <button onClick={() => onComplete(earnedCredits)} className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-rose-500 text-white border border-white/10 hover:border-rose-500 rounded-full font-bold transition-all shadow-lg active:scale-95 font-noto">
                    <X size={18} /> 그만하기
                </button>
            </div>

            {!isGameOver ? (
                <div className="relative z-10 flex h-full max-w-full flex-col items-center justify-center p-4">
                    <div className="mb-4 grid w-full max-w-[560px] grid-cols-3 gap-3">
                        <div className="rounded-2xl border border-white/10 bg-slate-800/80 p-3 shadow-lg backdrop-blur-md">
                            <div className="mb-1 font-noto text-xs font-bold text-slate-400">안정 높이</div>
                            <div className="font-bebas text-3xl font-black tracking-wide text-blue-400">{score.toFixed(1)}</div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-slate-800/80 p-3 text-center shadow-lg backdrop-blur-md">
                            <div className="mb-1 font-noto text-xs font-bold text-slate-400">현재 높이</div>
                            <div className="font-bebas text-3xl font-black tracking-wide text-emerald-400">{currentHeight.toFixed(1)}</div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-slate-800/80 p-3 shadow-lg backdrop-blur-md">
                            <div className="mb-2 text-center font-noto text-xs font-bold text-slate-400">다음 블록</div>
                            <div className="mx-auto grid place-content-center gap-0.5" style={{ gridTemplateColumns: 'repeat(' + nextPreviewBounds.width + ', 12px)' }}>
                                {Array.from({ length: nextPreviewBounds.width * nextPreviewBounds.height }, (_, index) => {
                                    const r = Math.floor(index / nextPreviewBounds.width);
                                    const c = index % nextPreviewBounds.width;
                                    const filled = nextPreviewSet.has(r + ':' + c);
                                    return <span key={index} className="rounded-[3px]" style={{ width: 12, height: 12, backgroundColor: filled ? nextPreviewType.color : 'transparent' }} />;
                                })}
                            </div>
                        </div>
                    </div>

                    <div
                        className="relative overflow-hidden rounded-3xl bg-sky-100 shadow-[0_0_36px_rgba(0,0,0,0.38)] touch-none"
                        style={{ width: 'min(92vw, 560px, 53vh)', aspectRatio: GAME_WIDTH + ' / ' + GAME_HEIGHT }}
                    >
                        <div ref={containerRef} className="absolute inset-0" />
                        {settleCountdown && isSettling && (
                            <div className="pointer-events-none absolute left-1/2 top-5 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-950/75 px-5 py-2 font-noto font-black text-white shadow-xl backdrop-blur-md">
                                <span className="text-xs text-amber-200">다음 블록까지</span>
                                <span className="font-bebas text-3xl leading-none text-amber-300">{settleCountdown}</span>
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => rotateCurrentBlockRef.current?.()}
                        disabled={isSettling}
                        className="mt-4 flex items-center justify-center gap-2 rounded-full border border-white/10 bg-indigo-600 px-6 py-3 font-noto font-black text-white shadow-lg shadow-indigo-600/25 transition-all hover:bg-indigo-500 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 disabled:shadow-none"
                    >
                        <RotateCw size={18} /> 회전
                    </button>

                    <p className="mt-3 text-center font-noto text-sm leading-relaxed text-slate-400">
                        위치를 맞춰 클릭하면 블록이 떨어져요. 좁은 받침대 위에서 버틴 마지막 높이가 점수예요.
                        {isSettling && <span className="block pt-1 font-bold text-amber-300">흔들려도 10초 동안 버티면 다음 블록을 놓을 수 있어요.</span>}
                    </p>
                </div>
            ) : (
                <div className="relative z-10 mx-4 flex flex-col items-center rounded-[2rem] border border-white/10 bg-slate-800 p-10 text-center shadow-2xl animate-in zoom-in-95 duration-500">
                    <h2 className="mb-2 font-noto text-5xl font-black text-rose-500 drop-shadow-lg">와르르!</h2>
                    <p className="mb-8 font-noto text-lg text-slate-300">탑이 무너졌어요. 마지막으로 안정됐던 높이가 기록됩니다.</p>
                    <div className="mb-8 flex items-center gap-4 rounded-2xl border border-blue-500/30 bg-blue-500/20 px-6 py-4">
                        <Package size={32} className="text-blue-400" />
                        <div className="text-left">
                            <div className="mb-1 font-noto text-sm font-bold text-blue-300">최종 높이 / 획득 크레딧</div>
                            <div className="font-bebas text-3xl font-black tracking-wide text-white">{score.toFixed(1)} <span className="text-xl text-slate-400">/ +{earnedCredits} CR</span></div>
                        </div>
                    </div>
                    <div className="grid w-full grid-cols-2 gap-3">
                        <button onClick={resetGame} className="flex items-center justify-center gap-2 rounded-xl bg-slate-700 py-4 font-noto font-black text-white shadow-lg transition-colors hover:bg-slate-600 active:scale-95">
                            <RotateCcw size={18} /> Retry
                        </button>
                        <button onClick={() => onComplete(earnedCredits)} className="rounded-xl bg-indigo-600 py-4 font-noto font-black text-white shadow-lg shadow-indigo-600/30 transition-colors hover:bg-indigo-500 active:scale-95">집으로 돌아가기</button>
                    </div>
                </div>
            )}
        </div>
    );
};

// --- [파트타임 선택 화면 컴포넌트] ---
const miniGames = [
  { id: 'minigame_match3', name: '과일 맞추기 (매치3)', icon: <span className="text-3xl">🍎</span>, tone: 'bg-indigo-500/20 hover:border-indigo-400' },
  { id: 'minigame_pixel_puzzle', name: 'Pixel Puzzle', icon: <Package size={30} />, tone: 'bg-amber-500/20 text-amber-400 hover:border-amber-400' },
  { id: 'minigame_gravity_tetris', name: '중력 테트리스', icon: <Move size={30} />, tone: 'bg-blue-500/20 text-blue-400 hover:border-blue-400' },
];

const GameSelection = ({ onSelect, onBack }) => {
  const [tip, setTip] = useState(null);
  const touchStart = useRef(null);

  const showName = (button, name) => {
    const rect = button.getBoundingClientRect();
    const below = rect.top < 48;
    setTip({
      name,
      left: Math.max(88, Math.min(window.innerWidth - 88, rect.left + rect.width / 2)),
      top: below ? rect.bottom + 8 : rect.top - 40,
    });
  };

  return (
    <div className="absolute inset-0 z-[300] overflow-y-auto overscroll-contain bg-slate-900 text-white font-noto"
      onScroll={() => setTip(null)} onKeyDown={e => { if (e.key === 'Escape') setTip(null); }}>
      <div className="mx-auto max-w-5xl px-5 sm:px-10" style={{ paddingTop: 'max(16px, env(safe-area-inset-top))', paddingBottom: 'max(32px, env(safe-area-inset-bottom))' }}>
        <button onClick={onBack} className="flex min-h-11 items-center gap-2 text-sm font-bold text-slate-400 hover:text-white">
          <ArrowLeft size={18} /> 돌아가기
        </button>
        <div className="mt-5 flex items-center gap-3 text-xl font-black sm:text-2xl" role="heading" aria-level="1">
          <Briefcase className="text-amber-400" size={25} /> 무린이 파트타임
        </div>
        <div className="mt-7 grid grid-cols-[repeat(auto-fill,64px)] gap-3 sm:grid-cols-[repeat(auto-fill,72px)] sm:gap-4">
          {miniGames.map(game => (
            <button key={game.id} aria-label={game.name}
              className={`grid aspect-square w-full touch-manipulation cursor-pointer place-items-center rounded-2xl border border-white/10 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white active:scale-95 ${game.tone}`}
              onPointerEnter={e => { if (e.pointerType !== 'touch') showName(e.currentTarget, game.name); }}
              onPointerLeave={() => setTip(null)}
              onFocus={e => { if (e.target.matches(':focus-visible')) showName(e.currentTarget, game.name); }}
              onBlur={() => setTip(null)}
              onPointerDown={e => {
                touchStart.current = e.pointerType === 'touch' ? performance.now() : null;
                if (e.pointerType === 'touch') showName(e.currentTarget, game.name);
              }}
              onPointerCancel={() => { touchStart.current = null; setTip(null); }}
              onClick={e => {
                const held = touchStart.current !== null && performance.now() - touchStart.current >= 400;
                touchStart.current = null;
                if (!held || e.detail === 0) onSelect(game.id);
              }}>
              {game.icon}
            </button>
          ))}
        </div>
      </div>
      {tip && <span aria-hidden="true" className="pointer-events-none fixed z-10 flex h-8 max-w-[168px] -translate-x-1/2 items-center whitespace-nowrap rounded-lg bg-white px-3 text-xs font-bold text-slate-900 shadow-lg"
        style={{ left: tip.left, top: tip.top }}>{tip.name}</span>}
    </div>
  );
};
export { GameSelection, GravityTetrisGame, Match3Game, PixelPuzzleGame };
