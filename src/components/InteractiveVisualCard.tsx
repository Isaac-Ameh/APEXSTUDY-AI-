import { useEffect, useMemo, useState } from 'react';
import { VennRegionKey, VisualPartSpec, VisualPayload } from '../types';
import { ExpandModal } from './CodeTraceBlocks';
import { Venn3DCanvas } from './Venn3DCanvas';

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
  venn_diagram: 'Interactive Set & Venn diagram',
  physics_circuit: 'Physics circuit & schematic',
  physics_diagram: 'Physics simulation & diagram',
  biology_diagram: 'Biology illustration',
  chemistry_reaction: 'Chemistry representation',
  annotated_figure: 'Annotated educational figure',
};

function resolveVennOperation(
  explicitOp?: VennRegionKey,
  highlightIds?: string[],
  stepTitle?: string,
  stepDesc?: string
): VennRegionKey | null {
  const titleAndDesc = `${stepTitle || ''} ${stepDesc || ''}`.toLowerCase();

  // Catch De Morgan's First & Second Laws cleanly from step copy even if the AI mapped them to fallback keys
  if (
    titleAndDesc.includes('complement of the union') ||
    titleAndDesc.includes("a ∪ b)'") ||
    titleAndDesc.includes('(a ∪ b)′') ||
    titleAndDesc.includes('de morgan’s first') ||
    titleAndDesc.includes("de morgan's first")
  ) {
    return 'complement_union';
  }
  if (
    titleAndDesc.includes('complement of the intersection') ||
    titleAndDesc.includes("a ∩ b)'") ||
    titleAndDesc.includes('(a ∩ b)′') ||
    titleAndDesc.includes('de morgan’s second') ||
    titleAndDesc.includes("de morgan's second")
  ) {
    return 'complement_intersection';
  }

  const candidates = [explicitOp, ...(highlightIds || []), stepTitle].filter(Boolean) as string[];
  for (const raw of candidates) {
    const s = raw.toLowerCase().trim();
    if (s === 'none' || s === 'unshaded') {
      return 'none';
    }
    if (s === 'complement_union' || s === 'nor') {
      return 'complement_union';
    }
    if (s === 'complement_intersection' || s === 'nand') {
      return 'complement_intersection';
    }
    if (
      s === 'onlyb' ||
      s === 'only_b' ||
      s === 'b_only' ||
      s === 'b_minus_a' ||
      s === 'b-a' ||
      s === 'b\\a' ||
      s.includes('in b but not a') ||
      s.includes('b only') ||
      s.includes('b \\ a') ||
      s.includes('b - a')
    ) {
      return 'onlyB';
    }
    if (
      s === 'onlya' ||
      s === 'only_a' ||
      s === 'a_only' ||
      s === 'a_minus_b' ||
      s === 'a-b' ||
      s === 'a\\b' ||
      s.includes('in a but not b') ||
      s.includes('a only') ||
      s.includes('a \\ b') ||
      s.includes('a - b')
    ) {
      return 'onlyA';
    }
    if (
      s === 'intersection' ||
      s === 'intersect' ||
      s === 'both' ||
      s === 'a_and_b' ||
      s === 'a_intersect_b' ||
      s.includes('intersection') ||
      s.includes('both a and b') ||
      s.includes('∩')
    ) {
      return 'intersection';
    }
    if (s === 'union' || s === 'a_union_b' || s.includes('union') || s.includes('∪')) {
      return 'union';
    }
    if (
      s === 'complement' ||
      s === 'outside' ||
      s.includes('complement') ||
      s.includes('neither') ||
      s.includes("'") ||
      s.includes('′')
    ) {
      return 'complement_union';
    }
    if (s === 'symmetric_diff' || s.includes('symmetric') || s.includes('△')) {
      return 'symmetric_diff';
    }
    if (s === 'all') {
      return 'all';
    }
  }
  return null;
}

function buildInitialSliders(payload: VisualPayload): Record<string, number> {
  const sliders = Array.isArray(payload.sliders) ? payload.sliders : [];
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
}

export function InteractiveVisualCard({ payload }: { payload: VisualPayload }) {
  const sliders = Array.isArray(payload.sliders) ? payload.sliders : [];
  const steps = Array.isArray(payload.steps) ? payload.steps : [];

  const [sliderValues, setSliderValues] = useState<Record<string, number>>(() => buildInitialSliders(payload));
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(
    payload.parts?.[0]?.id || payload.chemistryConfig?.atoms?.[0]?.id || null
  );
  const initialVennOp =
    resolveVennOperation(
      steps[0]?.activeOperation ?? payload.vennConfig?.activeOperation,
      steps[0]?.highlightIds,
      steps[0]?.title,
      steps[0]?.description
    ) || 'intersection';

  const [selectedVennOp, setSelectedVennOp] = useState<VennRegionKey>(initialVennOp);
  const [vennMode, setVennMode] = useState<'2d' | '3d'>('2d');
  const [inspectMode, setInspectMode] = useState(true);
  const [recallMode, setRecallMode] = useState(false);
  const [revealedPartIds, setRevealedPartIds] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState(false);

  const payloadKey = `${payload.kind}|${payload.title}|${payload.parts?.length || 0}|${steps.length}`;
  useEffect(() => {
    setSliderValues(buildInitialSliders(payload));
    setActiveStepIdx(0);
    setIsPlaying(false);
    setRecallMode(false);
    setRevealedPartIds({});
    setSelectedPartId(payload.parts?.[0]?.id || payload.chemistryConfig?.atoms?.[0]?.id || null);
    setSelectedVennOp(
      resolveVennOperation(
        steps[0]?.activeOperation ?? payload.vennConfig?.activeOperation,
        steps[0]?.highlightIds,
        steps[0]?.title,
        steps[0]?.description
      ) || 'intersection'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadKey]);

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

  // Keep selected part & Venn region synced when user advances animation steps
  useEffect(() => {
    if (!activeStep) return;
    const stepVenn = resolveVennOperation(
      activeStep.activeOperation,
      activeStep.highlightIds,
      activeStep.title,
      activeStep.description
    );
    if (stepVenn) {
      setSelectedVennOp(stepVenn);
    }
    if (Array.isArray(activeStep.highlightIds) && activeStep.highlightIds.length > 0) {
      setSelectedPartId(activeStep.highlightIds[0]);
    }
  }, [activeStepIdx, activeStep]);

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

  const renderVennDiagramSvg = () => {
    const cfg = payload.vennConfig;
    const setALabel = cfg?.setA?.label || 'A';
    const setBLabel = cfg?.setB?.label || 'B';
    const uLabel = cfg?.universalLabel || 'U';

    const rawA = cfg?.setA?.elements || [];
    const rawB = cfg?.setB?.elements || [];
    const computedIntersection =
      cfg?.regions?.intersection ??
      (rawA.length && rawB.length ? rawA.filter((x) => rawB.includes(x)) : ['3', '4']);
    const computedOnlyA =
      cfg?.regions?.onlyA ??
      (rawA.length ? rawA.filter((x) => !computedIntersection.includes(x)) : ['1', '2']);
    const computedOnlyB =
      cfg?.regions?.onlyB ??
      (rawB.length ? rawB.filter((x) => !computedIntersection.includes(x)) : ['5', '6']);
    const computedOutside = cfg?.regions?.outside ?? ['7', '8'];

    const op = selectedVennOp;
    const hlOnlyA =
      op === 'onlyA' ||
      op === 'union' ||
      op === 'symmetric_diff' ||
      op === 'complement_intersection' ||
      op === 'all';
    const hlIntersection = op === 'intersection' || op === 'union' || op === 'all';
    const hlOnlyB =
      op === 'onlyB' ||
      op === 'union' ||
      op === 'symmetric_diff' ||
      op === 'complement_intersection' ||
      op === 'all';
    const hlOutside =
      op === 'complement' ||
      op === 'complement_union' ||
      op === 'complement_intersection' ||
      op === 'all';

    const opMeta: Record<
      VennRegionKey,
      { formula: string; title: string; meaning: string; elements: string[] }
    > = {
      none: {
        formula: uLabel,
        title: 'Base Venn regions (unshaded)',
        meaning: `Click any operation button or Next Step below to highlight a region in ${uLabel}.`,
        elements: [...computedOnlyA, ...computedIntersection, ...computedOnlyB, ...computedOutside],
      },
      onlyA: {
        formula: `${setALabel} \\ ${setBLabel}`,
        title: `Elements in ${setALabel} only`,
        meaning: `Elements belonging to ${setALabel} that are NOT in ${setBLabel}.`,
        elements: computedOnlyA,
      },
      intersection: {
        formula: `${setALabel} ∩ ${setBLabel}`,
        title: `Intersection (${setALabel} and ${setBLabel})`,
        meaning: `Elements common to BOTH ${setALabel} and ${setBLabel}.`,
        elements: computedIntersection,
      },
      onlyB: {
        formula: `${setBLabel} \\ ${setALabel}`,
        title: `Elements in ${setBLabel} only`,
        meaning: `Elements belonging to ${setBLabel} that are NOT in ${setALabel}.`,
        elements: computedOnlyB,
      },
      union: {
        formula: `${setALabel} ∪ ${setBLabel}`,
        title: `Union (${setALabel} or ${setBLabel})`,
        meaning: `All elements in ${setALabel}, in ${setBLabel}, or in both.`,
        elements: [...computedOnlyA, ...computedIntersection, ...computedOnlyB],
      },
      symmetric_diff: {
        formula: `${setALabel} △ ${setBLabel}`,
        title: `Symmetric difference`,
        meaning: `Elements in ${setALabel} or ${setBLabel}, excluding their intersection.`,
        elements: [...computedOnlyA, ...computedOnlyB],
      },
      complement: {
        formula: `(${setALabel} ∪ ${setBLabel})′`,
        title: `Complement of union (De Morgan's 1st Law)`,
        meaning: `Elements in ${uLabel} that are outside both ${setALabel} and ${setBLabel}: (${setALabel} ∪ ${setBLabel})′ = ${setALabel}′ ∩ ${setBLabel}′.`,
        elements: computedOutside,
      },
      complement_union: {
        formula: `(${setALabel} ∪ ${setBLabel})′ = ${setALabel}′ ∩ ${setBLabel}′`,
        title: `De Morgan's First Law`,
        meaning: `Complement of the union equals the intersection of the complements (outside region only).`,
        elements: computedOutside,
      },
      complement_intersection: {
        formula: `(${setALabel} ∩ ${setBLabel})′ = ${setALabel}′ ∪ ${setBLabel}′`,
        title: `De Morgan's Second Law`,
        meaning: `Complement of the intersection equals everything outside ${setALabel} ∩ ${setBLabel} (${setALabel} only, ${setBLabel} only, and outside).`,
        elements: [...computedOnlyA, ...computedOnlyB, ...computedOutside],
      },
      all: {
        formula: uLabel,
        title: `Universal set ${uLabel}`,
        meaning: `All elements across every region of the Venn diagram.`,
        elements: [...computedOnlyA, ...computedIntersection, ...computedOnlyB, ...computedOutside],
      },
    };

    const activeInfo = opMeta[op] || opMeta.none;
    const uid = payload.title.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'venn';
    const W = 640;
    const H = 310;
    const cxA = 250;
    const cyA = 160;
    const cxB = 390;
    const cyB = 160;
    const R = 104;

    const ACTIVE_FILL = '#F4B97A';
    const ACTIVE_INTERSECT_FILL = '#DCE5DF';
    const MUTED_FILL = '#FBF9F5';

    return (
      <div className="flex flex-col gap-3 p-3 sm:p-4 bg-[#FBF9F5]">
        {/* Interactive Set Operation Switcher + 2D/3D Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'onlyA' as const, label: `${setALabel} \\ ${setBLabel}` },
                { key: 'intersection' as const, label: `${setALabel} ∩ ${setBLabel}` },
                { key: 'onlyB' as const, label: `${setBLabel} \\ ${setALabel}` },
                { key: 'union' as const, label: `${setALabel} ∪ ${setBLabel}` },
                { key: 'symmetric_diff' as const, label: `${setALabel} △ ${setBLabel}` },
                { key: 'complement_union' as const, label: `(${setALabel} ∪ ${setBLabel})′` },
                { key: 'complement_intersection' as const, label: `(${setALabel} ∩ ${setBLabel})′` },
              ] as const
            ).map((btn) => {
              const active =
                selectedVennOp === btn.key ||
                (btn.key === 'complement_union' && selectedVennOp === 'complement');
              return (
                <button
                  key={btn.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedVennOp(btn.key)}
                  className={`min-h-[38px] rounded-DEFAULT px-3 py-1.5 font-mono text-mono-sm transition-colors ${
                    active
                      ? 'bg-light-primary text-light-on-primary font-semibold'
                      : 'border border-light-outline-variant bg-white text-light-on-surface hover:bg-light-surface-container-low'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-pressed={vennMode === '3d'}
            onClick={() => setVennMode((m) => (m === '2d' ? '3d' : '2d'))}
            className={`min-h-[38px] inline-flex items-center gap-1 rounded-full border px-3.5 py-1.5 font-label text-label-sm transition-colors shrink-0 ${
              vennMode === '3d'
                ? 'border-light-primary bg-light-primary text-light-on-primary'
                : 'border-light-outline-variant bg-white text-light-on-surface hover:bg-light-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              view_in_ar
            </span>
            <span>{vennMode === '3d' ? '2D view' : '3D view'}</span>
          </button>
        </div>

        {vennMode === '3d' ? (
          <Venn3DCanvas
            selectedOp={selectedVennOp}
            hlOnlyA={hlOnlyA}
            hlIntersection={hlIntersection}
            hlOnlyB={hlOnlyB}
            hlOutside={hlOutside}
            onSelectOp={(nextOp) => setSelectedVennOp(nextOp)}
            onFallbackTo2D={() => setVennMode('2d')}
          />
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto max-h-[340px] select-none" role="img" aria-label={payload.title}>
            <defs>
              <clipPath id={`clipA-${uid}`}>
                <circle cx={cxA} cy={cyA} r={R} />
              </clipPath>
              <clipPath id={`clipB-${uid}`}>
                <circle cx={cxB} cy={cyB} r={R} />
              </clipPath>
              <mask id={`maskOnlyA-${uid}`}>
                <rect x={0} y={0} width={W} height={H} fill="white" />
                <circle cx={cxB} cy={cyB} r={R} fill="black" />
              </mask>
              <mask id={`maskOnlyB-${uid}`}>
                <rect x={0} y={0} width={W} height={H} fill="white" />
                <circle cx={cxA} cy={cyA} r={R} fill="black" />
              </mask>
              <mask id={`maskOutside-${uid}`}>
                <rect x={0} y={0} width={W} height={H} fill="white" />
                <circle cx={cxA} cy={cyA} r={R} fill="black" />
                <circle cx={cxB} cy={cyB} r={R} fill="black" />
              </mask>
            </defs>

            {/* Universal Set Rectangle */}
            <rect
              x={28}
              y={22}
              width={W - 56}
              height={H - 44}
              rx={12}
              fill={hlOutside ? '#EFE0C9' : '#FFFFFF'}
              stroke="#404945"
              strokeWidth={2}
              mask={`url(#maskOutside-${uid})`}
              onClick={() => setSelectedVennOp('complement_union')}
              className="cursor-pointer transition-colors"
            />

            {/* Region: Elements in A only (A \ B) */}
            <circle
              cx={cxA}
              cy={cyA}
              r={R}
              fill={hlOnlyA ? ACTIVE_FILL : MUTED_FILL}
              fillOpacity={hlOnlyA ? 0.72 : 1}
              mask={`url(#maskOnlyA-${uid})`}
              onClick={() => setSelectedVennOp('onlyA')}
              className="cursor-pointer transition-all"
            />

            {/* Region: Elements in B only (B \ A) */}
            <circle
              cx={cxB}
              cy={cyB}
              r={R}
              fill={hlOnlyB ? ACTIVE_FILL : MUTED_FILL}
              fillOpacity={hlOnlyB ? 0.72 : 1}
              mask={`url(#maskOnlyB-${uid})`}
              onClick={() => setSelectedVennOp('onlyB')}
              className="cursor-pointer transition-all"
            />

            {/* Region: Intersection (A ∩ B) */}
            <circle
              cx={cxB}
              cy={cyB}
              r={R}
              fill={hlIntersection ? ACTIVE_INTERSECT_FILL : MUTED_FILL}
              fillOpacity={hlIntersection ? 0.92 : 1}
              clipPath={`url(#clipA-${uid})`}
              onClick={() => setSelectedVennOp('intersection')}
              className="cursor-pointer transition-all"
            />

            {/* Outer border strokes */}
            <rect
              x={28}
              y={22}
              width={W - 56}
              height={H - 44}
              rx={12}
              fill="none"
              stroke="#404945"
              strokeWidth={2}
              pointerEvents="none"
            />
            <circle cx={cxA} cy={cyA} r={R} fill="none" stroke="#003629" strokeWidth={2.5} pointerEvents="none" />
            <circle cx={cxB} cy={cyB} r={R} fill="none" stroke="#8E4E00" strokeWidth={2.5} pointerEvents="none" />

            {/* Set labels */}
            <text x={44} y={46} fontSize={14} fontWeight="bold" fill="#1B1C1A" fontFamily="Space Mono, monospace">
              {uLabel}
            </text>
            <text x={cxA - 68} y={50} fontSize={15} fontWeight="bold" fill="#003629" fontFamily="Space Grotesk, sans-serif">
              Set {setALabel}
            </text>
            <text x={cxB + 26} y={50} fontSize={15} fontWeight="bold" fill="#8E4E00" fontFamily="Space Grotesk, sans-serif">
              Set {setBLabel}
            </text>

            {/* Region Labels & Element Lists */}
            <g onClick={() => setSelectedVennOp('onlyA')} className="cursor-pointer">
              <text x={cxA - 52} y={cyA - 10} textAnchor="middle" fontSize={11} fontWeight="600" fill="#404945" fontFamily="Space Mono, monospace">
                {setALabel} \ {setBLabel}
              </text>
              <text x={cxA - 52} y={cyA + 12} textAnchor="middle" fontSize={13} fontWeight="bold" fill="#1B1C1A" fontFamily="Space Mono, monospace">
                {computedOnlyA.slice(0, 4).join(', ')}
              </text>
            </g>

            <g onClick={() => setSelectedVennOp('intersection')} className="cursor-pointer">
              <text x={(cxA + cxB) / 2} y={cyA - 10} textAnchor="middle" fontSize={11} fontWeight="600" fill="#003629" fontFamily="Space Mono, monospace">
                {setALabel} ∩ {setBLabel}
              </text>
              <text x={(cxA + cxB) / 2} y={cyA + 12} textAnchor="middle" fontSize={13} fontWeight="bold" fill="#003629" fontFamily="Space Mono, monospace">
                {computedIntersection.slice(0, 4).join(', ')}
              </text>
            </g>

            <g onClick={() => setSelectedVennOp('onlyB')} className="cursor-pointer">
              <text x={cxB + 52} y={cyB - 10} textAnchor="middle" fontSize={11} fontWeight="600" fill="#404945" fontFamily="Space Mono, monospace">
                {setBLabel} \ {setALabel}
              </text>
              <text x={cxB + 52} y={cyB + 12} textAnchor="middle" fontSize={13} fontWeight="bold" fill="#1B1C1A" fontFamily="Space Mono, monospace">
                {computedOnlyB.slice(0, 4).join(', ')}
              </text>
            </g>

            {computedOutside.length > 0 && (
              <g onClick={() => setSelectedVennOp('complement_union')} className="cursor-pointer">
                <text x={W - 95} y={H - 36} textAnchor="middle" fontSize={11} fill="#404945" fontFamily="Space Mono, monospace">
                  Outside: {computedOutside.slice(0, 4).join(', ')}
                </text>
              </g>
            )}
          </svg>
        )}

        {/* Active Region Readout */}
        <div className="rounded-DEFAULT border border-light-outline-variant bg-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-mono text-mono-sm text-light-primary font-semibold mr-2">
              {activeInfo.formula}
            </span>
            <span className="font-label text-label-md text-light-on-surface">
              {activeInfo.title}
            </span>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {activeInfo.meaning}
            </p>
          </div>
          <div className="font-mono text-mono-sm text-light-on-surface bg-light-surface-container-low px-2.5 py-1 rounded-sm shrink-0">
            {'{ '}
            {activeInfo.elements.length > 0 ? activeInfo.elements.join(', ') : '∅'}
            {' }'}
          </div>
        </div>
      </div>
    );
  };

  const renderNodeDiagramSvg = () => {
    if (positionedParts.length === 0) return null;
    const edges = Array.isArray(payload.edges) ? payload.edges : [];
    const maxY = Math.max(300, ...positionedParts.map((p) => p.cy + p.h / 2 + 45));
    const maxX = Math.max(640, ...positionedParts.map((p) => p.cx + p.w / 2 + 45));
    const hasActiveStepHighlights = highlightSet.size > 0;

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
          const edgeActive = highlightSet.has(edge.from) || highlightSet.has(edge.to);
          return (
            <g key={idx} opacity={hasActiveStepHighlights && !edgeActive ? 0.45 : 1}>
              <line
                x1={from.cx}
                y1={from.cy}
                x2={to.cx}
                y2={to.cy}
                stroke={edgeActive ? '#8E4E00' : '#404945'}
                strokeWidth={edgeActive ? 2.4 : 2}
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
          const isActive = isSelected || isHighlighted;
          const isHiddenLabel = recallMode && !revealedPartIds[part.id];
          const strokeWidth = isActive ? 3 : 1.75;
          const stroke = isActive ? '#8E4E00' : pal.stroke;
          const fillColor = isHiddenLabel
            ? '#F5F3EF'
            : isHighlighted
              ? '#FFE2C2'
              : isSelected
                ? '#FFEEE2'
                : pal.fill;
          const opacity = hasActiveStepHighlights && !isActive ? 0.58 : 1;

          return (
            <g
              key={part.id}
              opacity={opacity}
              onClick={() => {
                if (inspectMode || true) {
                  setSelectedPartId(part.id);
                  if (recallMode) {
                    setRevealedPartIds((prev) => ({ ...prev, [part.id]: true }));
                  }
                }
              }}
              className="cursor-pointer transition-opacity"
              role="button"
              tabIndex={0}
              aria-label={isHiddenLabel ? `Reveal part ${idx + 1}` : `Inspect ${part.label}`}
            >
              {part.shape === 'diamond' ? (
                <polygon
                  points={`${part.cx},${part.cy - part.h / 2} ${part.cx + part.w / 2},${part.cy} ${part.cx},${part.cy + part.h / 2} ${part.cx - part.w / 2},${part.cy}`}
                  fill={fillColor}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={isHiddenLabel ? '5 4' : undefined}
                />
              ) : part.shape === 'circle' || part.shape === 'pin' ? (
                <circle
                  cx={part.cx}
                  cy={part.cy}
                  r={Math.min(part.w, part.h) / 2}
                  fill={fillColor}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={isHiddenLabel ? '5 4' : undefined}
                />
              ) : part.shape === 'ellipse' ? (
                <ellipse
                  cx={part.cx}
                  cy={part.cy}
                  rx={part.w / 2}
                  ry={part.h / 2}
                  fill={fillColor}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={isHiddenLabel ? '5 4' : undefined}
                />
              ) : (
                <rect
                  x={part.cx - part.w / 2}
                  y={part.cy - part.h / 2}
                  width={part.w}
                  height={part.h}
                  rx={part.shape === 'pill' ? 24 : 10}
                  fill={fillColor}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={isHiddenLabel ? '5 4' : undefined}
                />
              )}

              {part.shape === 'pin' ? (
                <text x={part.cx} y={part.cy + 4} textAnchor="middle" fontSize={13} fontWeight="bold" fill="#1B1C1A" fontFamily="Space Mono, monospace">
                  {isHiddenLabel ? `?${idx + 1}` : idx + 1}
                </text>
              ) : isHiddenLabel ? (
                <>
                  <text x={part.cx} y={part.cy - 2} textAnchor="middle" fontSize={13} fontWeight="700" fill="#8E4E00" fontFamily="Space Mono, monospace">
                    ? Part {idx + 1}
                  </text>
                  <text x={part.cx} y={part.cy + 13} textAnchor="middle" fontSize={10} fill="#404945" fontFamily="Instrument Sans, sans-serif">
                    Tap to reveal
                  </text>
                </>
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
    if (payload.kind === 'venn_diagram' || payload.vennConfig) {
      return renderVennDiagramSvg();
    }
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
                className="min-h-[38px] inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3.5 py-1.5 font-label text-label-md"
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
                className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm disabled:opacity-40"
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
                className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm disabled:opacity-40"
              >
                Next step
              </button>
            </div>

            <label className="flex items-center gap-2.5 flex-1 min-w-[140px] sm:min-w-[180px] w-full sm:w-auto max-w-xs">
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
      {recallMode && positionedParts.length > 0 && (!selectedPart || !revealedPartIds[selectedPart.id]) ? (
        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
            Label Recall Quiz active — try naming each hidden part in your head, then tap it to reveal.
          </span>
          <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary tabular-nums shrink-0">
            {Object.values(revealedPartIds).filter(Boolean).length}/{positionedParts.length} revealed
          </span>
        </div>
      ) : selectedPart ? (
        <div className="rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-label text-label-md text-light-secondary dark:text-dark-secondary">
              {recallMode ? 'Revealed' : 'Inspecting'} · {selectedPart.label}
            </span>
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              {selectedPart.description}
            </p>
          </div>
          {positionedParts.length > 1 && (
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0 tabular-nums">
              {recallMode
                ? `${Object.values(revealedPartIds).filter(Boolean).length}/${positionedParts.length} revealed`
                : 'Tap any part to inspect'}
            </span>
          )}
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      <figure className="my-3 md:my-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-5 flex flex-col gap-3.5 sm:gap-4 min-w-0 max-w-full">
        <header className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-label text-label-sm text-light-primary dark:text-dark-primary">
              {KIND_LABELS[payload.kind] || 'Interactive visual'}
              {payload.subtitle ? ` · ${payload.subtitle}` : ''}
            </div>
            <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface line-clamp-2 sm:truncate">
              {payload.title}
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {positionedParts.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setRecallMode((v) => {
                    const next = !v;
                    setRevealedPartIds({});
                    if (next) setSelectedPartId(null);
                    return next;
                  });
                }}
                className={`min-h-[38px] inline-flex items-center gap-1 rounded-full border px-3 py-1.5 font-label text-label-sm transition-colors ${
                  recallMode
                    ? 'border-light-primary bg-light-primary text-light-on-primary dark:border-dark-primary dark:bg-dark-primary dark:text-dark-on-primary'
                    : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  {recallMode ? 'visibility' : 'visibility_off'}
                </span>
                <span>{recallMode ? 'Show labels' : 'Hide labels'}</span>
              </button>
            )}
            {positionedParts.length > 0 && !recallMode && (
              <button
                type="button"
                onClick={() => setInspectMode((v) => !v)}
                className={`min-h-[38px] inline-flex items-center gap-1 rounded-full border px-3 py-1.5 font-label text-label-sm ${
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
              className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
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
