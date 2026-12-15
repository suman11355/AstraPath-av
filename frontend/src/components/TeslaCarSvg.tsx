import React from 'react';

interface TeslaCarSvgProps {
  width?: number;
  height?: number;
  braking?: boolean;
  autopilot?: boolean;
  showBeams?: boolean;
  className?: string;
}

/**
 * Top-down Tesla-style autonomous sedan SVG facing UP (-Y).
 * Rotate by `angleDeg` to align with vehicle heading.
 */
export function TeslaCarSvg({
  width = 28,
  height = 54,
  braking = false,
  autopilot = true,
  showBeams = true,
  className = '',
}: TeslaCarSvgProps) {
  const uid = React.useId().replace(/:/g, '');
  const accent = braking ? '#ef4444' : autopilot ? '#38bdf8' : '#94a3b8';

  return (
    <svg
      width={width}
      height={height}
      viewBox="-24 -48 48 96"
      className={className}
      style={{ overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={`body-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#cbd5e1" />
          <stop offset="25%" stopColor="#f8fafc" />
          <stop offset="50%" stopColor="#ffffff" />
          <stop offset="75%" stopColor="#f1f5f9" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id={`glass-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="50%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#090d16" />
        </linearGradient>
        <linearGradient id={`beam-${uid}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor={braking ? 'rgba(239,68,68,0.28)' : 'rgba(56,189,248,0.30)'} />
          <stop offset="100%" stopColor="rgba(56,189,248,0)" />
        </linearGradient>
        <filter id={`glow-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Headlight / Autopilot forward projection cone */}
      {showBeams && (
        <path
          d="M -11 -28 L -28 -86 L 28 -86 L 11 -28 Z"
          fill={`url(#beam-${uid})`}
          pointerEvents="none"
        />
      )}

      {/* Ground shadow */}
      <rect x="-15" y="-29" width="30" height="60" rx="11" fill="rgba(2,6,23,0.55)" transform="translate(0, 2)" />

      {/* Side mirrors */}
      <path d="M -14 -10 L -19 -8 L -18 -3 L -14 -4 Z" fill="#e2e8f0" stroke="#475569" strokeWidth="0.6" />
      <path d="M 14 -10 L 19 -8 L 18 -3 L 14 -4 Z" fill="#e2e8f0" stroke="#475569" strokeWidth="0.6" />

      {/* Main sculpted sedan body */}
      <path
        d="M -11 -30 C -6 -34, 6 -34, 11 -30 C 14 -27, 15 -18, 15 -6 L 15 16 C 15 26, 13 31, 9 32 C 4 33, -4 33, -9 32 C -13 31, -15 26, -15 16 L -15 -6 C -15 -18, -14 -27, -11 -30 Z"
        fill={`url(#body-${uid})`}
        stroke={accent}
        strokeWidth="1.2"
      />

      {/* Hood contour lines */}
      <path d="M -9 -26 Q -7 -16 -9 -11" fill="none" stroke="#cbd5e1" strokeWidth="0.8" />
      <path d="M 9 -26 Q 7 -16 9 -11" fill="none" stroke="#cbd5e1" strokeWidth="0.8" />

      {/* Panoramic glass roof + windshield + rear glass */}
      <path
        d="M -10 -12 C -6 -14, 6 -14, 10 -12 L 11 10 C 11 18, 9 23, 6 24 C 2 25, -2 25, -6 24 C -9 23, -11 18, -11 10 Z"
        fill={`url(#glass-${uid})`}
        stroke="#334155"
        strokeWidth="0.8"
      />

      {/* Windshield highlight */}
      <path d="M -8 -10 Q 0 -12 8 -10 L 7 -3 Q 0 -4 -7 -3 Z" fill="rgba(148,163,184,0.18)" />

      {/* Headlights */}
      <path d="M -12 -28 Q -9 -31 -6 -30" fill="none" stroke="#e0f2fe" strokeWidth="2.2" strokeLinecap="round" filter={`url(#glow-${uid})`} />
      <path d="M 6 -30 Q 9 -31 12 -28" fill="none" stroke="#e0f2fe" strokeWidth="2.2" strokeLinecap="round" filter={`url(#glow-${uid})`} />

      {/* Taillights (glow bright red when braking) */}
      <path
        d="M -12 29 Q -8 31 -5 30"
        fill="none"
        stroke={braking ? '#ff2a2a' : '#ef4444'}
        strokeWidth={braking ? '3' : '2'}
        strokeLinecap="round"
        filter={braking ? `url(#glow-${uid})` : undefined}
      />
      <path
        d="M 5 30 Q 8 31 12 29"
        fill="none"
        stroke={braking ? '#ff2a2a' : '#ef4444'}
        strokeWidth={braking ? '3' : '2'}
        strokeLinecap="round"
        filter={braking ? `url(#glow-${uid})` : undefined}
      />
    </svg>
  );
}

/**
 * 3D rear-chase sculpted dark metallic fastback sedan (Tesla-style FSD visualization).
 */
export function EgoCar3D({
  isBraking = false,
  isEmergency = false,
  turnLeft = false,
  turnRight = false,
  blinkerOn = false,
}: {
  isBraking?: boolean;
  isEmergency?: boolean;
  turnLeft?: boolean;
  turnRight?: boolean;
  blinkerOn?: boolean;
}) {
  const uid = React.useId().replace(/:/g, '');
  return (
    <g>
      <defs>
        <linearGradient id={`car3d-body-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3a414d" />
          <stop offset="40%" stopColor="#1e232c" />
          <stop offset="100%" stopColor="#0f1218" />
        </linearGradient>
        <linearGradient id={`car3d-roof-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="55%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#090d16" />
        </linearGradient>
        <linearGradient id={`car3d-bumper-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1c2129" />
          <stop offset="100%" stopColor="#07090d" />
        </linearGradient>
      </defs>

      {isBraking && <ellipse cx="0" cy="21" rx="38" ry="12" fill="rgba(239,68,68,0.28)" />}
      <ellipse cx="0" cy="22" rx="35" ry="9.5" fill="rgba(2,6,23,0.58)" />

      {/* Rear tires */}
      <rect x="-30" y="7" width="8.5" height="14" rx="2.5" fill="#07090e" />
      <rect x="21.5" y="7" width="8.5" height="14" rx="2.5" fill="#07090e" />

      {/* Side mirrors */}
      <path d="M -23 -12 L -31 -10 L -30 -6 L -23 -7 Z" fill="#272d37" stroke="#475569" strokeWidth="0.6" />
      <path d="M 23 -12 L 31 -10 L 30 -6 L 23 -7 Z" fill="#272d37" stroke="#475569" strokeWidth="0.6" />

      {/* Sculpted widebody fastback shell */}
      <path
        d="M -29 14 C -32 2, -28 -15, -21 -23 C -12 -28, 12 -28, 21 -23 C 28 -15, 32 2, 29 14 C 27 20, -27 20, -29 14 Z"
        fill={`url(#car3d-body-${uid})`}
        stroke={isEmergency ? '#ef4444' : '#475569'}
        strokeWidth={isEmergency ? '1.5' : '0.9'}
      />

      {/* Shoulder/fender specular highlights */}
      <path d="M -26 4 C -25 -8, -22 -16, -18 -20" fill="none" stroke="rgba(226,232,240,0.35)" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M 26 4 C 25 -8, 22 -16, 18 -20" fill="none" stroke="rgba(226,232,240,0.35)" strokeWidth="1.4" strokeLinecap="round" />

      {/* Panoramic fastback rear glass + cabin roof */}
      <path
        d="M -18 -20 C -10 -25, 10 -25, 18 -20 L 22 -1 C 12 -4, -12 -4, -22 -1 Z"
        fill={`url(#car3d-roof-${uid})`}
        stroke="#64748b"
        strokeWidth="0.8"
      />
      <path d="M -12 -18 Q 0 -21 12 -18 L 15 -7 Q 0 -9 -15 -7 Z" fill="rgba(148,163,184,0.14)" />

      {/* Trunk ducktail crease */}
      <path d="M -23 2 Q 0 -0.5 23 2" fill="none" stroke="rgba(203,213,225,0.45)" strokeWidth="1.1" strokeLinecap="round" />

      {/* Lower rear bumper & diffuser */}
      <path d="M -25 11 L 25 11 L 22 18 L -22 18 Z" fill={`url(#car3d-bumper-${uid})`} />
      <rect x="-7" y="10" width="14" height="4.5" rx="1" fill="#1e293b" stroke="#334155" strokeWidth="0.5" />

      {/* LED taillight bars + brake glow */}
      <path d="M -26 6.5 L -14 7.8" stroke={isBraking ? '#ff2424' : '#dc2626'} strokeWidth={isBraking ? '3.6' : '2.4'} strokeLinecap="round" />
      <path d="M 14 7.8 L 26 6.5" stroke={isBraking ? '#ff2424' : '#dc2626'} strokeWidth={isBraking ? '3.6' : '2.4'} strokeLinecap="round" />

      {turnLeft && blinkerOn && <circle cx="-25.5" cy="9" r="3" fill="#f59e0b" />}
      {turnRight && blinkerOn && <circle cx="25.5" cy="9" r="3" fill="#f59e0b" />}
    </g>
  );
}
