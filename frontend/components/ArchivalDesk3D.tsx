"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  RotateCcw,
} from "lucide-react";
import { Decision } from "@/lib/api";

interface ArchivalDesk3DProps {
  decisions: Decision[];
  folderNameById: Map<number, string>;
  onOpenDecision: (decision: Decision) => void;
}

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
    return true;
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = (text || "Untitled Deliberation").split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    } else {
      current = test;
    }
  }
  if (current) {
    const consumed = lines.join(" ").length + current.length;
    if (lines.length === maxLines - 1 && words.join(" ").length > consumed + 2) {
      lines.push(current.slice(0, Math.max(3, current.length - 1)) + "…");
    } else {
      lines.push(current);
    }
  }
  return lines.slice(0, maxLines);
}

function getStageProgressCount(d: Decision): number {
  let done = 0;
  if (
    (d.description && d.description.trim()) ||
    (d.transcript && d.transcript.trim()) ||
    (d.raw_input && d.raw_input.trim()) ||
    (d.points && typeof d.points === "object" && Object.keys(d.points).length > 0)
  ) {
    done += 1;
  }
  if (
    Array.isArray(d.gaps)
      ? d.gaps.length > 0
      : Boolean(d.gaps && typeof d.gaps === "object" && Object.keys(d.gaps).length > 0)
  ) {
    done += 1;
  }
  if (d.recommendation && typeof d.recommendation === "object" && "headline" in d.recommendation) {
    done += 1;
  }
  return done;
}

/**
 * High-DPI Luminous Ivory Cotton-Vellum Dossier Front Sheet (768x960)
 * Always printed in crisp dark archival ink on warm ivory cotton rag paper
 * so every 3D folio stands out unmistakably against the dark walnut desk stage.
 */
function createDossierSheetTexture(
  decision: Decision,
  workspaceLabel: string
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 960;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    // Rich luminous cotton vellum background with subtle warm edge vignette
    const grad = ctx.createLinearGradient(0, 0, 768, 960);
    grad.addColorStop(0, "#FDF9EE");
    grad.addColorStop(0.55, "#F7F0DE");
    grad.addColorStop(1, "#ECE2C9");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 768, 960);

    // Tactile cotton paper fiber speckling
    for (let i = 0; i < 1400; i++) {
      const x = (i * 131) % 768;
      const y = (i * 83) % 960;
      ctx.fillStyle = i % 2 === 0 ? "rgba(36,30,20,0.032)" : "rgba(122,88,27,0.028)";
      ctx.fillRect(x, y, 2, 2);
    }

    // Status classification colors
    const isDecided = decision.status === "decided";
    const isDraft = decision.status === "draft";
    const statusLabel = isDecided ? "DECIDED · SEALED" : isDraft ? "EARLY DRAFT" : "UNDER SCRUTINY";
    const statusHex = isDecided ? "#1F573C" : isDraft ? "#8F2D2D" : "#7A581B";

    // Bold top status bar strip
    ctx.fillStyle = statusHex;
    ctx.fillRect(0, 0, 768, 16);

    // Double archival hairline frame
    ctx.strokeStyle = "rgba(122,88,27,0.42)";
    ctx.lineWidth = 3;
    ctx.strokeRect(32, 42, 704, 886);
    ctx.strokeStyle = "rgba(122,88,27,0.18)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(42, 52, 684, 866);

    // Header Row: Workspace Kicker + Status Stamp
    ctx.font = "700 24px 'Courier New', monospace";
    ctx.fillStyle = "#5A5144";
    const wsText = (workspaceLabel || decision.domain || "ARCHIVE").toUpperCase().slice(0, 22);
    ctx.fillText(wsText, 64, 108);

    ctx.font = "700 23px 'Courier New', monospace";
    ctx.fillStyle = statusHex;
    const stampW = ctx.measureText(statusLabel).width;
    ctx.fillText(statusLabel, 704 - stampW, 108);

    // Brass Header Divider Rule
    ctx.beginPath();
    ctx.moveTo(64, 134);
    ctx.lineTo(704, 134);
    ctx.strokeStyle = "rgba(122,88,27,0.38)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Folio Serial Kicker
    ctx.font = "700 21px 'Courier New', monospace";
    ctx.fillStyle = "#7A581B";
    ctx.fillText(`DECISION DOSSIER  ·  FOLIO #${String(decision.id).padStart(3, "0")}`, 64, 184);

    // Large High-Contrast Editorial Serif Title
    ctx.font = "600 54px Georgia, 'Times New Roman', serif";
    ctx.fillStyle = "#1D1914";
    const titleLines = wrapLines(ctx, decision.title, 636, 4);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, 64, 266 + idx * 68);
    });

    // Core Dilemma / Excerpt or Archival Notation Lines
    const excerptStart = 266 + titleLines.length * 68 + 38;
    const hasExcerpt =
      decision.problem_statement &&
      decision.problem_statement.trim() &&
      decision.problem_statement.trim().toLowerCase() !== decision.title.trim().toLowerCase();

    if (hasExcerpt && excerptStart < 660) {
      ctx.font = "italic 30px Georgia, serif";
      ctx.fillStyle = "#4A4237";
      const exLines = wrapLines(ctx, decision.problem_statement || "", 636, 3);
      exLines.forEach((line, idx) => {
        ctx.fillText(line, 64, excerptStart + idx * 44);
      });
    } else {
      // Crisp archival ledger placeholder lines
      ctx.fillStyle = "rgba(36,30,20,0.12)";
      for (let r = 0; r < 4; r++) {
        const ly = Math.min(675, excerptStart + r * 38);
        ctx.fillRect(64, ly, r === 3 ? 340 : 600, 4);
      }
    }

    // 3-Stage Deliberation Verification Meter
    const meterY = 760;
    const completed = getStageProgressCount(decision);
    ctx.font = "700 20px 'Courier New', monospace";
    ctx.fillStyle = "#5A5144";
    ctx.fillText(`SCRUTINY PROGRESS  ·  ${completed}/3 STAGES`, 64, meterY - 18);

    const segW = 202;
    const gap = 16;
    for (let s = 0; s < 3; s++) {
      ctx.fillStyle = s < completed ? statusHex : "rgba(122,88,27,0.18)";
      ctx.fillRect(64 + s * (segW + gap), meterY, segW, 12);
    }

    // Bottom Ledger Footer Rule + Date + Domain
    ctx.beginPath();
    ctx.moveTo(64, 836);
    ctx.lineTo(704, 836);
    ctx.strokeStyle = "rgba(36,30,20,0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = "700 22px 'Courier New', monospace";
    ctx.fillStyle = "#5A5144";
    const dateStr = new Date(decision.created_at)
      .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      .toUpperCase();
    ctx.fillText(dateStr, 64, 884);

    const rightTag = (decision.domain || "EXECUTIVE RECORD").toUpperCase().slice(0, 18);
    const rtW = ctx.measureText(rightTag).width;
    ctx.fillStyle = "#7A581B";
    ctx.fillText(rightTag, 704 - rtW, 884);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Oiled Walnut Desk Surface Texture with rich warm wood grain */
function createWalnutDeskTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, "#24170F");
    grad.addColorStop(0.5, "#3A2518");
    grad.addColorStop(1, "#2A1B11");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    for (let y = 0; y < 512; y += 2) {
      const wave = Math.sin(y * 0.05) * 18 + Math.cos(y * 0.018) * 12;
      ctx.fillStyle = y % 4 === 0 ? "rgba(18,10,6,0.34)" : "rgba(116,78,44,0.16)";
      ctx.fillRect(0, y, 1024, 2);
      ctx.fillStyle = "rgba(212,170,80,0.035)";
      ctx.fillRect((wave + 120) % 1024, y, 260, 1);
    }

    // Subtle brass inlaid hairline desk border
    ctx.strokeStyle = "rgba(212,170,80,0.38)";
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, 952, 440);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStudioGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 18, 256, 256, 250);
    grad.addColorStop(0, "rgba(232, 192, 108, 0.28)");
    grad.addColorStop(0.45, "rgba(176, 128, 48, 0.10)");
    grad.addColorStop(1, "rgba(20, 16, 12, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _targetCamPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

export default function ArchivalDesk3D({
  decisions,
  folderNameById,
  onOpenDecision,
}: ArchivalDesk3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const [selectedId, setSelectedId] = useState<number | null>(
    decisions.length > 0 ? decisions[0].id : null
  );
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const selectedIdRef = useRef<number | null>(selectedId);
  selectedIdRef.current = selectedId;

  const onOpenRef = useRef(onOpenDecision);
  onOpenRef.current = onOpenDecision;

  const resetViewRef = useRef<(() => void) | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);

  // Sync selectedId when filtered list changes
  useEffect(() => {
    if (decisions.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!decisions.some((d) => d.id === selectedId)) {
      setSelectedId(decisions[0].id);
    }
  }, [decisions, selectedId]);

  useEffect(() => {
    requestRenderRef.current?.();
  }, [selectedId]);

  const selectedDecision =
    decisions.find((d) => d.id === selectedId) || decisions[0] || null;
  const selectedIndex = selectedDecision
    ? decisions.findIndex((d) => d.id === selectedDecision.id)
    : -1;

  const stepSelection = (dir: -1 | 1) => {
    if (decisions.length === 0) return;
    const nextIdx = (selectedIndex + dir + decisions.length) % decisions.length;
    setSelectedId(decisions[nextIdx].id);
  };

  // Keyboard navigation when Desk 3D is active
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        stepSelection(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepSelection(-1);
      } else if (e.key === "h" || e.key === "H") {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Stable signature so WebGL never unnecessarily tears down on parent re-renders
  const sceneSignature = decisions
    .slice(0, 16)
    .map((d) => `${d.id}:${d.status}:${d.title}:${folderNameById.get(d.folder_id) || ""}`)
    .join("|");

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || 960;
    const height = container.clientHeight || 580;

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: "high-performance",
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    setWebglFailed(false);

    const scene = new THREE.Scene();
    // Deep warm candlelit archival mahogany/obsidian gallery stage so luminous ivory vellum dossiers POP
    const stageBg = 0x161310;
    scene.background = new THREE.Color(stageBg);
    scene.fog = new THREE.Fog(stageBg, 10.5, 22);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 50);
    const defaultCamPos = new THREE.Vector3(0, 1.85, 6.25);
    const defaultTarget = new THREE.Vector3(0, 1.08, 0.15);
    camera.position.copy(defaultCamPos);
    camera.lookAt(defaultTarget);

    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvasEl = renderer.domElement;
    canvasEl.style.display = "block";
    canvasEl.style.width = "100%";
    canvasEl.style.height = "100%";
    canvasEl.style.cursor = "grab";
    container.innerHTML = "";
    container.appendChild(canvasEl);

    // Procedural Studio PMREM Environment for gleaming antique brass & emerald wax seal speculars
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // 3-Point Warm Executive Study Lighting
    const hemi = new THREE.HemisphereLight(0xfff4dd, 0x2b1e14, 1.15);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe9be, 2.25);
    keyLight.position.set(2.8, 6.5, 6.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 1.5;
      keyLight.shadow.camera.far = 20;
      keyLight.shadow.camera.left = -7;
      keyLight.shadow.camera.right = 7;
      keyLight.shadow.camera.top = 5;
      keyLight.shadow.camera.bottom = -4;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd4aa50, 0.95);
    rimLight.position.set(-5.2, 4.2, -3.5);
    scene.add(rimLight);

    // Subtle warm banker's lamp point glow illuminating center stage
    const lampGlow = new THREE.PointLight(0xffd78a, 4.2, 9.5, 1.6);
    lampGlow.position.set(0, 3.6, 2.2);
    scene.add(lampGlow);

    // Bounded OrbitControls so user can inspect 3D paper thickness, brass clip, and wax seals without losing framing
    const controls = new OrbitControls(camera, canvasEl);
    controls.target.copy(defaultTarget);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 8.8;
    controls.minPolarAngle = Math.PI * 0.24;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minAzimuthAngle = -Math.PI * 0.22;
    controls.maxAzimuthAngle = Math.PI * 0.22;
    controls.update();

    const disposables: {
      geometries: THREE.BufferGeometry[];
      materials: THREE.Material[];
      textures: THREE.Texture[];
    } = { geometries: [], materials: [], textures: [] };

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposables.materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      disposables.textures.push(t);
      return t;
    };

    // Shared High-Craft Physical Materials
    const walnutTex = trackTex(createWalnutDeskTexture());
    walnutTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const walnutMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: walnutTex,
        roughness: 0.48,
        metalness: 0.05,
      })
    );

    const easelWoodMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x362216,
        roughness: 0.52,
        metalness: 0.05,
      })
    );

    const brassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xd4aa50,
        metalness: 0.92,
        roughness: 0.2,
        clearcoat: 0.4,
      })
    );

    const darkBrassMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x866524,
        metalness: 0.86,
        roughness: 0.32,
      })
    );

    const folderBoardMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd9ccb1,
        roughness: 0.82,
        metalness: 0.02,
      })
    );

    const paperEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xefe7d4,
        roughness: 0.9,
        metalness: 0.0,
      })
    );

    const emeraldMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x255c41,
        roughness: 0.28,
        metalness: 0.12,
        clearcoat: 0.72,
      })
    );

    const crimsonMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8f2d2d,
        roughness: 0.45,
        metalness: 0.08,
      })
    );

    const lensGlassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xf4f9ff,
        roughness: 0.05,
        metalness: 0.0,
        transparent: true,
        opacity: 0.42,
        clearcoat: 1.0,
        depthWrite: false,
      })
    );

    // 1. Sculpted Executive Oiled Walnut Desk Plinth + Brass Inlay Edge + Soft Backdrop Lamp Halo
    const deskSlab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(16, 0.32, 8.2)),
      walnutMat
    );
    deskSlab.position.set(0, -0.16, -0.4);
    deskSlab.receiveShadow = !isSoftwareGl;
    scene.add(deskSlab);

    // Gleaming front brass edge trim along desk lip
    const deskBrassTrim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(16, 0.045, 0.05)),
      brassMat
    );
    deskBrassTrim.position.set(0, -0.01, 3.71);
    scene.add(deskBrassTrim);

    // Curved Brass Exhibition Rail inlaid into the desk underneath the gallery arc
    const railArc = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(4.4, 0.028, 12, 96, Math.PI * 0.72)),
      brassMat
    );
    railArc.rotation.x = Math.PI / 2;
    railArc.rotation.z = Math.PI * 0.14;
    railArc.position.set(0, 0.022, -3.15);
    scene.add(railArc);

    // Subtle warm golden lamp halo on the gallery backdrop behind center dossier
    const glowTex = trackTex(createStudioGlowTexture());
    const haloPlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(7.2, 5.2)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: glowTex,
          transparent: true,
          depthWrite: false,
        })
      )
    );
    haloPlane.position.set(0, 2.05, -2.8);
    scene.add(haloPlane);

    // 2. Signature 3D Antique Brass & Walnut Optical Loupe resting on desk foreground
    const loupeGroup = new THREE.Group();
    const loupeBezel = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.36, 0.048, 16, 48)),
      brassMat
    );
    loupeBezel.rotation.x = Math.PI / 2;
    loupeBezel.castShadow = !isSoftwareGl;
    loupeGroup.add(loupeBezel);

    const loupeLens = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.33, 0.33, 0.022, 32)),
      lensGlassMat
    );
    loupeGroup.add(loupeLens);

    const loupeFerrule = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, 0.058, 0.2, 16)),
      darkBrassMat
    );
    loupeFerrule.rotation.z = Math.PI / 2;
    loupeFerrule.position.set(0.46, 0, 0);
    loupeGroup.add(loupeFerrule);

    const loupeHandle = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.048, 0.072, 0.68, 18)),
      easelWoodMat
    );
    loupeHandle.rotation.z = Math.PI / 2;
    loupeHandle.position.set(0.88, 0, 0);
    loupeHandle.castShadow = !isSoftwareGl;
    loupeGroup.add(loupeHandle);

    const loupeCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.072, 16, 16)),
      brassMat
    );
    loupeCap.position.set(1.22, 0, 0);
    loupeGroup.add(loupeCap);

    loupeGroup.position.set(1.95, 0.06, 2.35);
    loupeGroup.rotation.set(0.04, -0.78, 0);
    scene.add(loupeGroup);

    // 3. Build Upright Sculpted 3D Decision Dossiers on Walnut & Brass Reading Easels
    interface DossierNode {
      decision: Decision;
      index: number;
      group: THREE.Group;
      hitMesh: THREE.Mesh;
    }

    const visibleDecisions = decisions.slice(0, 16);
    const dossierNodes: DossierNode[] = [];
    const hitMeshes: THREE.Mesh[] = [];

    // Shared Dossier Geometries (tall upright architectural proportions: 1.92w x 2.40h)
    const boardGeo = trackGeo(new THREE.BoxGeometry(1.98, 2.46, 0.036));
    const tabGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.16, 0.032));
    const stackGeo = trackGeo(new THREE.BoxGeometry(1.9, 2.38, 0.068));
    const sheetGeo = trackGeo(new THREE.PlaneGeometry(1.88, 2.35));
    const easelBaseGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.09, 0.62));
    const easelLipGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.08, 0.055));
    const clipPlateGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.15, 0.11));
    const clipHandleGeo = trackGeo(new THREE.TorusGeometry(0.095, 0.015, 10, 24, Math.PI));
    const sealGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.17, 0.036, 28));
    const sealRingGeo = trackGeo(new THREE.TorusGeometry(0.135, 0.014, 10, 28));

    visibleDecisions.forEach((dec, idx) => {
      const group = new THREE.Group();

      // Grounded Walnut & Brass Reading Easel Base (sits flush on desk at y = 0)
      const easelBase = new THREE.Mesh(easelBaseGeo, easelWoodMat);
      easelBase.position.set(0, 0.045, -0.02);
      easelBase.castShadow = !isSoftwareGl;
      easelBase.receiveShadow = !isSoftwareGl;
      group.add(easelBase);

      const easelBrassLip = new THREE.Mesh(easelLipGeo, brassMat);
      easelBrassLip.position.set(0, 0.1, 0.27);
      group.add(easelBrassLip);

      // Tilted Folio Sub-Group resting cleanly inside the brass easel lip (-11 deg reading angle)
      const folioPivot = new THREE.Group();
      folioPivot.position.set(0, 1.32, 0.04);
      folioPivot.rotation.x = -0.19;
      group.add(folioPivot);

      // Backing Archival Folder Board
      const board = new THREE.Mesh(boardGeo, folderBoardMat);
      board.position.z = -0.04;
      board.castShadow = !isSoftwareGl;
      board.receiveShadow = !isSoftwareGl;
      folioPivot.add(board);

      // Protruding Physical Top-Left Folder Tab (color-coded by status)
      const tabMat =
        dec.status === "decided"
          ? emeraldMat
          : dec.status === "draft"
            ? crimsonMat
            : brassMat;
      const folderTab = new THREE.Mesh(tabGeo, tabMat);
      folderTab.position.set(-0.62, 1.29, -0.04);
      folioPivot.add(folderTab);

      // Layered Cream Paper Stack Block (visible physical thickness from any angle!)
      const paperStack = new THREE.Mesh(stackGeo, paperEdgeMat);
      paperStack.position.set(0.012, 0.008, 0.014);
      paperStack.castShadow = !isSoftwareGl;
      paperStack.receiveShadow = !isSoftwareGl;
      folioPivot.add(paperStack);

      // Crisp High-DPI Printed Luminous Ivory Front Sheet
      const wsName = folderNameById.get(dec.folder_id) || dec.domain || "Archive";
      const sheetTex = trackTex(createDossierSheetTexture(dec, wsName));
      sheetTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const sheetMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: sheetTex,
          roughness: 0.78,
          metalness: 0.0,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
      );
      const frontSheet = new THREE.Mesh(sheetGeo, sheetMat);
      frontSheet.position.set(0.012, 0.008, 0.052);
      folioPivot.add(frontSheet);

      // Gleaming 3D Metallic Brass Spring Binder Clip gripping top center
      const clipBody = new THREE.Mesh(clipPlateGeo, darkBrassMat);
      clipBody.position.set(0, 1.22, 0.02);
      folioPivot.add(clipBody);

      const clipLoop = new THREE.Mesh(clipHandleGeo, brassMat);
      clipLoop.position.set(0, 1.32, 0.035);
      folioPivot.add(clipLoop);

      // Physical 3D Embossed Emerald & Brass Wax Seal on Decided Dossiers
      if (dec.status === "decided") {
        const seal = new THREE.Mesh(sealGeo, emeraldMat);
        seal.rotation.x = Math.PI / 2;
        seal.position.set(0.62, -0.68, 0.07);
        folioPivot.add(seal);

        const sealRing = new THREE.Mesh(sealRingGeo, brassMat);
        sealRing.position.set(0.62, -0.68, 0.09);
        folioPivot.add(sealRing);
      }

      // Layer-1 Generous Invisible Hitbox for crisp pointer raycasting
      const hitMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.08, 2.65, 0.42)),
        trackMat(new THREE.MeshBasicMaterial({ visible: false }))
      );
      hitMesh.position.set(0, 1.32, 0.04);
      hitMesh.layers.set(1);
      hitMesh.userData = { decisionId: dec.id };
      group.add(hitMesh);

      scene.add(group);
      hitMeshes.push(hitMesh);
      dossierNodes.push({ decision: dec, index: idx, group, hitMesh });
    });

    // Helper: compute curved archival gallery coordinates relative to active selected index
    const computeSlotTransform = (relativeOffset: number, isHovered: boolean) => {
      const clampedAbs = Math.min(Math.abs(relativeOffset), 4);
      const isCenter = relativeOffset === 0;
      const x =
        isCenter
          ? 0
          : Math.sign(relativeOffset) * (2.05 + (clampedAbs - 1) * 1.72);
      const z = isCenter ? 1.15 : 0.15 - clampedAbs * 0.72;
      const y = isCenter ? 0.08 : isHovered ? 0.12 : 0;
      const rotY = isCenter ? 0 : -Math.sign(relativeOffset) * Math.min(0.46, 0.24 + (clampedAbs - 1) * 0.09);
      const scale = isCenter ? 1.04 : isHovered ? 0.94 : Math.max(0.76, 0.9 - (clampedAbs - 1) * 0.05);
      const visible = Math.abs(relativeOffset) <= 3;
      return { x, y, z, rotY, scale, visible };
    };

    // Place all dossiers immediately into their initial positions so frame 1 is 100% framed & crisp!
    const getActiveIndex = () => {
      const found = dossierNodes.findIndex((n) => n.decision.id === selectedIdRef.current);
      return found >= 0 ? found : 0;
    };

    const initialActiveIdx = getActiveIndex();
    dossierNodes.forEach((node) => {
      const slot = computeSlotTransform(node.index - initialActiveIdx, false);
      node.group.visible = slot.visible;
      node.group.position.set(slot.x, slot.y, slot.z);
      node.group.rotation.y = slot.rotY;
      node.group.scale.setScalar(slot.scale);
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Synchronous First Paint — guarantees immediate visibility with zero blank flash
    renderer.render(scene, camera);

    // Raycasting & Smooth Interaction
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let hoveredId: number | null = null;
    let pointerDownPos = { x: 0, y: 0 };
    let lastMoveCheck = 0;
    let cameraGoalActive = false;

    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== "function") {
        frameId = window.setTimeout(cb, 65);
        return;
      }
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
          frameId = window.setTimeout(cb, 65);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;

        let moving = false;
        const activeIdx = getActiveIndex();

        for (const node of dossierNodes) {
          const rel = node.index - activeIdx;
          const isHovered = node.decision.id === hoveredId;
          const slot = computeSlotTransform(rel, isHovered);
          node.group.visible = slot.visible;

          if (!slot.visible) continue;

          if (isSoftwareGl) {
            node.group.position.set(slot.x, slot.y, slot.z);
            node.group.rotation.y = slot.rotY;
            node.group.scale.setScalar(slot.scale);
          } else {
            node.group.position.x = THREE.MathUtils.damp(node.group.position.x, slot.x, 8.5, dt);
            node.group.position.y = THREE.MathUtils.damp(node.group.position.y, slot.y, 8.5, dt);
            node.group.position.z = THREE.MathUtils.damp(node.group.position.z, slot.z, 8.5, dt);
            node.group.rotation.y = THREE.MathUtils.damp(node.group.rotation.y, slot.rotY, 8.5, dt);
            const nextScale = THREE.MathUtils.damp(node.group.scale.x, slot.scale, 8.5, dt);
            node.group.scale.setScalar(nextScale);

            if (
              Math.abs(node.group.position.x - slot.x) > 0.004 ||
              Math.abs(node.group.position.z - slot.z) > 0.004 ||
              Math.abs(node.group.position.y - slot.y) > 0.003 ||
              Math.abs(node.group.rotation.y - slot.rotY) > 0.003
            ) {
              moving = true;
            }
          }
        }

        // Gently pivot antique brass loupe subtly with selection changes
        const targetLoupeRotY = -0.78 + ((activeIdx % 3) - 1) * 0.08;
        if (isSoftwareGl) {
          loupeGroup.rotation.y = targetLoupeRotY;
        } else {
          loupeGroup.rotation.y = THREE.MathUtils.damp(loupeGroup.rotation.y, targetLoupeRotY, 5, dt);
          if (Math.abs(loupeGroup.rotation.y - targetLoupeRotY) > 0.003) moving = true;
        }

        if (cameraGoalActive) {
          if (isSoftwareGl) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetLook);
            cameraGoalActive = false;
          } else {
            camera.position.lerp(_targetCamPos, 1 - Math.exp(-6.5 * dt));
            controls.target.lerp(_targetLook, 1 - Math.exp(-6.5 * dt));
            if (
              camera.position.distanceTo(_targetCamPos) < 0.02 &&
              controls.target.distanceTo(_targetLook) < 0.02
            ) {
              cameraGoalActive = false;
            } else {
              moving = true;
            }
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || moving) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    requestRenderRef.current = requestRender;
    resetViewRef.current = () => {
      _targetCamPos.copy(defaultCamPos);
      _targetLook.copy(defaultTarget);
      cameraGoalActive = true;
      requestRender();
    };

    const onControlStart = () => {
      cameraGoalActive = false;
      canvasEl.style.cursor = "grabbing";
    };
    const onControlEnd = () => {
      canvasEl.style.cursor = hoveredId !== null ? "pointer" : "grab";
    };
    const onControlChange = () => requestRender();

    controls.addEventListener("start", onControlStart);
    controls.addEventListener("end", onControlEnd);
    controls.addEventListener("change", onControlChange);

    const updatePointer = (e: PointerEvent | MouseEvent) => {
      const rect = canvasEl.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveCheck < 35) return;
      lastMoveCheck = now;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const visibleHits = hitMeshes.filter((m) => m.parent?.visible);
      const hits = raycaster.intersectObjects(visibleHits, false);
      const nextHover = hits.length > 0 ? (hits[0].object.userData.decisionId as number) : null;
      if (nextHover !== hoveredId) {
        hoveredId = nextHover;
        canvasEl.style.cursor = hoveredId !== null ? "pointer" : "grab";
        requestRender();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const visibleHits = hitMeshes.filter((m) => m.parent?.visible);
      const hits = raycaster.intersectObjects(visibleHits, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.decisionId as number;
        if (id === selectedIdRef.current) {
          // Clicking the centered dossier opens it directly
          const found = visibleDecisions.find((d) => d.id === id);
          if (found) onOpenRef.current(found);
        } else {
          setSelectedId(id);
          requestRender();
        }
      }
    };

    canvasEl.addEventListener("pointermove", onPointerMove);
    canvasEl.addEventListener("pointerdown", onPointerDown);
    canvasEl.addEventListener("pointerup", onPointerUp);

    const handleContextLost = (e: Event) => e.preventDefault();
    canvasEl.addEventListener("webglcontextlost", handleContextLost);

    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 580;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      requestRenderRef.current = null;
      resetViewRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onControlStart);
      controls.removeEventListener("end", onControlEnd);
      controls.removeEventListener("change", onControlChange);
      controls.dispose();
      canvasEl.removeEventListener("pointermove", onPointerMove);
      canvasEl.removeEventListener("pointerdown", onPointerDown);
      canvasEl.removeEventListener("pointerup", onPointerUp);
      canvasEl.removeEventListener("webglcontextlost", handleContextLost);

      disposables.geometries.forEach((g) => g.dispose());
      disposables.materials.forEach((m) => m.dispose());
      disposables.textures.forEach((t) => t.dispose());
      envTarget.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneSignature]);

  if (webglFailed) {
    return (
      <div className="w-full p-10 bg-[#1B1714] border border-[#3B352D] rounded-[2px] text-center space-y-3">
        <p className="font-newsreader text-2xl text-[#F3EDE3]">
          3D Desk Preview Unavailable
        </p>
        <p className="font-courier text-xs text-[#B9B0A0]">
          Switch to Cards or Ledger view above to browse your decision dossiers.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-[560px] sm:h-[620px] dl-plate bg-[#161310] border border-[#3B352D] rounded-[2px] overflow-hidden select-none">
      {/* Top Metallic Brass Trim Bar */}
      <div className="dl-brass-bar absolute top-0 inset-x-0 h-[2px] z-20 pointer-events-none" />

      {/* Isolated WebGL Viewport Container */}
      <div
        ref={mountRef}
        className="w-full h-full"
        aria-label="Interactive 3D archival decision desk"
      />

      {/* Top-Left Desk Caption (solid archival plate, zero backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 px-3 py-1.5 bg-[#231F1B] border border-[#4A4136] rounded-[2px] font-courier text-[10.5px] uppercase tracking-[0.12em] text-[#D4AA50]">
        Executive Desk · Click side dossier to focus · Click center to open
      </div>

      {/* Collapsible Solid-Surface Bottom Inspection Slip */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 z-10 w-[min(860px,94%)] transition-transform duration-200 ease-out ${
          dockCollapsed ? "bottom-0 translate-y-[calc(100%-30px)]" : "bottom-3.5 translate-y-0"
        }`}
      >
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="px-3 py-1 bg-[#231F1B] border border-b-0 border-[#4A4136] rounded-t-[2px] font-courier text-[10px] font-bold uppercase tracking-[0.12em] text-[#B9B0A0] hover:text-[#F3EDE3] inline-flex items-center gap-1 cursor-pointer"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3 h-3" />
                <span>Show dossier slip</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3 h-3" />
                <span>Hide slip</span>
              </>
            )}
          </button>
        </div>

        {selectedDecision && (
          <div className="bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#4A4136] border-t-2 border-t-[#7A581B] dark:border-t-[#D4AA50] rounded-[2px] px-4 py-3 shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2 text-[10.5px] font-courier uppercase tracking-[0.1em]">
                <span className="text-[#6B6256] dark:text-[#A99F90] truncate">
                  {folderNameById.get(selectedDecision.folder_id) ||
                    selectedDecision.domain ||
                    "Archive"}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-bold ${
                    selectedDecision.status === "decided"
                      ? "text-[#255C41] dark:text-[#68B58A]"
                      : selectedDecision.status === "draft"
                        ? "text-[#8F2D2D] dark:text-[#E57373]"
                        : "text-[#7A581B] dark:text-[#D4AA50]"
                  }`}
                >
                  {selectedDecision.status === "decided"
                    ? "Decided"
                    : selectedDecision.status === "draft"
                      ? "Draft"
                      : "Under scrutiny"}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#6B6256] dark:text-[#A99F90] tabular-nums">
                  {selectedIndex + 1}/{decisions.length}
                </span>
              </div>
              <p className="font-newsreader text-lg sm:text-xl text-[#242019] dark:text-[#F0EAE1] leading-snug truncate">
                {selectedDecision.title}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="inline-flex border border-[#CFC7B2] dark:border-[#4A4136] rounded-[2px] bg-[#E5DEC9] dark:bg-[#181614]">
                <button
                  type="button"
                  onClick={() => stepSelection(-1)}
                  aria-label="Previous dossier"
                  className="p-2 text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepSelection(1)}
                  aria-label="Next dossier"
                  className="p-2 border-l border-[#CFC7B2] dark:border-[#4A4136] text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => resetViewRef.current?.()}
                title="Reset desk angle"
                aria-label="Reset desk angle"
                className="p-2 border border-[#CFC7B2] dark:border-[#4A4136] bg-[#E5DEC9] dark:bg-[#181614] text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] rounded-[2px] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onOpenDecision(selectedDecision)}
                className="dl-btn-ink px-3.5 py-2 bg-[#242019] hover:bg-[#383228] text-[#F2ECE0] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] font-courier text-[11px] font-bold uppercase tracking-[0.1em] rounded-[2px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Open dossier</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
