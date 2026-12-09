import { useEffect, useMemo, useState } from 'react';
import { VisualPartSpec, VisualPayload } from '../types';
import { ExpandModal } from './CodeTraceBlocks';

// Safe recursive-descent math expression evaluator (supports x, slider vars, pi, e, + - * / ^, trig/log/sqrt/abs)
function evaluateMathExpr(expr: string, scope: Record<string, number>): number | null {
  try {
    const src = expr
      .replace(/−/g, '-')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/\^/g, '^')
      .trim();
    if (!src) return null;

    let pos = 0;
    const skipWs = () => {
      while (pos < src.length && /\s/.test(src[pos])) pos++;
    };

    const parseExpr = (): number => {
      let val = parseTerm();
      while (true) {
        skipWs();
        if (src[pos] === '+') {
          pos++;
          val += parseTerm();
        } else if (src[pos] === '-') {
          pos++;
          val -= parseTerm();
        } else {
          break;
        }
      }
      return val;
    };

    const parseTerm = (): number => {
      let val = parsePower();
      while (true) {
        skipWs();
        if (src[pos] === '*') {
          pos++;
          val *= parsePower();
        } else if (src[pos] === '/') {
          pos++;
          const denom = parsePower();
          val = denom === 0 ? NaN : val / denom;
        } else {
          // Implicit multiplication e.g. 2x or 2(x+1) or a*x
          const next = src[pos];
          if (next && (/[a-zA-Z(]/.test(next))) {
            val *= parsePower();
          } else {
            break;
          }
        }
      }
      return val;
    };

    const parsePower = (): number => {
      const base = parseUnary();
      skipWs();
      if (src[pos] === '^') {
        pos++;
        const exp = parsePower();
        return Math.pow(base, exp);
      }
      return base;
    };

    const parseUnary = (): number => {
      skipWs();
      if (src[pos] === '-') {
        pos++;
        return -parseUnary();
      }
      if (src[pos] === '+') {
        pos++;
        return parseUnary();
      }
      return parsePrimary();
    };

    const parsePrimary = (): number => {
      skipWs();
      if (src[pos] === '(') {
        pos++;
        const inner = parseExpr();
        skipWs();
        if (src[pos] === ')') pos++;
        return inner;
      }

      if (/[0-9.]/.test(src[pos] || '')) {
        const start = pos;
        while (pos < src.length && /[0-9.]/.test(src[pos])) pos++;
        return Number(src.slice(start, pos));
      }

      if (/[a-zA-Z_]/.test(src[pos] || '')) {
        const start = pos;
        while (pos < src.length && /[a-zA-Z0-9_]/.test(src[pos])) pos++;
        const ident = src.slice(start, pos);
        skipWs();
        if (src[pos] === '(') {
          pos++;
          const arg = parseExpr();
          skipWs();
          if (src[pos] === ',') {
            pos++;
            const arg2 = parseExpr();
            skipWs();
            if (src[pos] === ')') pos++;
            if (ident.toLowerCase() === 'pow') return Math.pow(arg, arg2);
            if (ident.toLowerCase() === 'max') return Math.max(arg, arg2);
            if (ident.toLowerCase() === 'min') return Math.min(arg, arg2);
            return NaN;
          }
          if (src[pos] === ')') pos++;
          switch (ident.toLowerCase()) {
            case 'sin':
              return Math.sin(arg);
            case 'cos':
              return Math.cos(arg);
            case 'tan':
              return Math.tan(arg);
            case 'sqrt':
              return Math.sqrt(arg);
            case 'abs':
              return Math.abs(arg);
            case 'exp':
              return Math.exp(arg);
            case 'ln':
            case 'log':
              return Math.log(arg);
            case 'log10':
              return Math.log10(arg);
            default:
              return NaN;
          }
        }
        const lower = ident.toLowerCase();
        if (lower === 'pi') return Math.PI;
        if (lower === 'e') return Math.E;
        if (ident in scope) return scope[ident];
        if (lower in scope) return scope[lower];
        return NaN;
      }

      return NaN;
    };

    const out = parseExpr();
    return Number.isFinite(out) ? out : null;
  } catch {
    return null;
  }
}

const SVG_COLORS = {
  primaryStroke: '#003629',
  primaryFill: '#DCE5DF',
  secondaryStroke: '#8E4E00',
  secondaryFill: '#FFEEE2',
  accentStroke: '#C87D32',
  accentFill: '#F5E6D3',
  neutralStroke: '#707974',
  neutralFill: '#F5F3EF',
};

function getPartPalette(color?: VisualPartSpec['color']) {
  if (color === 'secondary') return { stroke: SVG_COLORS.secondaryStroke, fill: SVG_COLORS.secondaryFill };
  if (color === 'accent') return { stroke: SVG_COLORS.accentStroke, fill: SVG_COLORS.accentFill };
  if (color === 'neutral') return { stroke: SVG_COLORS.neutralStroke, fill: SVG_COLORS.neutralFill };
  return { stroke: SVG_COLORS.primaryStroke, fill: SVG_COLORS.primaryFill };
}

function layoutPartsIfNeeded(parts: VisualPartSpec[], kind: VisualPayload['kind']): Array<VisualPartSpec & { cx: number; cy: number; w: number; h: number }> {
  const count = parts.length;
  return parts.map((p, idx) => {
    const w = p.width || (p.shape === 'circle' || p.shape === 'pin' ? 76 : 148);
    const h = p.height || (p.shape === 'circle' || p.shape === 'pin' ? 76 : 58);
    if (typeof p.x === 'number' && typeof p.y === 'number') {
      return { ...p, cx: p.x, cy: p.y, w, h };
    }
    if (kind === 'flowchart') {
      const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(count))));
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      return { ...p, cx: 120 + col * 200, cy: 70 + row * 110, w, h };
    }
    const cols = Math.min(4, Math.max(2, count));
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const xSpacing = 600 / cols;
    return { ...p, cx: xSpacing * (col + 0.5) + 20, cy: 85 + row * 120, w, h };
  });
}

const KIND_LABELS: Record<VisualPayload['kind'], string> = {
  flowchart: 'Flowchart & decision tree',
  cs_structure: 'Computer science diagram',
  math_plot: 'Math graph & function plot',
  physics_circuit: 'Physics circuit & schematic',
  physics_diagram: 'Physics simulation & diagram',
  biology_diagram: 'Biology illustration',
  chemistry_reaction: 'Chemistry representation',
  annotated_figure: 'Annotated educational figure',
};

export function InteractiveVisualCard({ payload }: { payload: VisualPayload }) {
  const sliders = Array.isArray(payload.sliders) ? payload.sliders : [];
  const steps = Array.isArray(payload.steps) ? payload.steps : [];

  const [sliderValues, setSliderValues] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const s of sliders) {
      init[s.id] = s.defaultValue;
    }
    if (payload.physicsConfig) {
      if (init.V === undefined && init.voltage === undefined) init.V = payload.physicsConfig.voltageDefault ?? 12;
      if (init.R1 === undefined && init.r1 === undefined) init.R1 = payload.physicsConfig.resistance1Default ?? 4;
      if (init.R2 === undefined && init.r2 === undefined) init.R2 = payload.physicsConfig.resistance2Default ?? 6;
      if (init.A === undefined && init.amplitude === undefined) init.A = payload.physicsConfig.amplitudeDefault ?? 2;
      if (init.f === undefined && init.frequency === undefined) init.f = payload.physicsConfig.frequencyDefault ?? 1.5;
      if (init.angle === undefined) init.angle = payload.physicsConfig.angleDefault ?? 45;
    }
    return init;
  });

  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(
    payload.parts?.[0]?.id || payload.chemistryConfig?.atoms?.[0]?.id || null
  );
  const [inspectMode, setInspectMode] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!isPlaying || steps.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveStepIdx((prev) => {
        if (prev + 1 >= steps.length) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isPlaying, steps.length]);

  const activeStep = steps[activeStepIdx];
  const effectiveSliderValues = useMemo(
    () => ({ ...sliderValues, ...(activeStep?.sliderOverrides || {}) }),
    [sliderValues, activeStep]
  );

  const highlightSet = useMemo(
    () => new Set(activeStep?.highlightIds || []),
    [activeStep]
  );

  const positionedParts = useMemo(
    () => layoutPartsIfNeeded(Array.isArray(payload.parts) ? payload.parts : [], payload.kind),
    [payload.parts, payload.kind]
  );

  const selectedPart = useMemo(() => {
    const found = positionedParts.find((p) => p.id === selectedPartId);
    if (found) return found;
    const atom = payload.chemistryConfig?.atoms?.find((a) => a.id === selectedPartId);
    if (atom) {
      return {
        id: atom.id,
        label: `${atom.symbol}${atom.charge ? ` (${atom.charge})` : ''}`,
        description: atom.note || `Atom ${atom.symbol} in the molecular structure.`,
      };
    }
    return null;
  }, [positionedParts, selectedPartId, payload.chemistryConfig]);

  const renderMathPlotSvg = () => {
    const cfg = payload.mathConfig;
    if (!cfg || !Array.isArray(cfg.curves) || cfg.curves.length === 0) return null;

    const xMin = cfg.xMin ?? -6;
    const xMax = cfg.xMax ?? 6;
    const yMin = cfg.yMin ?? -6;
    const yMax = cfg.yMax ?? 6;
    const W = 640;
    const H = 340;
    const pad = 42;

    const toSvgX = (x: number) => pad + ((x - xMin) / Math.max(0.0001, xMax - xMin)) * (W - pad * 2);
    const toSvgY = (y: number) => H - pad - ((y - yMin) / Math.max(0.0001, yMax - yMin)) * (H - pad * 2);

    const zeroX = toSvgX(0);
    const zeroY = toSvgY(0);

    const strokeMap = {
      primary: '#003629',
      secondary: '#8E4E00',
      accent: '#C87D32',
    };

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto max-h-[380px] select-none" role="img" aria-label={payload.title}>
        <rect x={0} y={0} width={W} height={H} rx={12} fill="#FBF9F5" />
        {/* Subtle Grid */}
        {Array.from({ length: 9 }).map((_, idx) => {
          const gx = pad + (idx / 8) * (W - pad * 2);
          const gy = pad + (idx / 8) * (H - pad * 2);
          return (
            <g key={idx}>
              <line x1={gx} y1={pad} x2={gx} y2={H - pad} stroke="#EAE8E4" strokeWidth={1} />
              <line x1={pad} y1={gy} x2={W - pad} y2={gy} stroke="#EAE8E4" strokeWidth={1} />
            </g>
          );
        })}

        {/* Axes */}
        {zeroY >= pad && zeroY <= H - pad && (
          <line x1={pad} y1={zeroY} x2={W - pad} y2={zeroY} stroke="#707974" strokeWidth={1.5} />
        )}
        {zeroX >= pad && zeroX <= W - pad && (
          <line x1={zeroX} y1={pad} x2={zeroX} y2={H - pad} stroke="#707974" strokeWidth={1.5} />
        )}

        {/* Axis labels */}
        <text x={W - pad + 8} y={Math.min(H - pad, Math.max(pad + 10, zeroY + 4))} fontSize={12} fill="#404945" fontFamily="Space Mono, monospace">
          {cfg.xLabel || 'x'}
        </text>
        <text x={Math.min(W - pad - 14, Math.max(pad, zeroX + 6))} y={pad - 10} fontSize={12} fill="#404945" fontFamily="Space Mono, monospace">
          {cfg.yLabel || 'y'}
        </text>

        {/* Curves */}
        {cfg.curves.map((curve, cIdx) => {
          const samples = 140;
          const segments: string[] = [];
          let currentPath = '';
          for (let s = 0; s <= samples; s++) {
            const x = xMin + (s / samples) * (xMax - xMin);
            const y = evaluateMathExpr(curve.expr, { ...effectiveSliderValues, x });
            if (y === null || !Number.isFinite(y) || y < yMin - (yMax - yMin) * 0.8 || y > yMax + (yMax - yMin) * 0.8) {
              if (currentPath) {
                segments.push(currentPath);
                currentPath = '';
              }
              continue;
            }
            const sx = toSvgX(x).toFixed(1);
            const sy = Math.min(H - pad + 12, Math.max(pad - 12, toSvgY(y))).toFixed(1);
            currentPath += currentPath ? ` L ${sx} ${sy}` : `M ${sx} ${sy}`;
          }
          if (currentPath) segments.push(currentPath);

          const stroke = strokeMap[curve.color || (cIdx === 0 ? 'primary' : 'secondary')];
          return (
            <g key={cIdx}>
              {segments.map((d, dIdx) => (
                <path key={dIdx} d={d} fill="none" stroke={stroke} strokeWidth={2.75} strokeLinecap="round" />
              ))}
            </g>
          );
        })}

        {/* Labeled key points (roots, vertices, intercepts) */}
        {(cfg.points || []).map((pt, pIdx) => {
          const sx = toSvgX(pt.x);
          const sy = toSvgY(pt.y);
          if (sx < pad - 10 || sx > W - pad + 10 || sy < pad - 10 || sy > H - pad + 10) return null;
          return (
            <g key={pIdx}>
              <circle cx={sx} cy={sy} r={5.5} fill="#8E4E00" stroke="#FFFFFF" strokeWidth={2} />
              <rect x={sx + 8} y={sy - 18} width={Math.max(48, pt.label.length * 7.2 + 12)} height={20} rx={6} fill="#FFFFFF" stroke="#C0C9C3" />
              <text x={sx + 14} y={sy - 4} fontSize={11} fill="#1B1C1A" fontFamily="Space Mono, monospace">
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  const renderPhysicsSvg = () => {
    const cfg = payload.physicsConfig;
    const mode = cfg?.mode || (payload.kind === 'physics_circuit' ? 'series_circuit' : 'wave');

    if (mode === 'wave') {
      const A = Number(effectiveSliderValues.A ?? effectiveSliderValues.amplitude ?? 2);
      const f = Number(effectiveSliderValues.f ?? effectiveSliderValues.frequency ?? 1.5);
      const W = 640;
      const H = 260;
      const midY = H / 2;
      let path = '';
      for (let px = 40; px <= W - 40; px += 4) {
        const t = (px - 40) / (W - 80);
        const y = midY - Math.min(85, A * 26) * Math.sin(2 * Math.PI * f * t);
        path += path ? ` L ${px} ${y.toFixed(1)}` : `M ${px} ${y.toFixed(1)}`;
      }
      const lambdaPx = Math.round((W - 80) / Math.max(0.25, f));
      return (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img" aria-label={payload.title}>
          <rect x={0} y={0} width={W} height={H} rx={12} fill="#FBF9F5" />
          <line x1={40} y1={midY} x2={W - 40} y2={midY} stroke="#707974" strokeDasharray="4 4" />
          <path d={path} fill="none" stroke="#003629" strokeWidth={3} strokeLinecap="round" />
          <line x1={80} y1={midY} x2={80} y2={midY - Math.min(85, A * 26)} stroke="#8E4E00" strokeWidth={2} />
          <text x={86} y={midY - Math.min(85, A * 26) / 2} fontSize={11} fill="#8E4E00" fontFamily="Space Mono, monospace">
            A = {A.toFixed(1)}
          </text>
          <text x={W - 210} y={28} fontSize={12} fill="#1B1C1A" fontFamily="Space Mono, monospace">
            f = {f.toFixed(2)} Hz · λ scale ≈ {lambdaPx}px
          </text>
        </svg>
      );
    }

    if (mode === 'series_circuit' || mode === 'parallel_circuit' || payload.kind === 'physics_circuit') {
      const V = Number(effectiveSliderValues.V ?? effectiveSliderValues.voltage ?? 12);
      const R1 = Number(effectiveSliderValues.R1 ?? effectiveSliderValues.r1 ?? 4);
      const R2 = Number(effectiveSliderValues.R2 ?? effectiveSliderValues.r2 ?? 6);
      const isParallel = mode === 'parallel_circuit';
      const rEq = isParallel ? (R1 * R2) / Math.max(0.1, R1 + R2) : R1 + R2;
      const current = V / Math.max(0.1, rEq);
      const power = V * current;

      return (
        <svg viewBox="0 0 640 280" className="w-full h-auto select-none" role="img" aria-label={payload.title}>
          <rect x={0} y={0} width={640} height={280} rx={12} fill="#FBF9F5" />
          {/* Main Loop Wire */}
          <rect x={110} y={55} width={420} height={170} rx={14} fill="none" stroke="#1B1C1A" strokeWidth={2.5} />

          {/* Battery Source (Left) */}
          <rect x={85} y={108} width={50} height={64} fill="#FBF9F5" />
          <line x1={96} y1={128} x2={124} y2={128} stroke="#003629" strokeWidth={4} />
          <line x1={102} y1={146} x2={118} y2={146} stroke="#8E4E00" strokeWidth={3} />
          <text x={24} y={144} fontSize={12} fill="#003629" fontWeight="bold" fontFamily="Space Mono, monospace">
            {V.toFixed(1)} V
          </text>

          {/* Resistor 1 (Top) */}
          <rect x={240} y={37} width={110} height={36} rx={8} fill="#DCE5DF" stroke="#003629" strokeWidth={2} />
          <text x={295} y={59} textAnchor="middle" fontSize={12} fill="#1B1C1A" fontFamily="Space Mono, monospace">
            R1 = {R1.toFixed(1)} Ω
          </text>

          {/* Resistor 2 (Right or Bottom) */}
          <rect x={240} y={207} width={110} height={36} rx={8} fill="#FFEEE2" stroke="#8E4E00" strokeWidth={2} />
          <text x={295} y={229} textAnchor="middle" fontSize={12} fill="#4C2700" fontFamily="Space Mono, monospace">
            R2 = {R2.toFixed(1)} Ω
          </text>

          {/* Ammeter */}
          <circle cx={530} cy={140} r={24} fill="#FFFFFF" stroke="#003629" strokeWidth={2.5} />
          <text x={530} y={144} textAnchor="middle" fontSize={13} fill="#003629" fontWeight="bold" fontFamily="Space Mono, monospace">
            A
          </text>

          {/* Live Readout Box */}
          <rect x={165} y={106} width={280} height={68} rx={10} fill="#FFFFFF" stroke="#C0C9C3" />
          <text x={305} y={131} textAnchor="middle" fontSize={12} fill="#1B1C1A" fontFamily="Space Mono, monospace">
            R_eq = {rEq.toFixed(2)} Ω · I = {current.toFixed(2)} A
          </text>
          <text x={305} y={154} textAnchor="middle" fontSize={12} fill="#8E4E00" fontFamily="Space Mono, monospace">
            Total Power P = {power.toFixed(2)} W
          </text>
        </svg>
      );
    }

    return null;
  };

  const renderChemistrySvg = () => {
    const cfg = payload.chemistryConfig;
    if (cfg?.mode === 'molecule_2d' && Array.isArray(cfg.atoms) && cfg.atoms.length > 0) {
      const atoms = cfg.atoms;
      const bonds = cfg.bonds || [];
      return (
        <svg viewBox="0 0 640 300" className="w-full h-auto select-none" role="img" aria-label={payload.title}>
          <rect x={0} y={0} width={640} height={300} rx={12} fill="#FBF9F5" />
          {bonds.map((b, idx) => {
            const a1 = atoms.find((a) => a.id === b.from);
            const a2 = atoms.find((a) => a.id === b.to);
            if (!a1 || !a2) return null;
            const order = b.order || 1;
            const offsets = order === 1 ? [0] : order === 2 ? [-4, 4] : [-6, 0, 6];
            return (
              <g key={idx}>
                {offsets.map((off, oIdx) => (
                  <line
                    key={oIdx}
                    x1={a1.x}
                    y1={a1.y + off}
                    x2={a2.x}
                    y2={a2.y + off}
                    stroke="#404945"
                    strokeWidth={2.5}
                  />
                ))}
              </g>
            );
          })}
          {atoms.map((atom) => {
            const isSel = selectedPartId === atom.id;
            return (
              <g
                key={atom.id}
                onClick={() => setSelectedPartId(atom.id)}
                className="cursor-pointer"
              >
                <circle
                  cx={atom.x}
                  cy={atom.y}
                  r={24}
                  fill={isSel ? '#FFEEE2' : '#DCE5DF'}
                  stroke={isSel ? '#8E4E00' : '#003629'}
                  strokeWidth={isSel ? 3 : 2}
                />
                <text x={atom.x} y={atom.y + 5} textAnchor="middle" fontSize={15} fontWeight="bold" fill="#1B1C1A" fontFamily="Space Grotesk, sans-serif">
                  {atom.symbol}
                  {atom.charge || ''}
                </text>
              </g>
            );
          })}
        </svg>
      );
    }

    if (cfg?.mode === 'reaction_pathway') {
      const ea = Number(effectiveSliderValues.Ea ?? effectiveSliderValues.activationEnergy ?? cfg.activationEnergy ?? 60);
      const dH = Number(effectiveSliderValues.dH ?? cfg.enthalpyChange ?? -25);
      const reactY = 175;
      const prodY = Math.min(245, Math.max(75, reactY - dH * 1.1));
      const peakY = Math.max(35, reactY - ea * 1.6);

      return (
        <svg viewBox="0 0 640 280" className="w-full h-auto select-none" role="img" aria-label={payload.title}>
          <rect x={0} y={0} width={640} height={280} rx={12} fill="#FBF9F5" />
          <line x1={65} y1={30} x2={65} y2={245} stroke="#707974" strokeWidth={1.5} />
          <line x1={65} y1={245} x2={590} y2={245} stroke="#707974" strokeWidth={1.5} />
          <text x={22} y={42} fontSize={11} fill="#404945" fontFamily="Space Mono, monospace">
            Energy
          </text>
          <text x={490} y={265} fontSize={11} fill="#404945" fontFamily="Space Mono, monospace">
            Reaction progress
          </text>

          {/* Uncatalyzed / main curve */}
          <path
            d={`M 90 ${reactY} L 180 ${reactY} C 245 ${reactY}, 275 ${peakY}, 330 ${peakY} C 385 ${peakY}, 420 ${prodY}, 485 ${prodY} L 570 ${prodY}`}
            fill="none"
            stroke="#003629"
            strokeWidth={3}
          />
          {/* Transition state marker */}
          <circle cx={330} cy={peakY} r={5} fill="#8E4E00" />
          <text x={330} y={peakY - 10} textAnchor="middle" fontSize={11} fill="#8E4E00" fontFamily="Space Mono, monospace">
            Transition state (Ea ≈ {ea.toFixed(0)} kJ/mol)
          </text>
          <text x={135} y={reactY - 10} textAnchor="middle" fontSize={12} fill="#1B1C1A" fontFamily="Instrument Sans, sans-serif">
            {cfg.reactantsLabel || 'Reactants'}
          </text>
          <text x={525} y={prodY - 10} textAnchor="middle" fontSize={12} fill="#1B1C1A" fontFamily="Instrument Sans, sans-serif">
            {cfg.productsLabel || 'Products'}
          </text>
        </svg>
      );
    }

    return null;
  };

  const renderNodeDiagramSvg = () => {
    if (positionedParts.length === 0) return null;
    const edges = Array.isArray(payload.edges) ? payload.edges : [];
    const maxY = Math.max(300, ...positionedParts.map((p) => p.cy + p.h / 2 + 45));
    const maxX = Math.max(640, ...positionedParts.map((p) => p.cx + p.w / 2 + 45));

    return (
      <svg viewBox={`0 0 ${maxX} ${maxY}`} className="w-full h-auto max-h-[420px] select-none" role="img" aria-label={payload.title}>
        <defs>
          <marker id="apex-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#404945" />
          </marker>
        </defs>
        <rect x={0} y={0} width={maxX} height={maxY} rx={12} fill="#FBF9F5" />

        {/* Optional Biology Cell Membrane Backdrop */}
        {payload.kind === 'biology_diagram' && payload.biologyConfig?.mode !== 'pathway' && (
          <ellipse
            cx={maxX / 2}
            cy={maxY / 2}
            rx={maxX * 0.43}
            ry={maxY * 0.42}
            fill="#F5F3EF"
            stroke="#003629"
            strokeWidth={2.5}
            strokeDasharray="6 4"
          />
        )}

        {/* Edges */}
        {edges.map((edge, idx) => {
          const from = positionedParts.find((p) => p.id === edge.from);
          const to = positionedParts.find((p) => p.id === edge.to);
          if (!from || !to) return null;
          const midX = (from.cx + to.cx) / 2;
          const midY = (from.cy + to.cy) / 2;
          return (
            <g key={idx}>
              <line
                x1={from.cx}
                y1={from.cy}
                x2={to.cx}
                y2={to.cy}
                stroke="#404945"
                strokeWidth={2}
                strokeDasharray={edge.dashed ? '5 4' : undefined}
                markerEnd="url(#apex-arrow)"
              />
              {edge.label && (
                <>
                  <rect
                    x={midX - Math.max(24, edge.label.length * 3.6 + 8)}
                    y={midY - 11}
                    width={Math.max(48, edge.label.length * 7.2 + 16)}
                    height={20}
                    rx={6}
                    fill="#FFFFFF"
                    stroke="#C0C9C3"
                  />
                  <text x={midX} y={midY + 3} textAnchor="middle" fontSize={11} fill="#1B1C1A" fontFamily="Space Mono, monospace">
                    {edge.label}
                  </text>
                </>
              )}
            </g>
          );
        })}

        {/* Clickable Parts */}
        {positionedParts.map((part, idx) => {
          const pal = getPartPalette(part.color);
          const isSelected = selectedPartId === part.id;
          const isHighlighted = highlightSet.has(part.id);
          const strokeWidth = isSelected || isHighlighted ? 3 : 1.75;
          const stroke = isSelected || isHighlighted ? '#8E4E00' : pal.stroke;

          return (
            <g
              key={part.id}
              onClick={() => {
                if (inspectMode || true) {
                  setSelectedPartId(part.id);
                }
              }}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`Inspect ${part.label}`}
            >
              {part.shape === 'diamond' ? (
                <polygon
                  points={`${part.cx},${part.cy - part.h / 2} ${part.cx + part.w / 2},${part.cy} ${part.cx},${part.cy + part.h / 2} ${part.cx - part.w / 2},${part.cy}`}
                  fill={isSelected ? '#FFEEE2' : pal.fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                />
              ) : part.shape === 'circle' || part.shape === 'pin' ? (
                <circle
                  cx={part.cx}
                  cy={part.cy}
                  r={Math.min(part.w, part.h) / 2}
                  fill={isSelected ? '#FFEEE2' : pal.fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                />
              ) : part.shape === 'ellipse' ? (
                <ellipse
                  cx={part.cx}
                  cy={part.cy}
                  rx={part.w / 2}
                  ry={part.h / 2}
                  fill={isSelected ? '#FFEEE2' : pal.fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                />
              ) : (
                <rect
                  x={part.cx - part.w / 2}
                  y={part.cy - part.h / 2}
                  width={part.w}
                  height={part.h}
                  rx={part.shape === 'pill' ? 24 : 10}
                  fill={isSelected ? '#FFEEE2' : pal.fill}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                />
              )}

              {part.shape === 'pin' ? (
                <text x={part.cx} y={part.cy + 4} textAnchor="middle" fontSize={13} fontWeight="bold" fill="#1B1C1A" fontFamily="Space Mono, monospace">
                  {idx + 1}
                </text>
              ) : (
                <>
                  <text x={part.cx} y={part.sublabel ? part.cy - 3 : part.cy + 4} textAnchor="middle" fontSize={12.5} fontWeight="600" fill="#1B1C1A" fontFamily="Instrument Sans, sans-serif">
                    {part.label.slice(0, 24)}
                  </text>
                  {part.sublabel && (
                    <text x={part.cx} y={part.cy + 14} textAnchor="middle" fontSize={10.5} fill="#404945" fontFamily="Space Mono, monospace">
                      {part.sublabel.slice(0, 26)}
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })}
      </svg>
    );
  };

  const renderVisualCanvas = () => {
    if (payload.kind === 'math_plot' && payload.mathConfig?.curves?.length) {
      return renderMathPlotSvg();
    }
    if ((payload.kind === 'physics_circuit' || payload.kind === 'physics_diagram') && payload.physicsConfig) {
      return renderPhysicsSvg() || renderNodeDiagramSvg();
    }
    if (payload.kind === 'chemistry_reaction' && payload.chemistryConfig) {
      return renderChemistrySvg() || renderNodeDiagramSvg();
    }
    return renderNodeDiagramSvg();
  };

  const renderDeck = () => (
    <div className="flex flex-col gap-4">
      <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface overflow-hidden">
        {renderVisualCanvas()}
      </div>

      {/* Live parameter sliders (always labeled with value + unit) */}
      {sliders.length > 0 && (
        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {sliders.map((s) => {
            const val = Number(effectiveSliderValues[s.id] ?? s.defaultValue);
            return (
              <label key={s.id} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    {s.label}
                  </span>
                  <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums">
                    {val}
                    {s.unit ? ` ${s.unit}` : ''}
                  </span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={val}
                  aria-label={`${s.label}: ${val}${s.unit ? ` ${s.unit}` : ''}`}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    setSliderValues((prev) => ({ ...prev, [s.id]: nextVal }));
                  }}
                  className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
              </label>
            );
          })}
        </div>
      )}

      {/* Step-by-step animation controls */}
      {steps.length > 0 && (
        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-3">
          {activeStep && (
            <div>
              <div className="font-label text-label-md text-light-primary dark:text-dark-primary">
                Step {activeStepIdx + 1}: {activeStep.title}
              </div>
              <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface mt-0.5">
                {activeStep.description}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (activeStepIdx >= steps.length - 1) setActiveStepIdx(0);
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3 py-1 font-label text-label-md"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  {isPlaying ? 'pause' : 'play_arrow'}
                </span>
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                disabled={activeStepIdx <= 0}
                onClick={() => {
                  setIsPlaying(false);
                  setActiveStepIdx((p) => Math.max(0, p - 1));
                }}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-label-sm disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={activeStepIdx >= steps.length - 1}
                onClick={() => {
                  setIsPlaying(false);
                  setActiveStepIdx((p) => Math.min(steps.length - 1, p + 1));
                }}
                className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-label-sm disabled:opacity-40"
              >
                Next step
              </button>
            </div>

            <label className="flex items-center gap-2.5 flex-1 min-w-[180px] max-w-xs">
              <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
                {activeStepIdx + 1}/{steps.length}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, steps.length - 1)}
                step={1}
                value={activeStepIdx}
                aria-label={`Animation step ${activeStepIdx + 1} of ${steps.length}`}
                onChange={(e) => {
                  setIsPlaying(false);
                  setActiveStepIdx(Number(e.target.value));
                }}
                className="w-full accent-light-primary dark:accent-dark-primary cursor-pointer"
              />
            </label>
          </div>
        </div>
      )}

      {/* Click-to-inspect part explanation */}
      {selectedPart && (
        <div className="rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-4 py-3 flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-md text-light-secondary dark:text-dark-secondary">
              Inspecting · {selectedPart.label}
            </span>
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              {selectedPart.description}
            </p>
          </div>
          {positionedParts.length > 1 && (
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
              Click any part to inspect
            </span>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      <figure className="my-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-label text-label-sm text-light-primary dark:text-dark-primary">
              {KIND_LABELS[payload.kind] || 'Interactive visual'}
              {payload.subtitle ? ` · ${payload.subtitle}` : ''}
            </div>
            <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
              {payload.title}
            </h4>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {positionedParts.length > 0 && (
              <button
                type="button"
                onClick={() => setInspectMode((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 font-label text-label-sm ${
                  inspectMode
                    ? 'border-light-primary text-light-primary dark:border-dark-primary dark:text-dark-primary bg-light-surface-variant/60 dark:bg-dark-surface-variant/40'
                    : 'border-light-outline-variant text-light-on-surface-variant'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  center_focus_strong
                </span>
                <span>Inspect</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                open_in_full
              </span>
              <span>Expand</span>
            </button>
          </div>
        </header>

        {renderDeck()}

        {payload.caption && (
          <figcaption className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {payload.caption}
          </figcaption>
        )}
      </figure>

      <ExpandModal
        open={expanded}
        title={payload.title}
        subtitle={payload.subtitle || KIND_LABELS[payload.kind]}
        onClose={() => setExpanded(false)}
      >
        {renderDeck()}
      </ExpandModal>
    </>
  );
}
