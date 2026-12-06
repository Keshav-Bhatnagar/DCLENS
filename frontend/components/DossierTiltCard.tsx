"use client";

import React, { useRef, useState } from "react";

interface DossierTiltCardProps {
  children: React.ReactNode;
  className?: string;
  maxTiltDeg?: number;
}

/**
 * Tactile 3D archival paper tilt surface.
 * Pitches luminous vellum dossiers and workspace folders in responsive 3D perspective
 * on pointer hover with a warm overhead brass desk-lamp specular highlight.
 */
export default function DossierTiltCard({
  children,
  className = "",
  maxTiltDeg = 3,
}: DossierTiltCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = containerRef.current;
    if (!el) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const ry = (px - 0.5) * 2 * maxTiltDeg;
    const rx = (0.5 - py) * 2 * maxTiltDeg;
    setTilt({
      rx,
      ry,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true,
    });
  };

  const handlePointerLeave = () => {
    setTilt((prev) => ({ ...prev, rx: 0, ry: 0, active: false }));
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative [perspective:1000px] ${className}`}
    >
      <div
        className="relative h-full w-full will-change-transform transition-transform duration-200 ease-out"
        style={{
          transform: tilt.active
            ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) translateZ(4px)`
            : "rotateX(0deg) rotateY(0deg) translateZ(0px)",
          transformStyle: "preserve-3d",
        }}
      >
        {children}

        {/* Subtle warm brass specular sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[2px] transition-opacity duration-200"
          style={{
            opacity: tilt.active ? 1 : 0,
            background: `radial-gradient(circle 260px at ${tilt.gx}% ${tilt.gy}%, rgba(212, 170, 80, 0.1), transparent 68%)`,
          }}
        />
      </div>
    </div>
  );
}
