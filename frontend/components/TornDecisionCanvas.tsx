"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";

export interface ShardData {
  id: number;
  col: number;
  row: number;
  name: string;
  tag: string;
  subtitle: string;
  question: string;
  bullets: string[];
}

export const SHARDS_DATA: ShardData[] = [
  {
    id: 0,
    col: 0,
    row: 0,
    name: "Assumptions",
    tag: "01 / PREMISE",
    subtitle: "Untested foundation",
    question: "What are we taking as obvious fact that has never been measured?",
    bullets: [
      "Premise: Cloud migration reduces infrastructure spend within 12 months.",
      "Egress volume and snapshot storage overhead are assumed zero-cost.",
      "Dual-run transition expenses are omitted from cumulative financial models.",
      "Operational cognitive load on a 3-person SRE team is taken as negligible.",
    ],
  },
  {
    id: 1,
    col: 1,
    row: 0,
    name: "Evidence",
    tag: "02 / EMPIRICAL",
    subtitle: "Vendor-sourced skew",
    question: "Is our evidence firsthand telemetry or promotional benchmarks?",
    bullets: [
      "Current on-premise hardware write IOPS peak at 8,200 of 9,000 GP3 limit.",
      "Vendor case studies reflect read-heavy stateless workloads, not write sagas.",
      "Historical query profile confirms 65% catalog lookups, 35% transactional writes.",
      "No internal proof exists that microservices reduce latency on shared ledgers.",
    ],
  },
  {
    id: 2,
    col: 2,
    row: 0,
    name: "Blind spots",
    tag: "03 / GAPS",
    subtitle: "Unresolved dependencies",
    question: "What cutover rollback protocol is completely unestablished?",
    bullets: [
      "No 3-year cumulative operating budget established for managed Kafka clusters.",
      "RBI & DPDP Act Data Localization norms for distributed event logs unreviewed.",
      "Rollback window during quarterly peak release introduces systemic downtime.",
      "Split-brain partition recovery protocol for multi-region state is missing.",
    ],
  },
  {
    id: 3,
    col: 0,
    row: 1,
    name: "Bias",
    tag: "04 / HEURISTICS",
    subtitle: "Sunk cost & comfort",
    question: "Are we choosing technology for fit or because the team likes writing it?",
    bullets: [
      "Sunk Cost Fallacy: 3 weeks spent prototyping Go Kafka consumer drives advocacy.",
      "Status Quo Bias vs Bandwagon Effect: 'Swiggy & Razorpay run microservices'.",
      "Overconfidence bias around zero-downtime database cutover timelines.",
      "Team preferences are treated as architectural justifications in meetings.",
    ],
  },
  {
    id: 4,
    col: 1,
    row: 1,
    name: "Trade-offs",
    tag: "05 / SYMMETRY",
    subtitle: "Compromises declared",
    question: "What explicit monthly cost is accepted for elastic burst capacity?",
    bullets: [
      "Gain elastic burst peak scaling; sacrifice predictable amortized capex.",
      "Incur ₹3.5L/mo managed cluster overhead + distributed tracing complexity.",
      "Independent team releases gained at cost of eventual consistency anomalies.",
      "Every architectural upside must declare its required operational burden.",
    ],
  },
  {
    id: 5,
    col: 2,
    row: 1,
    name: "Alternatives",
    tag: "06 / SPECTRUM",
    subtitle: "Beyond the binary",
    question: "What third option bridges developer velocity and operational sanity?",
    bullets: [
      "Breaks the false binary between 'Total Microservices Cutover' and 'Do Nothing'.",
      "Option C: In-Process Modular Monolith with Redis CQRS cache layer.",
      "Decouple domains in code first; offload 65% of database read bottlenecks.",
      "Extract asynchronous background workers without distributed sagas.",
    ],
  },
];

// Pre-allocated scratch helpers (zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _screenVec = new THREE.Vector3();
const _edgeVec = new THREE.Vector3();
const _hitVec = new THREE.Vector3();
const _midVec = new THREE.Vector3();
const _colorTmp = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

interface TornDecisionCanvasProps {
  theme: "light" | "dark";
  onChallengeClick?: () => void;
}

export default function TornDecisionCanvas({
  theme,
  onChallengeClick,
}: TornDecisionCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);

  const [selectedShard, setSelectedShard] = useState<ShardData | null>(null);
  const [hoveredShardId, setHoveredShardId] = useState<number | null>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [isTorn, setIsTorn] = useState(false);
  const [isMobileFallback, setIsMobileFallback] = useState(false);
  const [hasWebGL, setHasWebGL] = useState(true);

  const selectedShardRef = useRef<ShardData | null>(null);
  const hoveredShardIdRef = useRef<number | null>(null);
  const themeRef = useRef<"light" | "dark">(theme);
  const targetTearRef = useRef<number>(0);
  const orbitTargetRef = useRef<number>(0);

  useEffect(() => {
    selectedShardRef.current = selectedShard;
  }, [selectedShard]);

  useEffect(() => {
    hoveredShardIdRef.current = hoveredShardId;
  }, [hoveredShardId]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  const isDark = theme === "dark";

  // Keyboard navigation: ESC closes modal, Left/Right steps through shards
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedShard(null);
      } else if (
        selectedShardRef.current &&
        (e.key === "ArrowRight" || e.key === "ArrowLeft")
      ) {
        const delta = e.key === "ArrowRight" ? 1 : -1;
        const curIdx = SHARDS_DATA.findIndex(
          (s) => s.id === selectedShardRef.current?.id
        );
        if (curIdx >= 0) {
          const next =
            SHARDS_DATA[(curIdx + delta + SHARDS_DATA.length) % SHARDS_DATA.length];
          setSelectedShard(next);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // WebGL & viewport support check
  useEffect(() => {
    let webglAvailable = false;
    try {
      const c = document.createElement("canvas");
      const gl =
        c.getContext("webgl2") ||
        c.getContext("webgl") ||
        c.getContext("experimental-webgl");
      webglAvailable = !!(window.WebGLRenderingContext && gl);
      if (gl && "getExtension" in gl) {
        (gl as WebGLRenderingContext)
          .getExtension("WEBGL_lose_context")
          ?.loseContext();
      }
    } catch {
      webglAvailable = false;
    }

    setHasWebGL(webglAvailable);

    const checkViewport = () => {
      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      const isNarrow = window.innerWidth < 760;
      setIsMobileFallback(isNarrow || prefersReducedMotion || !webglAvailable);
    };

    checkViewport();
    window.addEventListener("resize", checkViewport);
    return () => window.removeEventListener("resize", checkViewport);
  }, []);

  // Three.js Interactive WebGL Stage
  useEffect(() => {
    if (isMobileFallback || !hasWebGL || !canvasMountRef.current) return;

    const mount = canvasMountRef.current;
    let width = mount.clientWidth || window.innerWidth;
    let height = mount.clientHeight || window.innerHeight;
    const isSoftwareGl = detectSoftwareWebGL();

    // 1. Scene, Camera, Renderer (Balanced Camera Framing so Paper Never Overlaps Top/Bottom Text)
    const scene = new THREE.Scene();
    scene.background = null;

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    const computeCameraZ = (w: number, h: number) => {
      const aspect = w / Math.max(h, 1);
      if (aspect < 1.35) return 7.95;
      if (h < 760) return 7.35;
      return 6.95;
    };
    camera.position.set(0, 0, computeCameraZ(width, height));

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setHasWebGL(false);
      setIsMobileFallback(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = false;
    mount.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(
      renderer.capabilities.getMaxAnisotropy() || 1,
      8
    );

    // 2. High-Contrast Museum Studio Lighting (Rich Dark Bronze Shadows + Crisp Specular Highlights)
    const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0x1c1610, 0.52);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7e8, 2.35);
    keyLight.position.set(3.2, 5.2, 6.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdce8fa, 0.7);
    rimLight.position.set(-4.0, -2.4, 4.4);
    scene.add(rimLight);

    const grazingLight = new THREE.DirectionalLight(0xffeed4, 0.65);
    grazingLight.position.set(-2.2, 3.8, 3.0);
    scene.add(grazingLight);

    // 3. Crisp 2048x1228 Procedural Letterpress Parchment Textures
    const LOGICAL_W = 2048;
    const LOGICAL_H = 1228;

    const basePaper = document.createElement("canvas");
    basePaper.width = LOGICAL_W;
    basePaper.height = LOGICAL_H;
    const baseCtx = basePaper.getContext("2d")!;

    // 3a. Aged Cotton Vellum Radial Parchment Gradient
    const grad = baseCtx.createRadialGradient(
      LOGICAL_W * 0.5,
      LOGICAL_H * 0.48,
      LOGICAL_W * 0.14,
      LOGICAL_W * 0.5,
      LOGICAL_H * 0.5,
      LOGICAL_W * 0.66
    );
    grad.addColorStop(0, "#F9F5EB");
    grad.addColorStop(0.6, "#F1EAD8");
    grad.addColorStop(0.88, "#E5DAC2");
    grad.addColorStop(1, "#D6C6A8");
    baseCtx.fillStyle = grad;
    baseCtx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // 3b. Deterministic Cotton Rag Fibers
    const texRand = (seed: number) => {
      const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
      return x - Math.floor(x);
    };

    baseCtx.lineWidth = 1.1;
    baseCtx.strokeStyle = "rgba(62, 44, 26, 0.04)";
    baseCtx.beginPath();
    for (let i = 0; i < 850; i++) {
      const fx = texRand(i * 3 + 1) * LOGICAL_W;
      const fy = texRand(i * 3 + 2) * LOGICAL_H;
      const fLen = 4 + texRand(i * 3 + 3) * 10;
      const fAng = texRand(i * 5 + 7) * Math.PI * 2;
      baseCtx.moveTo(fx, fy);
      baseCtx.lineTo(fx + Math.cos(fAng) * fLen, fy + Math.sin(fAng) * fLen);
    }
    baseCtx.stroke();

    baseCtx.strokeStyle = "rgba(43, 76, 140, 0.025)";
    baseCtx.beginPath();
    for (let i = 0; i < 320; i++) {
      const fx = texRand(i * 7 + 19) * LOGICAL_W;
      const fy = texRand(i * 7 + 23) * LOGICAL_H;
      const fLen = 3 + texRand(i * 7 + 29) * 9;
      const fAng = texRand(i * 11 + 3) * Math.PI * 2;
      baseCtx.moveTo(fx, fy);
      baseCtx.lineTo(fx + Math.cos(fAng) * fLen, fy + Math.sin(fAng) * fLen);
    }
    baseCtx.stroke();

    // 3c. Soft Antique Foxing
    for (let i = 0; i < 16; i++) {
      const sx = texRand(i * 17 + 101) * LOGICAL_W;
      const sy = texRand(i * 17 + 103) * LOGICAL_H;
      const sr = 24 + texRand(i * 17 + 107) * 60;
      const sGrad = baseCtx.createRadialGradient(sx, sy, 0, sx, sy, sr);
      sGrad.addColorStop(0, "rgba(130, 95, 55, 0.035)");
      sGrad.addColorStop(0.6, "rgba(110, 80, 45, 0.018)");
      sGrad.addColorStop(1, "rgba(100, 70, 40, 0)");
      baseCtx.fillStyle = sGrad;
      baseCtx.beginPath();
      baseCtx.arc(sx, sy, sr, 0, Math.PI * 2);
      baseCtx.fill();
    }

    // 3d. Fine Vintage Ledger Rulings & Margin Rule
    baseCtx.strokeStyle = "rgba(110, 86, 60, 0.055)";
    baseCtx.lineWidth = 1.4;
    baseCtx.beginPath();
    for (let y = 140; y < LOGICAL_H - 90; y += 64) {
      baseCtx.moveTo(100, y);
      baseCtx.lineTo(LOGICAL_W - 100, y);
    }
    baseCtx.stroke();

    baseCtx.strokeStyle = "rgba(155, 62, 46, 0.085)";
    baseCtx.lineWidth = 1.5;
    baseCtx.beginPath();
    baseCtx.moveTo(220, 85);
    baseCtx.lineTo(220, LOGICAL_H - 85);
    baseCtx.stroke();

    const makeSheetCanvas = () => {
      const cv = document.createElement("canvas");
      cv.width = LOGICAL_W;
      cv.height = LOGICAL_H;
      const ctx = cv.getContext("2d")!;
      ctx.drawImage(basePaper, 0, 0);
      return { cv, ctx };
    };

    const drawArchivalFrame = (ctx: CanvasRenderingContext2D) => {
      ctx.strokeStyle = "rgba(36, 32, 25, 0.34)";
      ctx.lineWidth = 3;
      ctx.strokeRect(92, 86, LOGICAL_W - 184, LOGICAL_H - 172);

      ctx.strokeStyle = "rgba(115, 92, 62, 0.24)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(106, 100, LOGICAL_W - 212, LOGICAL_H - 200);
    };

    const configureTexture = (cv: HTMLCanvasElement) => {
      const tex = new THREE.CanvasTexture(cv);
      tex.anisotropy = maxAnisotropy;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      return tex;
    };

    // --- Texture tA: Intact Executive Memorandum ("FINAL") ---
    const { cv: cvA, ctx: cxA } = makeSheetCanvas();
    drawArchivalFrame(cxA);

    cxA.fillStyle = "#2E2820";
    cxA.font = "bold 34px 'Courier Prime', Courier, monospace";
    cxA.fillText("DECISION / 001  ·  STATUS: FINAL", 252, 182);

    cxA.fillStyle = "#52493F";
    cxA.font = "bold 26px 'Courier Prime', Courier, monospace";
    cxA.fillText(
      "AUTHORITY: EXECUTIVE BOARD   |   HORIZON: Q4 CUTOVER",
      252,
      232
    );

    cxA.strokeStyle = "rgba(36, 32, 25, 0.24)";
    cxA.lineWidth = 2.5;
    cxA.beginPath();
    cxA.moveTo(252, 268);
    cxA.lineTo(LOGICAL_W - 150, 268);
    cxA.stroke();

    // Subtle muted ink "APPROVED · FINAL" archival stamp
    cxA.save();
    cxA.translate(LOGICAL_W - 330, 198);
    cxA.rotate(-0.07);
    cxA.strokeStyle = "rgba(74, 88, 62, 0.58)";
    cxA.lineWidth = 3.6;
    cxA.strokeRect(-156, -40, 312, 80);
    cxA.fillStyle = "rgba(62, 76, 52, 0.78)";
    cxA.font = "bold 26px 'Courier Prime', Courier, monospace";
    cxA.textAlign = "center";
    cxA.fillText("APPROVED · FINAL", 0, 9);
    cxA.restore();

    cxA.fillStyle = "#16130F";
    cxA.font = "500 84px 'Newsreader', Georgia, serif";
    const memoLines = wrapCanvasText(
      cxA,
      "“Should we migrate our core production infrastructure to the cloud?”",
      LOGICAL_W - 430
    );
    memoLines.forEach((ln, idx) => {
      cxA.fillText(ln, 252, 435 + idx * 104);
    });

    cxA.strokeStyle = "rgba(110, 92, 68, 0.48)";
    cxA.lineWidth = 2.5;
    cxA.beginPath();
    cxA.moveTo(252, 718);
    cxA.lineTo(560, 718);
    cxA.stroke();

    cxA.fillStyle = "#2E2720";
    cxA.font = "italic 56px 'Newsreader', Georgia, serif";
    cxA.fillText("Decided. No further questions.", 252, 804);

    cxA.fillStyle = "#52493F";
    cxA.font = "bold 26px 'Courier Prime', Courier, monospace";
    cxA.fillText("SIGN-OFF: UNANIMOUS COMMITTEE CONSENSUS", 252, 1004);
    cxA.fillText("EST. CAPEX SAVINGS: 24% / YR   ·   NO DISSENT RECORDED", 252, 1052);

    const tA = configureTexture(cvA);

    // --- Texture tB: Loupe X-Ray Reveal ("UNDER SCRUTINY") ---
    const { cv: cvB, ctx: cxB } = makeSheetCanvas();
    drawArchivalFrame(cxB);

    cxB.fillStyle = "#8C2D19";
    cxB.font = "bold 34px 'Courier Prime', Courier, monospace";
    cxB.fillText("DECISION / 001  ·  STATUS: UNDER SCRUTINY", 252, 182);

    cxB.fillStyle = "#3E362D";
    cxB.font = "bold 26px 'Courier Prime', Courier, monospace";
    cxB.fillText("AUDIT ENGINE: 6 UNTESTED FAULT LINES FLAGGED", 252, 232);

    cxB.strokeStyle = "rgba(140, 45, 25, 0.36)";
    cxB.lineWidth = 2.5;
    cxB.beginPath();
    cxB.moveTo(252, 268);
    cxB.lineTo(LOGICAL_W - 150, 268);
    cxB.stroke();

    cxB.save();
    cxB.translate(LOGICAL_W - 330, 198);
    cxB.rotate(-0.1);
    cxB.strokeStyle = "rgba(140, 45, 25, 0.88)";
    cxB.lineWidth = 4.4;
    cxB.strokeRect(-156, -40, 312, 80);
    cxB.fillStyle = "rgba(140, 45, 25, 0.92)";
    cxB.font = "bold 30px 'Courier Prime', Courier, monospace";
    cxB.textAlign = "center";
    cxB.fillText("CHALLENGED", 0, 10);
    cxB.restore();

    cxB.fillStyle = "#16130F";
    cxB.font = "500 84px 'Newsreader', Georgia, serif";
    memoLines.forEach((ln, idx) => {
      cxB.fillText(ln, 252, 435 + idx * 104);
    });

    cxB.strokeStyle = "rgba(22, 51, 98, 0.78)";
    cxB.lineWidth = 4.2;
    cxB.beginPath();
    cxB.moveTo(254, 560);
    cxB.quadraticCurveTo(680, 574, 1140, 554);
    cxB.stroke();

    cxB.fillStyle = "rgba(36, 32, 25, 0.32)";
    cxB.font = "italic 56px 'Newsreader', Georgia, serif";
    cxB.fillText("Decided. No further questions.", 252, 804);

    cxB.strokeStyle = "#8C2D19";
    cxB.lineWidth = 5;
    cxB.beginPath();
    cxB.moveTo(240, 788);
    cxB.lineTo(940, 778);
    cxB.moveTo(246, 802);
    cxB.lineTo(926, 794);
    cxB.stroke();

    cxB.fillStyle = "#163362";
    cxB.font = "italic bold 44px 'Newsreader', Georgia, serif";
    cxB.fillText("↑ Based on what telemetry?", 985, 796);
    cxB.fillText("• Hidden egress: ₹3.5L/mo unmodeled", 260, 932);
    cxB.fillText("• Who owns cutover? (3 SREs)", 1140, 344);
    cxB.fillText("• Write IOPS ≠ CPU limit", 1110, 932);
    cxB.fillText("• RBI & DPDP localization unverified!", 260, 1044);
    cxB.fillText("• Zero Q4 rollback window", 1110, 1044);

    const tB = configureTexture(cvB);

    // --- Texture tL: 6 Torn Shard Front Faces (Bold, Crisp, High-Legibility Archival Print) ---
    const { cv: cvL, ctx: cxL } = makeSheetCanvas();
    // --- Texture tQ: 6 Torn Shard X-Ray Challenging Questions ---
    const { cv: cvQ, ctx: cxQ } = makeSheetCanvas();

    const colCenters = [LOGICAL_W * 0.167, LOGICAL_W * 0.5, LOGICAL_W * 0.833];
    const rowCenters = [LOGICAL_H * 0.25, LOGICAL_H * 0.75];

    SHARDS_DATA.forEach((s) => {
      const cx = colCenters[s.col];
      const cy = rowCenters[s.row];

      // Subtle archival top hairline
      cxL.fillStyle = "rgba(110, 82, 34, 0.65)";
      cxL.fillRect(cx - 52, cy - 134, 104, 4);

      // Crisp monospace index tag
      cxL.fillStyle = "#5C4726";
      cxL.font = "bold 36px 'Courier Prime', Courier, monospace";
      cxL.textAlign = "center";
      cxL.fillText(s.tag, cx, cy - 72);

      // Bold Editorial Serif Title
      cxL.fillStyle = "#14110D";
      cxL.font = "600 88px 'Newsreader', Georgia, serif";
      cxL.fillText(s.name, cx, cy + 22);

      // Clean italic editorial subtitle (no noisy button text on paper)
      cxL.fillStyle = "#3E372D";
      cxL.font = "italic 500 40px 'Newsreader', Georgia, serif";
      cxL.fillText(s.subtitle, cx, cy + 92);

      // tQ: Challenging Question Reveal under the Antique Loupe
      cxQ.strokeStyle = "rgba(22, 51, 98, 0.36)";
      cxQ.lineWidth = 3;
      cxQ.strokeRect(cx - 264, cy - 180, 528, 360);

      cxQ.fillStyle = "#8C2D19";
      cxQ.font = "bold 28px 'Courier Prime', Courier, monospace";
      cxQ.textAlign = "center";
      cxQ.fillText(s.tag, cx, cy - 122);

      cxQ.fillStyle = "#163362";
      cxQ.font = "italic bold 46px 'Newsreader', Georgia, serif";
      const qLines = wrapCanvasText(cxQ, `“${s.question}”`, 472);
      const startY = cy - ((qLines.length - 1) * 56) / 2 + 22;
      qLines.forEach((ql, qIdx) => {
        cxQ.fillText(ql, cx, startY + qIdx * 58);
      });
    });

    const tL = configureTexture(cvL);
    const tQ = configureTexture(cvQ);

    // 4. Shared Custom Optical & Paper-Tooth ShaderMaterial
    const shaderUniforms = {
      tA: { value: tA },
      tB: { value: tB },
      tL: { value: tL },
      tQ: { value: tQ },
      uTear: { value: 0.0 },
      uLens: { value: new THREE.Vector2(-999, -999) },
      uR: { value: 120.0 },
      uDark: { value: themeRef.current === "dark" ? 1.0 : 0.0 },
      uHoveredId: { value: -1.0 },
    };

    const shardMaterial = new THREE.ShaderMaterial({
      uniforms: shaderUniforms,
      toneMapped: false,
      vertexShader: `
        attribute float aShardId;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vWorldNormal;
        varying float vShardId;
        void main() {
          vUv = uv;
          vNormal = normal;
          vShardId = aShardId;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tA;
        uniform sampler2D tB;
        uniform sampler2D tL;
        uniform sampler2D tQ;
        uniform float uTear;
        uniform vec2 uLens;
        uniform float uR;
        uniform float uDark;
        uniform float uHoveredId;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vWorldNormal;
        varying float vShardId;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        void main() {
          vec2 dUvDx = dFdx(vUv);
          vec2 dUvDy = dFdy(vUv);
          vec2 deltaPx = gl_FragCoord.xy - uLens;
          float d = length(deltaPx);
          float inLens = 1.0 - smoothstep(uR - 2.2, uR + 2.2, d);

          // Spherical convex optical magnification (~1.16x tapering cleanly to bezel)
          float rNorm = clamp(d / max(uR, 1.0), 0.0, 1.0);
          float lensMagStrength = mix(0.155, 0.075, smoothstep(0.0, 0.35, uTear));
          float pull = lensMagStrength * (1.0 - rNorm * rNorm) * inLens;
          vec2 magUv = clamp(vUv - (dUvDx * deltaPx.x + dUvDy * deltaPx.y) * pull, 0.001, 0.999);

          vec4 colA = texture2D(tA, vUv);
          vec4 colB = texture2D(tB, magUv);
          vec4 colL = texture2D(tL, vUv);
          vec4 colQ = texture2D(tQ, magUv);

          vec4 base = mix(colA, colL, smoothstep(0.08, 0.72, uTear));
          vec4 reveal = mix(colB, colQ, smoothstep(0.08, 0.72, uTear));
          vec4 col = mix(base, reveal, inLens);

          // Neutral optical glass clarity boost (crisp, not yellow)
          float centerGlow = (1.0 - rNorm * rNorm) * inLens;
          col.rgb += vec3(0.025, 0.024, 0.020) * centerGlow;

          // Subtle recessed bezel contact shadow just inside the glass rim
          float rimShadow = smoothstep(uR - 10.0, uR - 1.0, d) * inLens;
          col.rgb *= (1.0 - rimShadow * 0.12);

          // Fine cotton-vellum paper tooth
          float paperTooth = (hash21(floor(vUv * 420.0)) - 0.5) * 0.022;
          col.rgb += paperTooth;

          // Back cap & realistic fibrous deckle-edge paper thickness
          if (vNormal.z < -0.5) {
            col = vec4(0.87, 0.82, 0.73, 1.0);
          } else if (abs(vNormal.z) <= 0.5) {
            col = vec4(0.75, 0.67, 0.55, 1.0);
          }

          // Studio directional lighting as shards curl and tilt in 3D
          vec3 N = normalize(vWorldNormal);
          vec3 keyDir = normalize(vec3(0.42, 0.58, 0.92));
          vec3 rimDir = normalize(vec3(-0.55, -0.35, 0.65));
          float keyDiff = max(abs(dot(N, keyDir)), 0.0);
          float rimDiff = max(abs(dot(N, rimDir)), 0.0);
          float lighting = mix(0.76, 0.70, uDark) + keyDiff * 0.28 + rimDiff * 0.06;
          col.rgb *= lighting;

          // Warm museum dimming in dark mode so parchment sits comfortably without glare
          vec3 darkTint = vec3(0.90, 0.87, 0.83);
          col.rgb *= mix(vec3(1.0), darkTint, uDark * 0.55);

          // Subtle crisp lift on hovered torn shard
          float isHovered = 1.0 - step(0.5, abs(vShardId - uHoveredId));
          float hoverActive = isHovered * smoothstep(0.2, 0.5, uTear);
          col.rgb += vec3(0.04, 0.036, 0.026) * hoverActive;

          gl_FragColor = vec4(col.rgb, 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });

    // 5. Grounding Contact Shadow Plane behind intact memo
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = 512;
    shadowCanvas.height = 320;
    const sCtx = shadowCanvas.getContext("2d")!;
    const shGrad = sCtx.createRadialGradient(256, 160, 40, 256, 160, 240);
    shGrad.addColorStop(0, "rgba(24, 18, 12, 0.34)");
    shGrad.addColorStop(0.65, "rgba(24, 18, 12, 0.16)");
    shGrad.addColorStop(1, "rgba(24, 18, 12, 0)");
    sCtx.fillStyle = shGrad;
    sCtx.fillRect(0, 0, 512, 320);

    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowPlaneGeom = new THREE.PlaneGeometry(5.5, 3.45);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeom, shadowPlaneMat);
    shadowPlane.position.set(0.06, -0.34, -0.32);
    scene.add(shadowPlane);

    // 6. Build 6 Shards with Multi-Octave Organic Deckle Edges
    const SHEET_W = 4.8;
    const SHEET_H = 2.88;
    const COLS = 3;
    const ROWS = 2;

    const seededRandom = (seed: number) => {
      const x = Math.sin(seed) * 10000;
      return x - Math.floor(x);
    };

    const edgeCache = new Map<string, THREE.Vector2[]>();

    const getJaggedEdge = (
      p1: THREE.Vector2,
      p2: THREE.Vector2,
      numSegments = 24,
      seedOffset = 1
    ) => {
      const k1 = `${p1.x.toFixed(3)},${p1.y.toFixed(3)}`;
      const k2 = `${p2.x.toFixed(3)},${p2.y.toFixed(3)}`;
      const isReversed = k1 > k2;
      const key = isReversed ? `${k2}__${k1}` : `${k1}__${k2}`;

      if (!edgeCache.has(key)) {
        const start = isReversed ? p2 : p1;
        const end = isReversed ? p1 : p2;
        const pts: THREE.Vector2[] = [start.clone()];

        const dir = new THREE.Vector2().subVectors(end, start);
        const len = dir.length();
        const norm = new THREE.Vector2(-dir.y, dir.x).normalize();

        for (let i = 1; i < numSegments; i++) {
          const t = i / numSegments;
          const basePt = new THREE.Vector2().addVectors(
            start,
            dir.clone().multiplyScalar(t)
          );

          const envelope = Math.sin(t * Math.PI);
          const macroJitter =
            (seededRandom(seedOffset + 7) - 0.5) * 0.14 * len * envelope;
          const clumpJitter =
            (seededRandom(seedOffset + i * 37) - 0.5) * 0.058 * len;
          const microFibers =
            (seededRandom(seedOffset + i * 193) - 0.5) * 0.024 * len;

          basePt.add(
            norm.clone().multiplyScalar(macroJitter + clumpJitter + microFibers)
          );
          pts.push(basePt);
        }
        pts.push(end.clone());
        edgeCache.set(key, pts);
      }

      const cached = edgeCache.get(key)!;
      return isReversed ? cached.slice().reverse() : cached.slice();
    };

    const gridX = [-2.4, -0.8, 0.8, 2.4];
    const gridY = [1.44, 0.0, -1.44];

    interface ShardMeshMeta {
      mesh: THREE.Mesh;
      geom: THREE.BufferGeometry;
      initialPos: THREE.Vector3;
      targetPos: THREE.Vector3;
      targetRot: THREE.Euler;
      outline: THREE.LineLoop;
      outlineGeom: THREE.BufferGeometry;
      outlineMat: THREE.LineBasicMaterial;
      data: ShardData;
      phase: number;
    }

    const shardMeshes: ShardMeshMeta[] = [];
    const shardGroup = new THREE.Group();
    shardGroup.position.set(0, -0.22, 0);
    shardGroup.scale.set(1.04, 1.04, 1.04);
    scene.add(shardGroup);

    // Per-shard soft realistic paper drop-shadow plane geometry & material
    const shardDropGeom = new THREE.PlaneGeometry(1.78, 1.6);
    const shardDropMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.28,
    });

    SHARDS_DATA.forEach((s) => {
      const c = s.col;
      const r = s.row;

      const tl = new THREE.Vector2(gridX[c], gridY[r]);
      const tr = new THREE.Vector2(gridX[c + 1], gridY[r]);
      const br = new THREE.Vector2(gridX[c + 1], gridY[r + 1]);
      const bl = new THREE.Vector2(gridX[c], gridY[r + 1]);

      const topPts =
        r === 0
          ? getJaggedEdge(tl, tr, 18, (c + 1) * 73)
          : getJaggedEdge(tl, tr, 28, (c + 1) * 101);
      const rightPts =
        c === COLS - 1
          ? getJaggedEdge(tr, br, 18, (c + r + 2) * 137)
          : getJaggedEdge(tr, br, 28, (c + r + 2) * 211);
      const bottomPts =
        r === ROWS - 1
          ? getJaggedEdge(br, bl, 18, (c + 3) * 199)
          : getJaggedEdge(br, bl, 28, (c + 3) * 307);
      const leftPts =
        c === 0
          ? getJaggedEdge(bl, tl, 18, (c + r + 4) * 269)
          : getJaggedEdge(bl, tl, 28, (c + r + 4) * 401);

      const shape = new THREE.Shape();
      const allPts = [
        ...topPts,
        ...rightPts.slice(1),
        ...bottomPts.slice(1),
        ...leftPts.slice(1),
      ];

      shape.moveTo(allPts[0].x, allPts[0].y);
      for (let i = 1; i < allPts.length; i++) {
        shape.lineTo(allPts[i].x, allPts[i].y);
      }
      shape.closePath();

      const geom = new THREE.ExtrudeGeometry(shape, {
        depth: 0.058,
        bevelEnabled: false,
      });

      const posAttr = geom.attributes.position;
      const uvAttr = geom.attributes.uv;
      const shardIdArr = new Float32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        const u = (x + SHEET_W * 0.5) / SHEET_W;
        const v = (y + SHEET_H * 0.5) / SHEET_H;
        uvAttr.setXY(i, u, v);
        shardIdArr[i] = s.id;

        const curl =
          Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * -0.016 +
          (u - 0.5) * (v - 0.5) * 0.025;
        posAttr.setZ(i, z + curl);
      }
      geom.setAttribute("aShardId", new THREE.BufferAttribute(shardIdArr, 1));
      uvAttr.needsUpdate = true;
      posAttr.needsUpdate = true;
      geom.computeVertexNormals();

      geom.computeBoundingBox();
      const bbox = geom.boundingBox!;
      const centroid = new THREE.Vector3();
      bbox.getCenter(centroid);
      geom.translate(-centroid.x, -centroid.y, -centroid.z);

      const mesh = new THREE.Mesh(geom, shardMaterial);
      mesh.position.copy(centroid);
      mesh.userData = { shardId: s.id };

      const outlinePts = allPts.map(
        (p) => new THREE.Vector3(p.x - centroid.x, p.y - centroid.y, 0.032)
      );
      const outlineGeom = new THREE.BufferGeometry().setFromPoints(outlinePts);
      const outlineMat = new THREE.LineBasicMaterial({
        color: 0x7c6248,
        transparent: true,
        opacity: 0.0,
      });
      const outline = new THREE.LineLoop(outlineGeom, outlineMat);
      mesh.add(outline);

      // Soft physical drop shadow offset behind each floating paper shard
      const shardShadow = new THREE.Mesh(shardDropGeom, shardDropMat);
      shardShadow.position.set(0.06, -0.07, -0.08);
      mesh.add(shardShadow);

      const driftX = (c - 1) * 0.54 + (seededRandom(s.id * 13) - 0.5) * 0.1;
      const driftY = (0.5 - r) * 0.24 + (seededRandom(s.id * 29) - 0.5) * 0.08;
      const driftZ = 0.2 + seededRandom(s.id * 47) * 0.36;

      const targetPos = new THREE.Vector3(
        centroid.x + driftX,
        centroid.y + driftY,
        centroid.z + driftZ
      );

      const targetRot = new THREE.Euler(
        (seededRandom(s.id * 71) - 0.5) * 0.18,
        (seededRandom(s.id * 83) - 0.5) * 0.2,
        (seededRandom(s.id * 97) - 0.5) * 0.12
      );

      shardGroup.add(mesh);
      shardMeshes.push({
        mesh,
        geom,
        initialPos: centroid.clone(),
        targetPos,
        targetRot,
        outline,
        outlineGeom,
        outlineMat,
        data: s,
        phase: s.id * 1.15,
      });
    });

    // 7. Photorealistic Vintage Optical Loupe (Deep Patinated Antique Bronze + Glossy Turned Walnut)
    const lensGroup = new THREE.Group();
    const idleLensPos = new THREE.Vector3(2.2, -0.24, 3.5);
    lensGroup.position.copy(idleLensPos);
    scene.add(lensGroup);

    const antiqueBrassMat = new THREE.MeshStandardMaterial({
      color: 0x8f6f36,
      metalness: 0.86,
      roughness: 0.24,
    });
    const agedBronzeMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a14,
      metalness: 0.82,
      roughness: 0.34,
    });
    const turnedWoodMat = new THREE.MeshStandardMaterial({
      color: 0x1a0e08,
      metalness: 0.14,
      roughness: 0.32,
    });

    const LENS_R = 0.295;
    const loupeGeoms: THREE.BufferGeometry[] = [];

    // 7a. Heavy Stepped Antique Bronze Bezel + Recessed Dark Inner Retaining Ring
    const torusGeom = new THREE.TorusGeometry(LENS_R, 0.028, 28, 72);
    loupeGeoms.push(torusGeom);
    lensGroup.add(new THREE.Mesh(torusGeom, antiqueBrassMat));

    const innerRimGeom = new THREE.TorusGeometry(LENS_R - 0.02, 0.013, 20, 56);
    loupeGeoms.push(innerRimGeom);
    lensGroup.add(new THREE.Mesh(innerRimGeom, agedBronzeMat));

    // 7b. Clear Neutral Double-Convex Optical Glass Lens Shader
    const glassRadius = LENS_R - 0.015;
    const glassGeom = new THREE.CircleGeometry(glassRadius, 64);
    loupeGeoms.push(glassGeom);
    const glassMat = new THREE.ShaderMaterial({
      uniforms: {
        uLensR: { value: glassRadius },
      },
      vertexShader: `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uLensR;
        varying vec2 vPos;
        void main() {
          vec2 p = vPos / uLensR;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float r = sqrt(r2);

          float z = sqrt(max(0.06, 1.0 - r2 * 0.72));
          vec3 N = normalize(vec3(p.x * 0.85, p.y * 0.85, z));
          vec3 V = vec3(0.0, 0.0, 1.0);

          // Crisp neutral studio reflection
          vec3 L1 = normalize(vec3(-0.52, 0.62, 0.78));
          float specMain = pow(max(dot(N, normalize(L1 + V)), 0.0), 42.0);
          float specSoft = pow(max(dot(N, normalize(vec3(-0.36, 0.46, 0.88))), 0.0), 9.0) * 0.12;

          // Delicate opposite rim reflection
          vec3 L2 = normalize(vec3(0.66, -0.56, 0.46));
          float specRim = pow(max(dot(N, normalize(L2 + V)), 0.0), 22.0) * 0.16;

          float fresnel = pow(r, 3.4);
          float innerBezelAO = smoothstep(0.84, 1.0, r) * 0.25;

          vec3 glassTint = vec3(0.95, 0.96, 0.96);
          vec3 gleamColor = vec3(0.99, 0.99, 0.98);
          vec3 finalCol = glassTint * 0.12 + gleamColor * (specMain * 0.56 + specSoft + specRim + fresnel * 0.15);
          finalCol = mix(finalCol, vec3(0.08, 0.07, 0.06), innerBezelAO);

          float alpha = clamp(
            0.02 + specMain * 0.42 + specSoft * 0.60 + specRim * 0.50 + fresnel * 0.15 + innerBezelAO * 0.44,
            0.0,
            0.60
          );
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    const glassMesh = new THREE.Mesh(glassGeom, glassMat);
    glassMesh.position.z = 0.009;
    glassMesh.renderOrder = 10;
    lensGroup.add(glassMesh);

    // 7c. Turned Dark Walnut Handle & Patinated Ferrule Assembly
    const handleAssembly = new THREE.Group();
    handleAssembly.rotation.z = -Math.PI / 4;
    lensGroup.add(handleAssembly);

    const jointStartY = -LENS_R;

    const addPart = (
      g: THREE.BufferGeometry,
      mat: THREE.Material,
      y: number,
      rotX = 0
    ) => {
      loupeGeoms.push(g);
      const m = new THREE.Mesh(g, mat);
      m.position.set(0, y, 0);
      if (rotX) m.rotation.x = rotX;
      handleAssembly.add(m);
    };

    addPart(
      new THREE.CylinderGeometry(0.025, 0.028, 0.05, 20),
      antiqueBrassMat,
      jointStartY - 0.025
    );
    addPart(
      new THREE.CylinderGeometry(0.03, 0.034, 0.04, 24),
      antiqueBrassMat,
      jointStartY - 0.065
    );
    addPart(
      new THREE.TorusGeometry(0.035, 0.007, 14, 28),
      agedBronzeMat,
      jointStartY - 0.085,
      Math.PI / 2
    );
    addPart(
      new THREE.CylinderGeometry(0.035, 0.038, 0.048, 24),
      antiqueBrassMat,
      jointStartY - 0.11
    );
    addPart(
      new THREE.CylinderGeometry(0.028, 0.038, 0.5, 28),
      turnedWoodMat,
      jointStartY - 0.38
    );
    addPart(
      new THREE.TorusGeometry(0.035, 0.005, 14, 28),
      antiqueBrassMat,
      jointStartY - 0.38,
      Math.PI / 2
    );
    addPart(
      new THREE.SphereGeometry(0.032, 24, 24),
      antiqueBrassMat,
      jointStartY - 0.65
    );

    // 8. Zero-GC Dependency Threads Linking Shards (Updated In-Place)
    const threadPairs: [number, number][] = [
      [0, 2],
      [1, 0],
      [3, 0],
      [4, 5],
      [2, 4],
      [3, 4],
    ];

    const THREAD_SEGMENTS = 28;
    interface ThreadLineMeta {
      geom: THREE.BufferGeometry;
      mat: THREE.LineBasicMaterial;
      line: THREE.Line;
      idxA: number;
      idxB: number;
    }

    const threadLines: ThreadLineMeta[] = [];

    threadPairs.forEach(([idxA, idxB]) => {
      const positions = new Float32Array((THREAD_SEGMENTS + 1) * 3);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0x2b4c8c,
        transparent: true,
        opacity: 0.0,
      });
      const line = new THREE.Line(geom, mat);
      shardGroup.add(line);
      threadLines.push({ geom, mat, line, idxA, idxB });
    });

    // 9. Soft Circular Floating Paper Flecks
    const moteCanvas = document.createElement("canvas");
    moteCanvas.width = 64;
    moteCanvas.height = 64;
    const mCtx = moteCanvas.getContext("2d")!;
    const mGrad = mCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
    mGrad.addColorStop(0, "rgba(255, 250, 236, 1)");
    mGrad.addColorStop(0.5, "rgba(255, 246, 224, 0.45)");
    mGrad.addColorStop(1, "rgba(255, 246, 224, 0)");
    mCtx.fillStyle = mGrad;
    mCtx.fillRect(0, 0, 64, 64);
    const moteTex = new THREE.CanvasTexture(moteCanvas);

    const FLECK_COUNT = 100;
    const fleckPositions = new Float32Array(FLECK_COUNT * 3);
    const fleckBasePositions = new Float32Array(FLECK_COUNT * 3);
    for (let i = 0; i < FLECK_COUNT; i++) {
      const fx = (Math.random() - 0.5) * 7.6;
      const fy = (Math.random() - 0.5) * 4.5;
      const fz = (Math.random() - 0.1) * 3.0;
      fleckPositions[i * 3 + 0] = fx;
      fleckPositions[i * 3 + 1] = fy;
      fleckPositions[i * 3 + 2] = fz;
      fleckBasePositions[i * 3 + 0] = fx;
      fleckBasePositions[i * 3 + 1] = fy;
      fleckBasePositions[i * 3 + 2] = fz;
    }
    const flecksGeom = new THREE.BufferGeometry();
    flecksGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(fleckPositions, 3)
    );
    const flecksMat = new THREE.PointsMaterial({
      color: 0xd8cdb8,
      map: moteTex,
      size: 0.075,
      transparent: true,
      depthWrite: false,
      opacity: 0.0,
    });
    const flecksPoints = new THREE.Points(flecksGeom, flecksMat);
    scene.add(flecksPoints);

    // 10. Pointer Tracking, Subtle Camera Parallax & Raycasting
    const pointer = new THREE.Vector2(-999, -999);
    const pointerNorm = new THREE.Vector2(0, 0);
    const targetLensPos = idleLensPos.clone();
    const prevLensPos = idleLensPos.clone();
    const raycaster = new THREE.Raycaster();
    const planeZ35 = new THREE.Plane(new THREE.Vector3(0, 0, 1), -3.5);
    const shardMeshList = shardMeshes.map((s) => s.mesh);
    let lastRaycastTime = 0;

    const onPointerMove = (e: MouseEvent) => {
      const rect = mount.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointer.set(x, y);
      pointerNorm.set(
        THREE.MathUtils.clamp(x, -1, 1),
        THREE.MathUtils.clamp(y, -1, 1)
      );

      raycaster.setFromCamera(pointer, camera);
      if (raycaster.ray.intersectPlane(planeZ35, _hitVec)) {
        targetLensPos.set(
          THREE.MathUtils.clamp(_hitVec.x, -2.7, 2.7),
          THREE.MathUtils.clamp(_hitVec.y, -1.45, 0.95),
          3.5
        );
      }
    };

    const onPointerLeave = () => {
      targetLensPos.copy(idleLensPos);
      pointerNorm.set(0, 0);
    };

    const onCanvasClick = () => {
      if (shaderUniforms.uTear.value < 0.22) return;
      raycaster.setFromCamera(pointer, camera);
      const intersects = raycaster.intersectObjects(shardMeshList, false);
      if (intersects.length > 0) {
        const sId = intersects[0].object?.userData?.shardId;
        if (sId !== undefined) {
          const match = SHARDS_DATA.find((sd) => sd.id === sId);
          if (match) setSelectedShard(match);
        }
      }
    };

    mount.addEventListener("mousemove", onPointerMove);
    mount.addEventListener("mouseleave", onPointerLeave);
    mount.addEventListener("click", onCanvasClick);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // 11. Render Loop with Smooth Exponential Damping & Software-WebGL Pacing
    let frameId = 0;
    let disposed = false;
    let isVisible = true;
    const clock = new THREE.Clock();

    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting;
      },
      { threshold: 0.05 }
    );
    observer.observe(mount);

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === "function") {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 75);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const tick = () => {
      if (disposed) return;

      if (!isVisible) {
        if (isSoftwareGl) {
          frameId = window.setTimeout(tick, 180);
        } else {
          frameId = requestAnimationFrame(tick);
        }
        return;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      const darkTarget = themeRef.current === "dark" ? 1.0 : 0.0;
      shaderUniforms.uDark.value = THREE.MathUtils.damp(
        shaderUniforms.uDark.value,
        darkTarget,
        6,
        dt
      );

      const curTear = THREE.MathUtils.damp(
        shaderUniforms.uTear.value,
        targetTearRef.current,
        7.5,
        dt
      );
      shaderUniforms.uTear.value = curTear;

      // Subtle spatial mouse parallax on camera
      const targetCamX = pointerNorm.x * 0.14;
      const targetCamY = pointerNorm.y * 0.08;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamX, 4.2, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamY, 4.2, dt);
      camera.lookAt(0, -0.18, 0);

      shardGroup.rotation.y = THREE.MathUtils.damp(
        shardGroup.rotation.y,
        orbitTargetRef.current,
        5.5,
        dt
      );

      const breath =
        curTear < 0.08
          ? Math.sin(elapsed * 1.45) * 0.02 * (1 - curTear / 0.08)
          : 0;
      shardGroup.position.y = -0.22 + breath;

      shadowPlaneMat.opacity = Math.max(
        0,
        (1 - curTear * 1.65) * (darkTarget > 0.5 ? 0.52 : 0.42)
      );
      shadowPlane.position.y = -0.36 + breath * 0.5;
      shardDropMat.opacity = THREE.MathUtils.clamp(
        (curTear - 0.1) * (darkTarget > 0.5 ? 0.45 : 0.34),
        0,
        darkTarget > 0.5 ? 0.4 : 0.3
      );

      const activeSelected = selectedShardRef.current;
      const activeHoveredId = hoveredShardIdRef.current;
      shaderUniforms.uHoveredId.value =
        activeHoveredId !== null ? activeHoveredId : -1.0;

      if (activeSelected) {
        _v1.set(-2.55, -0.45, 3.5);
      } else {
        _v1.copy(targetLensPos);
      }

      prevLensPos.copy(lensGroup.position);
      lensGroup.position.x = THREE.MathUtils.damp(
        lensGroup.position.x,
        _v1.x,
        9.5,
        dt
      );
      lensGroup.position.y = THREE.MathUtils.damp(
        lensGroup.position.y,
        _v1.y,
        9.5,
        dt
      );
      lensGroup.position.z = THREE.MathUtils.damp(
        lensGroup.position.z,
        _v1.z,
        9.5,
        dt
      );

      const vx = (lensGroup.position.x - prevLensPos.x) / Math.max(dt, 0.008);
      const vy = (lensGroup.position.y - prevLensPos.y) / Math.max(dt, 0.008);
      lensGroup.rotation.y = THREE.MathUtils.damp(
        lensGroup.rotation.y,
        THREE.MathUtils.clamp(vx * 0.04, -0.22, 0.22),
        8,
        dt
      );
      lensGroup.rotation.x = THREE.MathUtils.damp(
        lensGroup.rotation.x,
        THREE.MathUtils.clamp(-vy * 0.04, -0.2, 0.2),
        8,
        dt
      );

      // Animate 6 Torn Shards with zero GC
      for (let i = 0; i < shardMeshes.length; i++) {
        const s = shardMeshes[i];
        const isHov =
          activeHoveredId === s.data.id && curTear > 0.25 && !activeSelected;

        s.outlineMat.opacity = isHov ? 0.72 : Math.min(curTear * 0.44, 0.26);
        s.outlineMat.color.setHex(
          isHov ? 0xa38246 : darkTarget > 0.5 ? 0x8a7962 : 0x7c6248
        );

        if (activeSelected) {
          _v2.copy(s.targetPos);
          _v2.z -= 2.3;
          s.mesh.position.x = THREE.MathUtils.damp(s.mesh.position.x, _v2.x, 6, dt);
          s.mesh.position.y = THREE.MathUtils.damp(s.mesh.position.y, _v2.y, 6, dt);
          s.mesh.position.z = THREE.MathUtils.damp(s.mesh.position.z, _v2.z, 6, dt);
          const sc = THREE.MathUtils.damp(s.mesh.scale.x, 0.78, 6, dt);
          s.mesh.scale.set(sc, sc, sc);
        } else {
          _v2.lerpVectors(s.initialPos, s.targetPos, curTear);
          const floatY =
            curTear > 0.2
              ? Math.sin(elapsed * 1.15 + s.phase) * 0.025 * curTear
              : 0;
          _v2.y += floatY;
          if (isHov) {
            _v2.z += 0.32;
          }

          s.mesh.position.x = THREE.MathUtils.damp(s.mesh.position.x, _v2.x, 8.5, dt);
          s.mesh.position.y = THREE.MathUtils.damp(s.mesh.position.y, _v2.y, 8.5, dt);
          s.mesh.position.z = THREE.MathUtils.damp(s.mesh.position.z, _v2.z, 8.5, dt);

          const rotScale = isHov ? curTear * 0.3 : curTear;
          s.mesh.rotation.x = THREE.MathUtils.damp(
            s.mesh.rotation.x,
            s.targetRot.x * rotScale,
            7,
            dt
          );
          s.mesh.rotation.y = THREE.MathUtils.damp(
            s.mesh.rotation.y,
            s.targetRot.y * rotScale,
            7,
            dt
          );
          s.mesh.rotation.z = THREE.MathUtils.damp(
            s.mesh.rotation.z,
            s.targetRot.z * rotScale,
            7,
            dt
          );

          const targetScale = isHov ? 1.07 : 1.0;
          const sc = THREE.MathUtils.damp(s.mesh.scale.x, targetScale, 8, dt);
          s.mesh.scale.set(sc, sc, sc);
        }
      }

      // Project lens center & pixel radius to screen device coordinates
      _screenVec.copy(lensGroup.position).project(camera);
      const pxRatio = renderer.getPixelRatio();
      const screenX = (_screenVec.x * 0.5 + 0.5) * width * pxRatio;
      const screenY = (_screenVec.y * 0.5 + 0.5) * height * pxRatio;
      shaderUniforms.uLens.value.set(screenX, screenY);

      _edgeVec.copy(lensGroup.position);
      _edgeVec.x += LENS_R;
      _edgeVec.project(camera);
      const radiusPx = Math.abs(_edgeVec.x - _screenVec.x) * 0.5 * width * pxRatio;
      shaderUniforms.uR.value = Math.max(radiusPx, 30.0);

      // Throttled raycast hover detection
      const nowMs = performance.now();
      if (nowMs - lastRaycastTime > 32) {
        lastRaycastTime = nowMs;
        let nextHovered: number | null = null;
        if (curTear >= 0.24 && !activeSelected && pointer.x > -2) {
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(shardMeshList, false);
          if (hits.length > 0) {
            const hId = hits[0].object?.userData?.shardId;
            nextHovered = hId !== undefined ? hId : null;
            mount.style.cursor = "pointer";
          } else {
            mount.style.cursor = "default";
          }
        } else {
          mount.style.cursor = "default";
        }
        if (nextHovered !== hoveredShardIdRef.current) {
          hoveredShardIdRef.current = nextHovered;
          setHoveredShardId(nextHovered);
        }
      }

      // Zero-GC Dependency Threads + Subtle Hover Highlighting
      const baseThreadOpacity = THREE.MathUtils.clamp((curTear - 0.18) * 1.45, 0.0, 0.58);
      for (let tIdx = 0; tIdx < threadLines.length; tIdx++) {
        const tl = threadLines[tIdx];
        const linkedToHover =
          activeHoveredId !== null &&
          (tl.idxA === activeHoveredId || tl.idxB === activeHoveredId);

        if (activeHoveredId !== null) {
          tl.mat.opacity = linkedToHover
            ? Math.min(baseThreadOpacity * 1.5, 0.9)
            : baseThreadOpacity * 0.22;
        } else {
          tl.mat.opacity = baseThreadOpacity;
        }

        const threadHex = linkedToHover
          ? darkTarget > 0.5
            ? 0xd4aa50
            : 0x1b3b6f
          : darkTarget > 0.5
            ? 0x7b95bf
            : 0x2b4c8c;
        _colorTmp.setHex(threadHex);
        tl.mat.color.lerp(_colorTmp, 0.18);

        if (tl.mat.opacity > 0.005) {
          const pA = shardMeshes[tl.idxA].mesh.position;
          const pB = shardMeshes[tl.idxB].mesh.position;
          // Route dependency threads behind the shards (-Z) so lines connect in the gaps without ever crossing over text
          const zA = pA.z - 0.14;
          const zB = pB.z - 0.14;
          _midVec.addVectors(pA, pB).multiplyScalar(0.5);
          _midVec.y -= 0.18;
          _midVec.z = Math.min(zA, zB) - 0.22;

          const posAttr = tl.geom.attributes.position as THREE.BufferAttribute;
          for (let j = 0; j <= THREAD_SEGMENTS; j++) {
            const u = j / THREAD_SEGMENTS;
            const inv = 1 - u;
            const a = inv * inv;
            const b = 2 * inv * u;
            const c = u * u;
            posAttr.setXYZ(
              j,
              a * pA.x + b * _midVec.x + c * pB.x,
              a * pA.y + b * _midVec.y + c * pB.y,
              a * zA + b * _midVec.z + c * zB
            );
          }
          posAttr.needsUpdate = true;
        }
      }

      // Soft Paper Flecks Drift
      if (curTear > 0.14) {
        flecksMat.opacity = Math.min(
          (curTear - 0.14) * 1.1,
          darkTarget > 0.5 ? 0.36 : 0.32
        );
        flecksMat.color.setHex(darkTarget > 0.5 ? 0xc8bca6 : 0x8f7e66);
        const posArr = flecksGeom.attributes.position.array as Float32Array;
        for (let i = 0; i < FLECK_COUNT; i++) {
          posArr[i * 3 + 0] =
            fleckBasePositions[i * 3 + 0] + Math.cos(elapsed * 0.35 + i) * 0.14;
          posArr[i * 3 + 1] =
            fleckBasePositions[i * 3 + 1] +
            Math.sin(elapsed * 0.5 + i * 1.3) * 0.16;
        }
        flecksGeom.attributes.position.needsUpdate = true;
      } else {
        flecksMat.opacity = 0.0;
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    // 12. Pure Scroll-Driven Pinned Choreography
    const handleScroll = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const totalH = containerRef.current.offsetHeight - window.innerHeight;
      const scrolled = -rect.top;
      const p = THREE.MathUtils.clamp(scrolled / Math.max(totalH, 1), 0, 1);
      setScrollProgress(p);

      // Hold intact for first 14% of pinned scroll so executive sheet is unbroken on arrival
      const tearProgress = THREE.MathUtils.clamp((p - 0.14) / 0.38, 0, 1);
      const easedTear =
        tearProgress < 0.5
          ? 2 * tearProgress * tearProgress
          : 1 - Math.pow(-2 * tearProgress + 2, 2) / 2;

      targetTearRef.current = easedTear;
      setIsTorn(easedTear > 0.22);

      if (p >= 0.62) {
        const orbitP = (p - 0.62) / 0.38;
        orbitTargetRef.current = orbitP * 0.28;
      } else {
        orbitTargetRef.current = 0;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    const handleResize = () => {
      width = mount.clientWidth || window.innerWidth;
      height = mount.clientHeight || window.innerHeight;
      camera.aspect = width / height;
      camera.position.z = computeCameraZ(width, height);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      disposed = true;
      observer.disconnect();
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleResize);
      mount.removeEventListener("mousemove", onPointerMove);
      mount.removeEventListener("mouseleave", onPointerLeave);
      mount.removeEventListener("click", onCanvasClick);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      tA.dispose();
      tB.dispose();
      tL.dispose();
      tQ.dispose();
      shadowTex.dispose();
      shadowPlaneGeom.dispose();
      shadowPlaneMat.dispose();
      shardDropGeom.dispose();
      shardDropMat.dispose();
      moteTex.dispose();
      flecksGeom.dispose();
      flecksMat.dispose();
      shardMaterial.dispose();
      shardMeshes.forEach((s) => {
        s.geom.dispose();
        s.outlineGeom.dispose();
        s.outlineMat.dispose();
      });
      threadLines.forEach((tl) => {
        tl.geom.dispose();
        tl.mat.dispose();
      });
      loupeGeoms.forEach((g) => g.dispose());
      antiqueBrassMat.dispose();
      agedBronzeMat.dispose();
      turnedWoodMat.dispose();
      glassMat.dispose();
      renderer.dispose();
      if (renderer.domElement && mount.contains(renderer.domElement)) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [isMobileFallback, hasWebGL]);

  const scrollToTearPoint = () => {
    if (!containerRef.current) return;
    const top = containerRef.current.offsetTop;
    const tearOffset = window.innerHeight * 0.92;
    window.scrollTo({
      top: top + tearOffset,
      behavior: "smooth",
    });
  };

  const handleStepSelectedShard = (delta: number) => {
    if (!selectedShard) return;
    const idx = SHARDS_DATA.findIndex((s) => s.id === selectedShard.id);
    if (idx >= 0) {
      setSelectedShard(
        SHARDS_DATA[(idx + delta + SHARDS_DATA.length) % SHARDS_DATA.length]
      );
    }
  };

  const activeHoveredShard =
    hoveredShardId !== null
      ? SHARDS_DATA.find((s) => s.id === hoveredShardId) || null
      : null;

  return (
    <div
      ref={containerRef}
      className={`relative ${
        isMobileFallback ? "min-h-auto py-16" : "h-[250vh]"
      }`}
    >
      {/* Sticky 100vh Stage for Unobstructed 3D Viewport */}
      {!isMobileFallback ? (
        <div className="sticky top-0 h-screen w-full overflow-hidden flex flex-col justify-between select-none">
          {/* Clean Minimal Header — No Curtain Washing Out the Shards */}
          <div className="relative z-20 pt-[68px] px-6 text-center pointer-events-none flex justify-center">
            <div
              className={`px-6 py-2 transition-colors ${
                isDark
                  ? "bg-[#181614]/88 backdrop-blur-sm"
                  : ""
              }`}
            >
              <h2
                className={`font-newsreader text-2xl sm:text-[36px] leading-[1.08] font-normal tracking-[-0.02em] transition-all duration-300 ${
                  isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                }`}
              >
                {isTorn
                  ? activeHoveredShard
                    ? `${activeHoveredShard.name} — ${activeHoveredShard.subtitle}.`
                    : "Six fault lines. Pick a shard."
                  : "It looks final. It isn't."}
              </h2>
              <p
                className={`text-xs font-courier mt-1 ${
                  isDark ? "text-[#C4BBA9]" : "text-[#524B42]"
                }`}
              >
                {!isTorn
                  ? "Hover the antique loupe to inspect. Scroll to tear it."
                  : "Hover the loupe to inspect hidden premises. Click any shard."}
              </p>
            </div>
          </div>

          {/* Dedicated Three.js WebGL Mount Container */}
          <div
            ref={canvasMountRef}
            className="absolute inset-0 w-full h-full z-10"
          />

          {/* Accessible Hidden <button> Elements for Screen-reader & Keyboard users */}
          <div className="sr-only">
            {SHARDS_DATA.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedShard(s)}
              >
                Inspect {s.name} shard: {s.question}
              </button>
            ))}
          </div>

          {/* Interactive Shard Detail Modal (Crisp Printed Editorial Dossier) */}
          {selectedShard && (
            <div
              className={`fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 ${
                isDark ? "bg-[#0e0c0a]/82" : "bg-[#242019]/42"
              }`}
              onClick={() => setSelectedShard(null)}
            >
              <div
                className={`dl-rise relative w-full max-w-lg p-6 sm:p-8 shadow-2xl font-courier space-y-5 border border-l-4 rounded-[2px] ${
                  isDark
                    ? "bg-[#221F1C] border-[#38332C] border-l-[#D4AA50] text-[#F0EAE1]"
                    : "bg-[#F4F0E6] border-[#CFC7B2] border-l-[#7A581B] text-[#242019]"
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header Row with Prev/Next Shard Navigation */}
                <div
                  className={`flex items-center justify-between gap-3 pb-3.5 border-b ${
                    isDark ? "border-[#38332C]" : "border-[#CFC7B2]"
                  }`}
                >
                  <span
                    className={`text-xs font-bold uppercase tracking-[0.14em] ${
                      isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                    }`}
                  >
                    {selectedShard.tag}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStepSelectedShard(-1)}
                      aria-label="Previous fault shard"
                      className={`w-7 h-7 border flex items-center justify-center text-xs transition-colors cursor-pointer ${
                        isDark
                          ? "border-[#38332C] bg-[#181614] text-[#B5AC9D] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                          : "border-[#CFC7B2] bg-[#EDE7D6] text-[#524B42] hover:border-[#242019] hover:text-[#242019]"
                      }`}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepSelectedShard(1)}
                      aria-label="Next fault shard"
                      className={`w-7 h-7 border flex items-center justify-center text-xs transition-colors cursor-pointer ${
                        isDark
                          ? "border-[#38332C] bg-[#181614] text-[#B5AC9D] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                          : "border-[#CFC7B2] bg-[#EDE7D6] text-[#524B42] hover:border-[#242019] hover:text-[#242019]"
                      }`}
                    >
                      →
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedShard(null)}
                      className={`text-[11px] font-bold uppercase tracking-[0.1em] px-2.5 py-1.5 border transition-colors cursor-pointer ${
                        isDark
                          ? "border-[#38332C] bg-[#181614] text-[#F0EAE1] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                          : "border-[#CFC7B2] bg-[#EDE7D6] text-[#242019] hover:border-[#242019]"
                      }`}
                      title="Press ESC to close"
                    >
                      Esc ×
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <h3
                      className={`font-newsreader text-3xl font-normal leading-tight ${
                        isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                      }`}
                    >
                      {selectedShard.name}
                    </h3>
                    <p
                      className={`text-lg font-normal italic font-newsreader leading-snug ${
                        isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                      }`}
                    >
                      “{selectedShard.question}”
                    </p>
                  </div>

                  {/* Scrutinized Premises Ledger */}
                  <div
                    className={`p-4 border space-y-2.5 ${
                      isDark
                        ? "bg-[#181614] border-[#38332C]"
                        : "bg-[#EDE7D6] border-[#CFC7B2]"
                    }`}
                  >
                    <span
                      className={`text-[11px] font-bold uppercase block tracking-[0.14em] ${
                        isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                      }`}
                    >
                      SCRUTINIZED PREMISES
                    </span>
                    <ul
                      className={`text-xs space-y-2 ${
                        isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                      }`}
                    >
                      {selectedShard.bullets.map((b, idx) => (
                        <li key={idx} className="leading-relaxed flex items-start gap-2">
                          <span className={isDark ? "text-[#D4AA50]" : "text-[#7A581B]"}>
                            —
                          </span>
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Primary Action CTA */}
                  <button
                    type="button"
                    onClick={onChallengeClick}
                    className={`dl-btn-ink w-full py-3 px-4 text-xs font-bold uppercase tracking-[0.14em] cursor-pointer border ${
                      isDark
                        ? "bg-[#D4AA50] text-[#181614] hover:bg-[#E5BE64] border-[#D4AA50]"
                        : "bg-[#242019] text-[#F5F1E8] hover:bg-[#383228] border-[#242019]"
                    }`}
                  >
                    Challenge this in DecisionLens →
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Whisper-Clean Bottom Edge (Zero Clutter) */}
          <div className="relative z-20 pb-6 px-6 sm:px-12 flex items-center justify-between text-xs font-courier pointer-events-none">
            <span
              className={`text-[11px] tabular-nums ${
                isDark ? "text-[#8E867A]" : "text-[#6E655A]"
              }`}
            >
              {Math.round(scrollProgress * 100)}%
            </span>

            <div className="pointer-events-auto flex items-center gap-3">
              {!isTorn && (
                <button
                  type="button"
                  onClick={scrollToTearPoint}
                  className={`dl-btn-vellum px-3.5 py-1.5 border font-bold tracking-[0.12em] uppercase text-[11px] cursor-pointer ${
                    isDark
                      ? "bg-[#221F1C] border-[#38332C] text-[#F0EAE1] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                      : "bg-[#EDE7D6] border-[#242019]/35 text-[#242019] hover:border-[#242019]"
                  }`}
                >
                  Challenge It ↓
                </button>
              )}
              {selectedShard && (
                <button
                  type="button"
                  onClick={() => setSelectedShard(null)}
                  className={`text-[11px] font-bold uppercase tracking-[0.12em] underline underline-offset-4 cursor-pointer ${
                    isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                  }`}
                >
                  Back to Overview
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Mobile / Reduced-Motion Fallback Mode */
        <div className="px-4 sm:px-8 max-w-4xl mx-auto space-y-8 font-courier">
          <div className="text-center space-y-2">
            <span
              className={`text-xs font-courier tracking-[0.2em] uppercase font-bold block ${
                isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
              }`}
            >
              DECONSTRUCTION
            </span>
            <h2
              className={`font-newsreader text-3xl sm:text-4xl font-normal ${
                isDark ? "text-[#F0EAE1]" : "text-[#242019]"
              }`}
            >
              Six fault lines. Pick a shard.
            </h2>
            <p
              className={`text-xs sm:text-sm max-w-md mx-auto ${
                isDark ? "text-[#B5AC9D]" : "text-[#524B42]"
              }`}
            >
              Every final decision conceals six critical fault lines. Tap any dossier shard below to inspect its hidden premise.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
            {SHARDS_DATA.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedShard(s)}
                className={`dl-dossier-card text-left p-5 border border-l-4 cursor-pointer ${
                  isDark
                    ? "bg-[#221F1C] border-[#38332C] border-l-[#D4AA50] text-[#F0EAE1]"
                    : "bg-[#EDE7D6] border-[#CFC7B2] border-l-[#7A581B] text-[#242019]"
                }`}
              >
                <div
                  className={`flex items-center justify-between pb-2 border-b text-xs ${
                    isDark ? "border-[#38332C]" : "border-[#CFC7B2]"
                  }`}
                >
                  <span
                    className={`font-bold ${
                      isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                    }`}
                  >
                    {s.tag}
                  </span>
                  <span className={isDark ? "text-[#B5AC9D]" : "text-[#524B42]"}>
                    FAULT #0{idx + 1}
                  </span>
                </div>

                <div className="pt-3 space-y-1.5">
                  <h3 className="font-newsreader text-2xl font-normal">
                    {s.name}
                  </h3>
                  <p
                    className={`text-xs italic ${
                      isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                    }`}
                  >
                    “{s.question}”
                  </p>
                  <p
                    className={`text-xs pt-1 line-clamp-2 ${
                      isDark ? "text-[#B5AC9D]" : "text-[#4A433B]"
                    }`}
                  >
                    {s.bullets[0]}
                  </p>
                </div>
              </button>
            ))}
          </div>

          {selectedShard && (
            <div
              className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
                isDark ? "bg-[#0e0c0a]/82" : "bg-[#242019]/42"
              }`}
              onClick={() => setSelectedShard(null)}
            >
              <div
                className={`dl-rise w-full max-w-lg border border-l-4 p-6 shadow-2xl space-y-4 ${
                  isDark
                    ? "bg-[#221F1C] border-[#38332C] border-l-[#D4AA50] text-[#F0EAE1]"
                    : "bg-[#F4F0E6] border-[#CFC7B2] border-l-[#7A581B] text-[#242019]"
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  className={`flex items-center justify-between pb-3 border-b ${
                    isDark ? "border-[#38332C]" : "border-[#CFC7B2]"
                  }`}
                >
                  <span
                    className={`text-xs font-bold uppercase ${
                      isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                    }`}
                  >
                    {selectedShard.tag}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedShard(null)}
                    className={`text-xs font-bold px-2.5 py-1 border ${
                      isDark
                        ? "border-[#38332C] bg-[#181614] text-[#F0EAE1]"
                        : "border-[#CFC7B2] bg-[#EDE7D6] text-[#242019]"
                    }`}
                  >
                    CLOSE ×
                  </button>
                </div>

                <h3 className="font-newsreader text-2xl">{selectedShard.name}</h3>
                <p
                  className={`text-sm font-newsreader italic ${
                    isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                  }`}
                >
                  “{selectedShard.question}”
                </p>

                <ul className="text-xs space-y-2">
                  {selectedShard.bullets.map((b, i) => (
                    <li key={i} className="flex items-start gap-2 leading-relaxed">
                      <span
                        className={isDark ? "text-[#D4AA50]" : "text-[#7A581B]"}
                      >
                        —
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={onChallengeClick}
                  className={`dl-btn-ink w-full py-3 text-xs font-bold uppercase tracking-[0.12em] ${
                    isDark
                      ? "bg-[#D4AA50] text-[#181614]"
                      : "bg-[#242019] text-[#F5F1E8]"
                  }`}
                >
                  Challenge this in DecisionLens →
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
