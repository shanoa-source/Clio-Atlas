import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AppLanguage } from '../types/history';
import { UI_TEXT } from '../i18n/translations';
import { OsmLoadingSnapshot } from '../services/osmBoundaryService';

interface AtlasBootOverlayProps {
  language: AppLanguage;
  visible: boolean;
  mapStyleReady?: boolean;
  parcelsRendered?: boolean;
  osmSnapshot?: OsmLoadingSnapshot;
}

const TICKS_36 = Array.from({ length: 36 }, (_, i) => i * 10);

export const AtlasBootOverlay: React.FC<AtlasBootOverlayProps> = ({
  language,
  visible,
  mapStyleReady = false,
  parcelsRendered = false,
  osmSnapshot,
}) => {
  const ui = UI_TEXT[language];

  const stageLabel = parcelsRendered
    ? ui.bootStageReady
    : mapStyleReady
      ? ui.bootStageDissolve
      : ui.bootStageEngine;

  const osmRatio =
    osmSnapshot && osmSnapshot.totalIds > 0
      ? Math.min(1, osmSnapshot.loadedIds / osmSnapshot.totalIds)
      : 0;
  const progressPct = parcelsRendered
    ? 100
    : mapStyleReady
      ? Math.round(52 + osmRatio * 40)
      : 32;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="atlas-boot-overlay"
          role="status"
          aria-live="polite"
          aria-label={ui.bootAriaLabel}
          data-testid="atlas-boot-overlay"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.015 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#05070C] select-none overflow-hidden px-6"
        >
          {/* Subtle Architectural Meridian Backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                'radial-gradient(circle at 50% 46%, rgba(56, 189, 248, 0.08) 0%, rgba(226, 192, 141, 0.03) 28%, rgba(5, 7, 12, 0) 62%), linear-gradient(rgba(226, 232, 240, 0.022) 1px, transparent 1px), linear-gradient(90deg, rgba(226, 232, 240, 0.022) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 72px 72px, 72px 72px',
              backgroundPosition: 'center center',
            }}
          />

          {/* Centered Precision Armillary & Geodesic Sphere */}
          <div className="relative flex flex-col items-center">
            <div className="relative w-48 h-48 flex items-center justify-center">
              {/* Outer Graduated Astrolabe Ring */}
              <svg
                viewBox="0 0 220 220"
                className="absolute inset-0 w-full h-full animate-atlas-orbit"
                aria-hidden="true"
              >
                <circle
                  cx="110"
                  cy="110"
                  r="102"
                  fill="none"
                  stroke="rgba(226, 232, 240, 0.1)"
                  strokeWidth="0.75"
                />
                {TICKS_36.map((deg) => {
                  const isCardinal = deg % 90 === 0;
                  const isMajor = deg % 30 === 0;
                  return (
                    <g key={deg} transform={`rotate(${deg} 110 110)`}>
                      <line
                        x1="110"
                        y1={isCardinal ? 5 : isMajor ? 8 : 10}
                        x2="110"
                        y2={isCardinal ? 16 : isMajor ? 14 : 13}
                        stroke={
                          isCardinal
                            ? 'rgba(226, 192, 141, 0.85)'
                            : isMajor
                              ? 'rgba(148, 163, 184, 0.4)'
                              : 'rgba(148, 163, 184, 0.16)'
                        }
                        strokeWidth={isCardinal ? '1.3' : '0.75'}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Counter-Rotating Ecliptic Gimbal */}
              <svg
                viewBox="0 0 220 220"
                className="absolute inset-0 w-full h-full animate-atlas-orbit-reverse"
                aria-hidden="true"
              >
                <circle
                  cx="110"
                  cy="110"
                  r="80"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.3)"
                  strokeWidth="0.9"
                  strokeDasharray="34 14 6 14"
                />
                <circle cx="110" cy="30" r="2.2" fill="#38BDF8" />
                <circle cx="110" cy="190" r="1.8" fill="#E2C08D" />
              </svg>

              {/* Inner Geodesic Sphere */}
              <svg viewBox="0 0 220 220" className="relative w-full h-full" aria-hidden="true">
                <circle
                  cx="110"
                  cy="110"
                  r="48"
                  fill="rgba(9, 14, 26, 0.88)"
                  stroke="rgba(56, 189, 248, 0.45)"
                  strokeWidth="1"
                />
                <ellipse
                  cx="110"
                  cy="110"
                  rx="48"
                  ry="16"
                  fill="none"
                  stroke="rgba(226, 232, 240, 0.18)"
                  strokeWidth="0.75"
                />
                <ellipse
                  cx="110"
                  cy="110"
                  rx="48"
                  ry="34"
                  fill="none"
                  stroke="rgba(226, 232, 240, 0.12)"
                  strokeWidth="0.75"
                />
                <ellipse
                  cx="110"
                  cy="110"
                  rx="17"
                  ry="48"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.28)"
                  strokeWidth="0.8"
                />
                <ellipse
                  cx="110"
                  cy="110"
                  rx="35"
                  ry="48"
                  fill="none"
                  stroke="rgba(226, 232, 240, 0.14)"
                  strokeWidth="0.75"
                />
                <line
                  x1="56"
                  y1="110"
                  x2="164"
                  y2="110"
                  stroke="rgba(226, 192, 141, 0.26)"
                  strokeWidth="0.75"
                />
                <line
                  x1="110"
                  y1="56"
                  x2="110"
                  y2="164"
                  stroke="rgba(56, 189, 248, 0.26)"
                  strokeWidth="0.75"
                />
                <circle cx="122" cy="94" r="2.5" fill="#38BDF8" />
                <circle
                  cx="122"
                  cy="94"
                  r="6.5"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.5)"
                  strokeWidth="0.8"
                />
              </svg>
            </div>

            {/* Brand Lockup & Calibrated Progress Hairline */}
            <div className="mt-7 flex flex-col items-center text-center">
              <div className="font-display text-lg font-semibold tracking-tight text-white">
                {ui.brandShort}
              </div>
              <p className="mt-1 text-xs text-slate-400 tracking-wide">{ui.bootSubtitle}</p>

              <div className="mt-5 w-56 h-[2px] rounded-full bg-white/[0.08] overflow-hidden">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-[#E2C08D]"
                  initial={{ width: '14%' }}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>

              <div className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-400">
                <span>{stageLabel}</span>
                {osmSnapshot && osmSnapshot.totalIds > 0 && (
                  <>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {osmSnapshot.loadedIds}/{osmSnapshot.totalIds}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
