"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Volume2, 
  VolumeX, 
  HelpCircle, 
  X,
  Check,
  RotateCcw
} from "lucide-react";
import Preloader from "./Preloader";

// --- Game Settings ---
const TOTAL_ROUNDS = 5;

type Difficulty = "easy" | "medium" | "hard";

interface DifficultyConfig {
  label: string;
  desc: string;
  memorizeMs: number; // how long the target is shown
  sMin: number;
  sRange: number;
  vMin: number;
  vRange: number;
}

const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  easy:   { label: "EASY",   desc: "5s glimpse · soft, vivid colors", memorizeMs: 5000, sMin: 40, sRange: 60, vMin: 40, vRange: 60 },
  medium: { label: "MEDIUM", desc: "3s glimpse · wider color range",  memorizeMs: 3000, sMin: 20, sRange: 80, vMin: 25, vRange: 75 },
  hard:   { label: "HARD",   desc: "1.8s glimpse · any color",        memorizeMs: 1800, sMin: 10, sRange: 90, vMin: 15, vRange: 85 },
};

const BEST_SCORE_KEY = "chromatiq-best";

// Qualitative feedback for a single round score (out of 10)
function getFeedback(score: number) {
  if (score >= 9) return "Perfect";
  if (score >= 7.5) return "Excellent";
  if (score >= 5.5) return "Close";
  if (score >= 3) return "Off";
  return "Way off";
}

// --- Color Space Conversions & CIEDE2000 Mathematics ---
function hsvToRgb(h: number, s: number, v: number) {
  s /= 100;
  v /= 100;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h >= 0 && h < 60) { r = c; g = x; }
  else if (h >= 60 && h < 120) { r = x; g = c; }
  else if (h >= 120 && h < 180) { g = c; b = x; }
  else if (h >= 180 && h < 240) { g = x; b = c; }
  else if (h >= 240 && h < 300) { r = x; b = c; }
  else if (h >= 300 && h < 360) { r = c; b = x; }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255)
  };
}

function rgbToXyz(r: number, g: number, b: number) {
  let rL = r / 255;
  let gL = g / 255;
  let bL = b / 255;
  rL = rL > 0.04045 ? Math.pow((rL + 0.055) / 1.055, 2.4) : rL / 12.92;
  gL = gL > 0.04045 ? Math.pow((gL + 0.055) / 1.055, 2.4) : gL / 12.92;
  bL = bL > 0.04045 ? Math.pow((bL + 0.055) / 1.055, 2.4) : bL / 12.92;
  rL *= 100;
  gL *= 100;
  bL *= 100;
  const x = rL * 0.4124 + gL * 0.3576 + bL * 0.1805;
  const y = rL * 0.2126 + gL * 0.7152 + bL * 0.0722;
  const z = rL * 0.0193 + gL * 0.1192 + bL * 0.9505;
  return { x, y, z };
}

function xyzToLab(x: number, y: number, z: number) {
  const xn = 95.047;
  const yn = 100.0;
  const zn = 108.883;
  let fX = x / xn;
  let fY = y / yn;
  let fZ = z / zn;
  const eps = 216 / 24389;
  const kappa = 24389 / 27;
  fX = fX > eps ? Math.pow(fX, 1/3) : (kappa * fX + 16) / 116;
  fY = fY > eps ? Math.pow(fY, 1/3) : (kappa * fY + 16) / 116;
  fZ = fZ > eps ? Math.pow(fZ, 1/3) : (kappa * fZ + 16) / 116;
  const l = 116 * fY - 16;
  const a = 500 * (fX - fY);
  const b = 200 * (fY - fZ);
  return { l, a, b };
}

function hsvToLab(h: number, s: number, v: number) {
  const rgb = hsvToRgb(h, s, v);
  const xyz = rgbToXyz(rgb.r, rgb.g, rgb.b);
  return xyzToLab(xyz.x, xyz.y, xyz.z);
}

function deltaE2000(l1: number, a1: number, b1: number, l2: number, a2: number, b2: number) {
  const rad2deg = 180 / Math.PI;
  const deg2rad = Math.PI / 180;
  
  const avgL = (l1 + l2) / 2;
  const c1 = Math.sqrt(a1 * a1 + b1 * b1);
  const c2 = Math.sqrt(a2 * a2 + b2 * b2);
  const avgC = (c1 + c2) / 2;
  
  const g = 0.5 * (1 - Math.sqrt(Math.pow(avgC, 7) / (Math.pow(avgC, 7) + Math.pow(25, 7))));
  
  const a1p = a1 * (1 + g);
  const a2p = a2 * (1 + g);
  
  const c1p = Math.sqrt(a1p * a1p + b1 * b1);
  const c2p = Math.sqrt(a2p * a2p + b2 * b2);
  const avgCp = (c1p + c2p) / 2;
  
  let h1p = Math.atan2(b1, a1p) * rad2deg;
  if (h1p < 0) h1p += 360;
  let h2p = Math.atan2(b2, a2p) * rad2deg;
  if (h2p < 0) h2p += 360;
  
  const avgHp = Math.abs(h1p - h2p) > 180
    ? (h1p + h2p + 360) / 2
    : (h1p + h2p) / 2;

  const t = 1 - 0.17 * Math.cos((avgHp - 30) * deg2rad)
            + 0.24 * Math.cos(2 * avgHp * deg2rad)
            + 0.32 * Math.cos((3 * avgHp + 6) * deg2rad)
            - 0.20 * Math.cos((4 * avgHp - 63) * deg2rad);
  
  let dhp = h2p - h1p;
  if (Math.abs(dhp) > 180) {
    if (h2p <= h1p) dhp += 360;
    else dhp -= 360;
  }
  
  const dLp = l2 - l1;
  const dCp = c2p - c1p;
  const dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin((dhp / 2) * deg2rad);
  
  const sL = 1 + (0.015 * Math.pow(avgL - 50, 2)) / Math.sqrt(20 + Math.pow(avgL - 50, 2));
  const sC = 1 + 0.045 * avgCp;
  const sH = 1 + 0.015 * avgCp * t;
  
  const dTheta = 30 * Math.exp(-Math.pow((avgHp - 275) / 25, 2));
  const rC = 2 * Math.sqrt(Math.pow(avgCp, 7) / (Math.pow(avgCp, 7) + Math.pow(25, 7)));
  const rT = -rC * Math.sin(2 * dTheta * deg2rad);
  
  const kL = 1;
  const kC = 1;
  const kH = 1;
  
  const fL = dLp / (kL * sL);
  const fC = dCp / (kC * sC);
  const fH = dHp / (kH * sH);
  
  const de = Math.sqrt(fL * fL + fC * fC + fH * fH + rT * fC * fH);
  return de;
}

// --- HSV to HSL / CSS Helpers ---
function hsvToHsl(h: number, s: number, v: number) {
  const lVal = (v / 100) * (1 - (s / 100) / 2);
  let sVal = 0;
  if (lVal > 0 && lVal < 1) {
    sVal = (v / 100 - lVal) / Math.min(lVal, 1 - lVal);
  }
  return {
    h: h,
    s: Math.round(sVal * 100),
    l: Math.round(lVal * 100),
  };
}

function hsvToCss(h: number, s: number, v: number) {
  const hsl = hsvToHsl(h, s, v);
  return `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
}

// --- Audio Synthesizer Hook ---
function useGameAudio() {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [muted, setMuted] = useState(false);

  const initCtx = useCallback(() => {
    if (muted) return;
    if (!audioCtxRef.current) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new Ctor();
    }
    if (audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume();
    }
  }, [muted]);

  const playSnappyClick = useCallback(() => {
    if (muted) return;
    try {
      initCtx();
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = "triangle";
      osc.frequency.setValueAtTime(450, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.08);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } catch (e) {}
  }, [initCtx, muted]);

  const playRapidTick = useCallback(() => {
    if (muted) return;
    try {
      initCtx();
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = "sine";
      osc.frequency.setValueAtTime(1000, ctx.currentTime);
      gain.gain.setValueAtTime(0.015, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.02);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.02);
    } catch (e) {}
  }, [initCtx, muted]);

  const playChime = useCallback(() => {
    if (muted) return;
    try {
      initCtx();
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      
      const freqs = [440, 554.37, 659.25, 880];
      const now = ctx.currentTime;
      
      freqs.forEach((freq, index) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + index * 0.06);
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(0.04, now + index * 0.06 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.06 + 0.4);
        
        osc.connect(gain);
        gain.connect(ctx.destination);
        
        osc.start(now + index * 0.06);
        osc.stop(now + index * 0.06 + 0.4);
      });
    } catch (e) {
      console.warn("Audio playChime error:", e);
    }
  }, [initCtx, muted]);

  const playSlide = useCallback(() => {
    if (muted) return;
    try {
      initCtx();
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = "triangle";
      osc.frequency.setValueAtTime(130, now);
      gain.gain.setValueAtTime(0.02, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start();
      osc.stop(now + 0.03);
    } catch (e) {
      console.warn("Audio playSlide error:", e);
    }
  }, [initCtx, muted]);

  return { playSnappyClick, playRapidTick, playChime, playSlide, muted, setMuted };
}

// --- CIEDE2000 Score Calculation ---
function calculateScore(
  target: { h: number; s: number; v: number },
  guess: { h: number; s: number; v: number }
) {
  const labTarget = hsvToLab(target.h, target.s, target.v);
  const labGuess = hsvToLab(guess.h, guess.s, guess.v);
  
  const de = deltaE2000(labTarget.l, labTarget.a, labTarget.b, labGuess.l, labGuess.a, labGuess.b);
  
  const hDiff = Math.abs(target.h - guess.h);
  const circHDiff = Math.min(hDiff, 360 - hDiff);
  
  const sDiff = Math.abs(target.s - guess.s);
  const vDiff = Math.abs(target.v - guess.v);

  // Sigmoid curve: de=0 -> 10, de=5 -> ~9.3, de=15 -> ~6.2, de=25 -> ~2.7, de=40 -> ~0.4
  // Midpoint at de=18, steepness 5.5 gives good spread
  const rawScore = 10 / (1 + Math.exp((de - 18) / 5.5));

  // Severe penalty for missing hue on vivid/saturated colors
  let huePenalty = 0;
  const chroma = Math.min(target.s, target.v) / 100;
  if (chroma > 0.3 && circHDiff > 15) {
    huePenalty = Math.min(4, chroma * (circHDiff - 15) / 15);
  }

  // Recovery bonus for nailing the hue perfectly
  let hueBonus = 0;
  if (circHDiff <= 5) {
    hueBonus = 0.8 * (1 - circHDiff / 5) * chroma;
  }

  let finalScore = rawScore - huePenalty + hueBonus;
  finalScore = Math.max(0, Math.min(10, finalScore));

  return {
    score: Math.round(finalScore * 100) / 100,
    hDiff: Math.round(circHDiff),
    sDiff: Math.round(sDiff),
    vDiff: Math.round(vDiff),
  };
}

interface RoundHistory {
  roundNum: number;
  target: { h: number; s: number; v: number };
  guess: { h: number; s: number; v: number };
  score: number;
  hDiff: number;
  sDiff: number;
  vDiff: number;
}

// --- Custom Vertical Slider Component ---
function VerticalSlider({
  value,
  max,
  onChange,
  gradient,
  label,
  ariaLabel,
  thumbColor,
  unit = "",
}: {
  value: number;
  max: number;
  onChange: (v: number) => void;
  gradient: string;
  label: string;
  ariaLabel: string;
  thumbColor: string;
  unit?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);
  const [active, setActive] = useState(false);

  const computeValue = useCallback(
    (clientY: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      // Top of track = max value, bottom = 0
      const ratio = 1 - Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      onChange(Math.round(ratio * max));
    },
    [max, onChange]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      isDragging.current = true;
      setActive(true);
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      computeValue(e.clientY);
    },
    [computeValue]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isDragging.current) return;
      computeValue(e.clientY);
    },
    [computeValue]
  );

  const onPointerUp = useCallback(() => {
    isDragging.current = false;
    setActive(false);
  }, []);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      let next = value;
      switch (e.key) {
        case "ArrowUp":
        case "ArrowRight":
          next = Math.min(max, value + 1);
          break;
        case "ArrowDown":
        case "ArrowLeft":
          next = Math.max(0, value - 1);
          break;
        case "PageUp":
          next = Math.min(max, value + 10);
          break;
        case "PageDown":
          next = Math.max(0, value - 10);
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = max;
          break;
        default:
          return;
      }
      e.preventDefault();
      onChange(next);
    },
    [value, max, onChange]
  );

  const frac = value / max;
  // Position the thumb's bottom edge so it stays fully on the track at both
  // extremes (0 → sits at the bottom, max → sits at the top, never clipped).
  const thumbBottom = `calc((100% - 28px) * ${frac})`;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="relative w-11 h-full cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
      style={{ background: gradient, touchAction: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      {/* Channel label */}
      <span className="absolute top-2 left-1/2 -translate-x-1/2 text-[10px] font-mono font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] pointer-events-none select-none">
        {label}
      </span>

      {/* Thumb — a swatch of the colour currently being produced */}
      <div
        className="absolute left-1/2 -translate-x-1/2 h-7 w-7 rounded-full border-2 border-white pointer-events-none shadow-lg transition-transform"
        style={{
          bottom: thumbBottom,
          backgroundColor: thumbColor,
          transform: `translateX(-50%) scale(${active ? 1.12 : 1})`,
        }}
      />

      {/* Live value readout — appears while dragging or focused */}
      {active && (
        <div
          className="absolute left-full ml-2 z-50 px-2 py-1 rounded-md bg-black/85 backdrop-blur-sm text-white font-mono text-xs font-bold tabular-nums shadow-lg pointer-events-none whitespace-nowrap"
          style={{
            bottom: thumbBottom,
            transform: "translateY(calc(14px - 50%))",
          }}
        >
          {value}
          {unit}
        </div>
      )}
    </div>
  );
}

export default function ColorMemoryGame() {
  const { playSnappyClick, playRapidTick, playChime, playSlide, muted, setMuted } = useGameAudio();

  const [isLoaderDone, setIsLoaderDone] = useState(false);
  const [gameState, setGameState] = useState<"start" | "ready" | "memorize" | "guess" | "result" | "summary">("start");
  const [difficulty, setDifficulty] = useState<Difficulty>("easy");
  const [bestScores, setBestScores] = useState<Record<Difficulty, number>>({ easy: 0, medium: 0, hard: 0 });
  const [isNewBest, setIsNewBest] = useState(false);
  const [round, setRound] = useState(1);
  const [targetColor, setTargetColor] = useState({ h: 0, s: 0, v: 0 });
  const [guessColor, setGuessColor] = useState({ h: 180, s: 50, v: 50 });
  
  const [countdown, setCountdown] = useState(100);
  const [readyStep, setReadyStep] = useState(0); // 0: READY, 1: SET, 2: GO
  const [roundsHistory, setRoundsHistory] = useState<RoundHistory[]>([]);
  const [showHelp, setShowHelp] = useState(false);

  const lastSlideTime = useRef(0);
  const triggerSlideSound = () => {
    const now = Date.now();
    if (now - lastSlideTime.current > 70) {
      playSlide();
      lastSlideTime.current = now;
    }
  };

  // Load persisted best scores once on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(BEST_SCORE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        // Syncing client-only persisted state after mount (avoids SSR hydration mismatch)
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setBestScores((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      /* ignore malformed storage */
    }
  }, []);

  const generateNewTarget = useCallback(() => {
    const cfg = DIFFICULTIES[difficulty];
    setTargetColor({
      h: Math.floor(Math.random() * 360),
      s: Math.floor(Math.random() * cfg.sRange) + cfg.sMin,
      v: Math.floor(Math.random() * cfg.vRange) + cfg.vMin,
    });
    setGuessColor({ h: 180, s: 50, v: 50 });
  }, [difficulty]);

  const startRound = useCallback((roundNumber: number) => {
    setRound(roundNumber);
    generateNewTarget();
    setCountdown(100);
    setReadyStep(0);
    setGameState("ready");
    playSnappyClick();
  }, [generateNewTarget, playSnappyClick]);

  // Ready, Set, Go sequence (1 second per state)
  useEffect(() => {
    if (gameState !== "ready") return;

    const setTimer = setTimeout(() => {
      setReadyStep(1);
      playSnappyClick();
    }, 1000);

    const goTimer = setTimeout(() => {
      setReadyStep(2);
      playSnappyClick();
    }, 2000);

    const startMemorizeTimer = setTimeout(() => {
      setGameState("memorize");
    }, 3000);

    return () => {
      clearTimeout(setTimer);
      clearTimeout(goTimer);
      clearTimeout(startMemorizeTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState]);

  // Smooth countdown over 5 seconds (5000ms) from 100 to 0 (50ms interval)
  useEffect(() => {
    if (gameState !== "memorize") return;

    playRapidTick();

    if (countdown === 0) {
      // Transition to the guess phase once the memorize timer elapses
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setGameState("guess");
      return;
    }

    const tickMs = DIFFICULTIES[difficulty].memorizeMs / 100;
    const timer = setTimeout(() => {
      setCountdown((prev) => prev - 1);
    }, tickMs);

    return () => clearTimeout(timer);
  }, [gameState, countdown, playRapidTick, difficulty]);

  const handleSubmit = () => {
    playChime();
    const stats = calculateScore(targetColor, guessColor);
    const newRecord: RoundHistory = {
      roundNum: round,
      target: targetColor,
      guess: guessColor,
      score: stats.score,
      hDiff: stats.hDiff,
      sDiff: stats.sDiff,
      vDiff: stats.vDiff,
    };
    setRoundsHistory((prev) => [...prev, newRecord]);
    setGameState("result");
  };

  const nextAction = () => {
    if (round < TOTAL_ROUNDS) {
      startRound(round + 1);
    } else {
      // Final round complete — settle best score before showing the summary
      const finalTotal = roundsHistory.reduce((acc, curr) => acc + curr.score, 0);
      const prevBest = bestScores[difficulty] ?? 0;
      if (finalTotal > prevBest) {
        setIsNewBest(true);
        const next = { ...bestScores, [difficulty]: finalTotal };
        setBestScores(next);
        try {
          localStorage.setItem(BEST_SCORE_KEY, JSON.stringify(next));
        } catch {
          /* ignore storage failures */
        }
      } else {
        setIsNewBest(false);
      }
      setGameState("summary");
    }
  };

  const restartGame = () => {
    setRoundsHistory([]);
    startRound(1);
  };

  const totalScore = roundsHistory.reduce((acc, curr) => acc + curr.score, 0);

  // String formatting helper for timer (e.g. 099, 008, 100)
  const formatTimer = (num: number) => {
    return String(num).padStart(3, "0");
  };

  return (
    <div className="relative flex flex-col items-center justify-center min-h-screen w-full max-w-5xl mx-auto px-4 py-6 text-white font-sans antialiased bg-black selection:bg-neutral-800">
      
      {/* Top Header Panel */}
      <header className="w-full flex items-center justify-between mb-8 px-2 z-10">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs tracking-widest text-neutral-500 uppercase font-semibold">
            CHROMATIQ
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowHelp(true)}
            className="portfolio-icon-btn p-2 rounded-lg bg-neutral-900 border border-neutral-850 text-neutral-400 focus:outline-none"
            aria-label="How to play"
          >
            <HelpCircle className="h-4.5 w-4.5" />
          </button>
          <button
            onClick={() => setMuted((prev) => !prev)}
            className="portfolio-icon-btn p-2 rounded-lg bg-neutral-900 border border-neutral-850 text-neutral-400 focus:outline-none"
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {muted ? <VolumeX className="h-4.5 w-4.5" /> : <Volume2 className="h-4.5 w-4.5" />}
          </button>
        </div>
      </header>

      {/* Main Board */}
      <main className="w-full flex-1 flex flex-col items-center justify-center z-10">
        
        {/* Help / Instructions Modal */}
        <AnimatePresence>
          {showHelp && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            >
              <motion.div 
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                className="bg-zinc-950 border border-neutral-800 rounded-2xl p-6 max-w-md w-full relative shadow-2xl"
              >
                <button 
                  onClick={() => setShowHelp(false)}
                  className="portfolio-icon-btn absolute top-4 right-4 text-neutral-400 focus:outline-none"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
                <h3 className="font-mono uppercase tracking-wider text-xs mb-4 border-b border-neutral-900 pb-2 font-bold text-neutral-200">How to Play</h3>
                <ol className="list-decimal list-inside space-y-3 text-sm text-neutral-400">
                  <li>Memorize the target color shown during the countdown.</li>
                  <li>Recreate the color using the vertical sliders flush against the left edge (Hue, Saturation, Brightness).</li>
                  <li>Submit your guess by clicking the white bullseye button in the bottom right corner.</li>
                  <li>Perform this over 5 rounds to calculate your final score out of 50.</li>
                </ol>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          
          {/* 1. START STATE (Clean Start Game Button centered on Pitch Black background) */}
          {gameState === "start" && (
            <motion.div
              key="start"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center gap-8"
            >
              {/* Difficulty selector */}
              <div className="flex flex-col items-center gap-3">
                <span className="font-mono text-[10px] uppercase tracking-widest text-neutral-600 font-bold">
                  Difficulty
                </span>
                <div className="flex gap-2">
                  {(["easy", "medium", "hard"] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      onClick={() => {
                        setDifficulty(d);
                        playSnappyClick();
                      }}
                      aria-pressed={difficulty === d}
                      className={`px-5 py-2.5 rounded-md font-mono text-xs uppercase tracking-widest font-bold border transition-colors focus:outline-none ${
                        difficulty === d
                          ? "bg-white text-black border-white"
                          : "bg-neutral-900 text-neutral-400 border-neutral-800 hover:border-neutral-600"
                      }`}
                    >
                      {DIFFICULTIES[d].label}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[10px] tracking-wide text-neutral-600 h-3">
                  {DIFFICULTIES[difficulty].desc}
                </span>
              </div>

              <button
                onClick={() => startRound(1)}
                className="portfolio-btn px-10 py-4.5 font-mono tracking-widest uppercase text-sm font-bold focus:outline-none"
              >
                Start Game
              </button>

              {bestScores[difficulty] > 0 && (
                <span className="font-mono text-[10px] uppercase tracking-widest text-neutral-500 font-semibold">
                  Best · {DIFFICULTIES[difficulty].label} — {bestScores[difficulty].toFixed(1)}/50
                </span>
              )}
            </motion.div>
          )}

          {/* 2. READY, SET, GO STATE */}
          {gameState === "ready" && (
            <motion.div
              key="ready"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 1, transition: { duration: 0 } }}
              className="relative w-[92vw] max-w-5xl aspect-[4/3] lg:aspect-[16/10] rounded-3xl flex items-center justify-center shadow-2xl shadow-white/5 border border-white/5 transition-colors duration-200"
              style={{
                backgroundColor: readyStep === 2 ? hsvToCss(targetColor.h, targetColor.s, targetColor.v) : "#ffffff"
              }}
            >
              <span className="text-xs font-mono uppercase tracking-widest absolute top-6 left-6 text-black font-semibold">
                {round}/{TOTAL_ROUNDS}
              </span>
              <span className="text-xs font-mono uppercase tracking-widest absolute top-6 right-6 text-black font-semibold">
                {DIFFICULTIES[difficulty].label}
              </span>
              
              <h2 
                className="text-6xl md:text-8xl font-black tracking-wider uppercase select-none transition-colors duration-200 text-black"
              >
                {readyStep === 0 ? "READY" : readyStep === 1 ? "SET" : "GO"}
              </h2>
            </motion.div>
          )}

          {/* 3. MEMORIZE PHASE */}
          {gameState === "memorize" && (
            <motion.div
              key="memorize"
              initial={{ opacity: 1 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="relative w-[92vw] max-w-5xl aspect-[4/3] lg:aspect-[16/10] rounded-3xl flex items-center justify-center shadow-2xl shadow-white/5 border border-white/5 overflow-hidden"
              style={{ backgroundColor: hsvToCss(targetColor.h, targetColor.s, targetColor.v) }}
            >
              {/* Round stats */}
              <span 
                className="text-xs font-mono uppercase tracking-widest absolute top-6 left-6 font-bold select-none text-white drop-shadow-[0_1.5px_1.5px_rgba(0,0,0,0.8)]"
              >
                {round}/{TOTAL_ROUNDS}
              </span>

              {/* Countdown panel (Top Right) - Strictly 3 Digits format */}
              <div className="absolute top-6 right-8 flex flex-col items-end select-none">
                <span className="text-5xl md:text-6xl font-bold leading-none tracking-tighter tabular-nums text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.8)]">
                  {formatTimer(countdown)}
                </span>
              </div>
            </motion.div>
          )}

          {/* 4. GUESS/RE-CREATION PHASE */}
          {gameState === "guess" && (
            <motion.div
              key="guess"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="relative w-[92vw] max-w-5xl aspect-[4/3] lg:aspect-[16/10] rounded-3xl border border-white/5 flex shadow-2xl shadow-white/5 overflow-hidden"
              style={{ backgroundColor: hsvToCss(guessColor.h, guessColor.s, guessColor.v) }}
            >
              {/* Text overlays clear of sliders with strong drop shadow */}
              <span className="text-xs font-mono uppercase tracking-widest absolute top-6 left-[120px] font-bold text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.85)] z-30 select-none">
                {round}/{TOTAL_ROUNDS}
              </span>
              <span className="text-xs font-mono uppercase tracking-widest absolute top-6 right-6 font-bold text-white drop-shadow-[0_2px_2px_rgba(0,0,0,0.85)] z-30 select-none">
                {DIFFICULTIES[difficulty].label}
              </span>

              {/* Custom vertical sliders flush at left edge */}
              <div className="flex h-full z-20" style={{ touchAction: "none" }}>
                
                {/* Hue Track — gradient must map top=359(red) down through magenta, blue, cyan, green, yellow to bottom=0(red) */}
                <VerticalSlider
                  value={guessColor.h}
                  max={359}
                  label="H"
                  ariaLabel="Hue"
                  unit="°"
                  thumbColor={hsvToCss(guessColor.h, guessColor.s, guessColor.v)}
                  onChange={(v) => {
                    setGuessColor((prev) => ({ ...prev, h: v }));
                    triggerSlideSound();
                  }}
                  gradient="linear-gradient(to bottom, #ff0000, #ff00ff, #0000ff, #00ffff, #00ff00, #ffff00, #ff0000)"
                />

                {/* Saturation Track */}
                <VerticalSlider
                  value={guessColor.s}
                  max={100}
                  label="S"
                  ariaLabel="Saturation"
                  unit="%"
                  thumbColor={hsvToCss(guessColor.h, guessColor.s, guessColor.v)}
                  onChange={(v) => {
                    setGuessColor((prev) => ({ ...prev, s: v }));
                    triggerSlideSound();
                  }}
                  gradient={`linear-gradient(to bottom, ${hsvToCss(guessColor.h, 100, guessColor.v)}, ${hsvToCss(guessColor.h, 0, guessColor.v)})`}
                />

                {/* Brightness Track */}
                <VerticalSlider
                  value={guessColor.v}
                  max={100}
                  label="B"
                  ariaLabel="Brightness"
                  unit="%"
                  thumbColor={hsvToCss(guessColor.h, guessColor.s, guessColor.v)}
                  onChange={(v) => {
                    setGuessColor((prev) => ({ ...prev, v: v }));
                    triggerSlideSound();
                  }}
                  gradient={`linear-gradient(to bottom, ${hsvToCss(guessColor.h, guessColor.s, 100)}, ${hsvToCss(guessColor.h, guessColor.s, 0)})`}
                />

              </div>

              {/* Submit Guess Button */}
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={handleSubmit}
                className="absolute bottom-6 right-6 h-14 w-14 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-2xl transition-all focus:outline-none z-20 border border-neutral-200"
                title="Submit guess"
              >
                <Check className="h-6 w-6 stroke-[2.5]" />
              </motion.button>
            </motion.div>
          )}

          {/* 5. ROUND RESULTS STATE */}
          {gameState === "result" && roundsHistory.length > 0 && (() => {
            const lastRound = roundsHistory[roundsHistory.length - 1];
            return (
            <motion.div
              key="result"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="w-full max-w-3xl flex flex-col gap-8"
            >
              {/* Score header */}
              <div className="text-center">
                <span className="text-neutral-600 text-[10px] font-mono uppercase tracking-widest block mb-3 font-bold">
                  ROUND {round} OF {TOTAL_ROUNDS}
                </span>
                <div className="flex items-baseline justify-center gap-1.5">
                  <span className="text-7xl md:text-8xl font-bold tracking-tight text-white font-mono">
                    {lastRound.score.toFixed(2)}
                  </span>
                  <span className="text-neutral-600 font-mono text-lg font-semibold">
                    / 10
                  </span>
                </div>
                <span className="mt-3 inline-block font-mono text-xs uppercase tracking-widest text-neutral-400 font-bold">
                  {getFeedback(lastRound.score)}
                </span>
              </div>

              {/* Color Comparison Block — vertical split on mobile, horizontal on desktop */}
              <div className="w-full aspect-[2.2] rounded-2xl overflow-hidden relative shadow-xl">
                {/* Left Half: Target */}
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundColor: hsvToCss(lastRound.target.h, lastRound.target.s, lastRound.target.v),
                    clipPath: "polygon(0 0, 50% 0, 50% 100%, 0 100%)"
                  }}
                />
                {/* Right Half: Guess */}
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundColor: hsvToCss(lastRound.guess.h, lastRound.guess.s, lastRound.guess.v),
                    clipPath: "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)"
                  }}
                />
                {/* Center divider */}
                <div className="absolute inset-y-0 left-1/2 w-px bg-black/40" />

                {/* Labels bottom */}
                <span className="absolute bottom-4 left-5 bg-black/50 backdrop-blur-sm px-3 py-1 rounded text-[10px] font-mono uppercase tracking-wider text-white/90 select-none">
                  Target
                </span>
                <span className="absolute bottom-4 right-5 bg-black/50 backdrop-blur-sm px-3 py-1 rounded text-[10px] font-mono uppercase tracking-wider text-white/90 select-none">
                  Your Guess
                </span>
              </div>

              {/* Stat Cards */}
              <div className="grid grid-cols-3 gap-3">
                <div className="py-5 rounded-xl bg-neutral-900/80 border border-neutral-800/60 text-center">
                  <span className="block text-neutral-500 text-[10px] font-mono uppercase tracking-wider mb-1.5">
                    Hue Off
                  </span>
                  <span className="text-2xl font-mono font-bold text-white tabular-nums">
                    {lastRound.hDiff}°
                  </span>
                </div>
                <div className="py-5 rounded-xl bg-neutral-900/80 border border-neutral-800/60 text-center">
                  <span className="block text-neutral-500 text-[10px] font-mono uppercase tracking-wider mb-1.5">
                    Sat Off
                  </span>
                  <span className="text-2xl font-mono font-bold text-white tabular-nums">
                    {lastRound.sDiff}%
                  </span>
                </div>
                <div className="py-5 rounded-xl bg-neutral-900/80 border border-neutral-800/60 text-center">
                  <span className="block text-neutral-500 text-[10px] font-mono uppercase tracking-wider mb-1.5">
                    Bright Off
                  </span>
                  <span className="text-2xl font-mono font-bold text-white tabular-nums">
                    {lastRound.vDiff}%
                  </span>
                </div>
              </div>

              {/* Next Round Button */}
              <div className="flex justify-center">
                <button
                  onClick={nextAction}
                  className="portfolio-btn px-12 py-4 font-mono tracking-widest uppercase text-xs font-bold focus:outline-none"
                >
                  {round < TOTAL_ROUNDS ? "Next Round" : "View Final Results"}
                </button>
              </div>
            </motion.div>
            );
          })()}

          {/* 6. SUMMARY / GAME OVER STATE */}
          {gameState === "summary" && (
            <motion.div
              key="summary"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="w-full max-w-3xl flex flex-col gap-8"
            >
              {/* Big centered total score */}
              <div className="text-center py-8">
                <span className="text-neutral-600 text-[10px] font-mono uppercase tracking-widest block mb-4 font-bold">
                  Game Over · {DIFFICULTIES[difficulty].label}
                </span>
                <div className="flex items-baseline justify-center gap-2">
                  <span className="text-8xl md:text-9xl font-bold tracking-tight text-white font-mono">
                    {totalScore.toFixed(1)}
                  </span>
                  <span className="text-neutral-600 font-mono text-xl font-semibold">
                    / 50
                  </span>
                </div>
                {isNewBest ? (
                  <span className="mt-4 inline-block font-mono text-xs uppercase tracking-widest text-white font-bold">
                    ★ New Best Score
                  </span>
                ) : (
                  bestScores[difficulty] > 0 && (
                    <span className="mt-4 inline-block font-mono text-[10px] uppercase tracking-widest text-neutral-500 font-semibold">
                      Best — {bestScores[difficulty].toFixed(1)}/50
                    </span>
                  )
                )}
              </div>

              {/* Round cards */}
              <div className="grid grid-cols-5 gap-3">
                {roundsHistory.map((r, index) => (
                  <div key={index} className="rounded-xl border border-neutral-800/60 overflow-hidden bg-neutral-900/50">
                    {/* Color comparison mini block */}
                    <div className="flex h-16">
                      <div className="flex-1" style={{ backgroundColor: hsvToCss(r.target.h, r.target.s, r.target.v) }} />
                      <div className="flex-1" style={{ backgroundColor: hsvToCss(r.guess.h, r.guess.s, r.guess.v) }} />
                    </div>
                    {/* Score */}
                    <div className="px-2 py-3 text-center">
                      <span className="text-neutral-600 text-[9px] font-mono uppercase tracking-wider block mb-1">R{r.roundNum}</span>
                      <span className="text-lg font-mono font-bold text-white tabular-nums">{r.score.toFixed(1)}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Play Again Button */}
              <div className="flex justify-center mt-2">
                <button
                  onClick={restartGame}
                  className="portfolio-btn px-12 py-4 font-mono tracking-widest uppercase text-xs font-bold flex items-center justify-center gap-2 focus:outline-none"
                >
                  <RotateCcw className="h-4 w-4" />
                  Play Again
                </button>
              </div>
            </motion.div>
          )}

        </AnimatePresence>
      </main>

      {!isLoaderDone && (
        <Preloader onHidden={() => setIsLoaderDone(true)} />
      )}
    </div>
  );
}
