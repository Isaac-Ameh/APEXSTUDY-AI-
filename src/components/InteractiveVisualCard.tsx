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

function wrapSvgText(text: string, maxCharsPerLine: number, maxLines = 2): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else if (!current) {
      lines.push(word.slice(0, maxCharsPerLine - 1) + '…');
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        // Put remaining text on final line cleanly
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // If there were leftover words beyond maxLines, append ellipsis on final line
  const joinedLen = lines.join(' ').length;
  if (joinedLen < clean.length && lines.length > 0) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] =
      last.length >= maxCharsPerLine - 1 ? `${last.slice(0, maxCharsPerLine - 2)}…` : `${last}…`;
  }
  return lines;
}

function cleanStepTitle(rawTitle: string): string {
  return (rawTitle || '').replace(/^\s*(step|stage)\s*\d+\s*[:\-–—.]\s*/i, '').trim() || rawTitle;
}

type PositionedPart = VisualPartSpec & {
  cx: number;
  cy: number;
  w: number;
  h: number;
  labelLines: string[];
  sublabelLines: string[];
};

function layoutPartsIfNeeded(parts: VisualPartSpec[], kind: VisualPayload['kind']): PositionedPart[] {
  const count = parts.length;
  if (count === 0) return [];

  // Pre-compute clean wrapped lines and generous card sizes so text NEVER clips or overflows
  const sized = parts.map((p) => {
    const isPin = p.shape === 'pin';
    const labelLines = isPin ? [] : wrapSvgText(p.label || '', 22, 2);
    const sublabelLines = isPin || !p.sublabel ? [] : wrapSvgText(p.sublabel, 25, 2);
    const maxLabelLen = labelLines.reduce((m, l) => Math.max(m, l.length), 0);
    const maxSubLen = sublabelLines.reduce((m, l) => Math.max(m, l.length), 0);

    const w = isPin
      ? 48
      : Math.max(164, Math.min(236, Math.max(maxLabelLen * 7.6 + 34, maxSubLen * 6.5 + 32)));
    const h = isPin
      ? 48
      : Math.max(
          58,
          24 + labelLines.length * 16 + (sublabelLines.length > 0 ? 6 + sublabelLines.length * 13 : 0)
        );
    return { ...p, w, h, labelLines, sublabelLines };
  });

  // Check if AI provided explicit coordinates AND whether any two boxes collide
  const allHaveCoords = sized.every((p) => typeof p.x === 'number' && typeof p.y === 'number');
  let hasCollision = false;
  if (allHaveCoords) {
    for (let i = 0; i < sized.length; i++) {
      for (let j = i + 1; j < sized.length; j++) {
        const a = sized[i];
        const b = sized[j];
        const minDx = (a.w + b.w) / 2 + 16;
        const minDy = (a.h + b.h) / 2 + 14;
        if (Math.abs((a.x as number) - (b.x as number)) < minDx && Math.abs((a.y as number) - (b.y as number)) < minDy) {
          hasCollision = true;
          break;
        }
      }
      if (hasCollision) break;
    }
  }

  if (allHaveCoords && !hasCollision) {
    // Normalize coordinates into positive canvas space with clean outer padding
    const minLeft = Math.min(...sized.map((p) => (p.x as number) - p.w / 2));
    const minTop = Math.min(...sized.map((p) => (p.y as number) - p.h / 2));
    const padX = 56;
    const padY = 56;
    const shiftX = minLeft < padX ? padX - minLeft : 0;
    const shiftY = minTop < padY ? padY - minTop : 0;
    return sized.map((p) => ({
      ...p,
      cx: (p.x as number) + shiftX,
      cy: (p.y as number) + shiftY,
    }));
  }

  // Spacious, centered, collision-free auto-grid layout
  const cols =
    count <= 2 ? count : count <= 4 ? 2 : kind === 'flowchart' && count === 3 ? 3 : count <= 6 ? 3 : 3;
  const maxCardW = Math.max(...sized.map((p) => p.w));
  const maxCardH = Math.max(...sized.map((p) => p.h));
  const colGap = 44;
  const rowGap = 40;
  const padX = 64;
  const padY = 56;

  const totalRows = Math.ceil(count / cols);
  const fullGridWidth = cols * maxCardW + (cols - 1) * colGap;

  return sized.map((p, idx) => {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const itemsInThisRow = row === totalRows - 1 ? count - row * cols : cols;
    const rowWidth = itemsInThisRow * maxCardW + (itemsInThisRow - 1) * colGap;
    const rowOffsetX = (fullGridWidth - rowWidth) / 2;

    const cx = padX + rowOffsetX + col * (maxCardW + colGap) + maxCardW / 2;
    const cy = padY + row * (maxCardH + rowGap) + maxCardH / 2;
    return { ...p, cx, cy };
  });
}

const KIND_LABELS: Record<VisualPayload['kind'], string> = {
  flowchart: 'Flowchart & decision tree',
  cs_structure: 'Computer science diagram',
  math_plot: 'Math graph & function plot',
  venn_diagram: 'Interactive Set & Venn diagram',
  concept_map: 'Interactive concept map',
  accounting_sheet: 'Accounting & financial visual',
  physics_circuit: 'Physics circuit & schematic',
  physics_diagram: 'Physics simulation & diagram',
  biology_diagram: 'Biology illustration',
  chemistry_reaction: 'Chemistry representation',
  annotated_figure: 'Annotated educational figure',
};

function isConceptualVennPayload(payload: VisualPayload): boolean {
  const cfg = payload.vennConfig;
  if (!cfg) return false;
  if (cfg.mode === 'conceptual') return true;
  if (cfg.mode === 'set_theory') return false;

  const labelA = (cfg.setA?.label || '').trim();
  const labelB = (cfg.setB?.label || '').trim();
  const hasDescriptiveLabels = labelA.length > 3 || labelB.length > 3;
  const allItems = [
    ...(cfg.setA?.elements || []),
    ...(cfg.setB?.elements || []),
    ...(cfg.regions?.onlyA || []),
    ...(cfg.regions?.intersection || []),
    ...(cfg.regions?.onlyB || []),
  ];
  const hasProseItems = allItems.some((item) => String(item).trim().length > 10 || String(item).includes(' '));
  return hasDescriptiveLabels || hasProseItems;
}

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
  const [conceptualVennRegion, setConceptualVennRegion] = useState<'onlyA' | 'intersection' | 'onlyB'>('intersection');
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(
    payload.conceptMapConfig?.branches?.[0]?.id || null
  );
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
    setSelectedBranchId(payload.conceptMapConfig?.branches?.[0]?.id || null);
    setConceptualVennRegion('intersection');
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

  const isConceptualVenn = isConceptualVennPayload(payload);

  const renderConceptualVennDiagram = () => {
    const cfg = payload.vennConfig;
    const leftLabel = cfg?.setA?.label || 'Concept A';
    const rightLabel = cfg?.setB?.label || 'Concept B';

    const rawA = cfg?.setA?.elements || [];
    const rawB = cfg?.setB?.elements || [];
    const sharedPoints =
      cfg?.regions?.intersection && cfg.regions.intersection.length > 0
        ? cfg.regions.intersection
        : rawA.filter((x) => rawB.includes(x));
    const leftOnlyPoints =
      cfg?.regions?.onlyA && cfg.regions.onlyA.length > 0
        ? cfg.regions.onlyA
        : rawA.filter((x) => !sharedPoints.includes(x));
    const rightOnlyPoints =
      cfg?.regions?.onlyB && cfg.regions.onlyB.length > 0
        ? cfg.regions.onlyB
        : rawB.filter((x) => !sharedPoints.includes(x));

    const regionMeta: Record<
      'onlyA' | 'intersection' | 'onlyB',
      { heading: string; subtitle: string; points: string[] }
    > = {
      onlyA: {
        heading: `Distinct to ${leftLabel}`,
        subtitle: `Qualities or scope unique to ${leftLabel}.`,
        points: leftOnlyPoints,
      },
      intersection: {
        heading: `Shared between ${leftLabel} & ${rightLabel}`,
        subtitle: `Core ideas, goals, or methods both concepts have in common.`,
        points: sharedPoints,
      },
      onlyB: {
        heading: `Distinct to ${rightLabel}`,
        subtitle: `Qualities or scope unique to ${rightLabel}.`,
        points: rightOnlyPoints,
      },
    };

    const active = regionMeta[conceptualVennRegion];
    const uid = payload.title.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'cvenn';
    const W = 640;
    const H = 268;
    const cxA = 235;
    const cyA = 148;
    const cxB = 405;
    const cyB = 148;
    const R = 104;

    const hlLeft = conceptualVennRegion === 'onlyA';
    const hlShared = conceptualVennRegion === 'intersection';
    const hlRight = conceptualVennRegion === 'onlyB';

    return (
      <div className="flex flex-col gap-3 p-3.5 sm:p-4 bg-[#FBF9F5] dark:bg-dark-surface-container">
        {/* Clean Conceptual Region Switcher (zero math set notation) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'onlyA' as const, label: leftLabel },
              { key: 'intersection' as const, label: 'Shared overlap' },
              { key: 'onlyB' as const, label: rightLabel },
            ] as const
          ).map((tab) => {
            const isActive = conceptualVennRegion === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => setConceptualVennRegion(tab.key)}
                className={`min-h-[38px] rounded-full px-3.5 py-1.5 font-label text-label-md transition-colors ${
                  isActive
                    ? 'bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary font-semibold'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="rounded-DEFAULT bg-[#FBF9F5] p-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto max-h-[280px] select-none"
            role="img"
            aria-label={payload.title}
          >
          <defs>
            <clipPath id={`cclipA-${uid}`}>
              <circle cx={cxA} cy={cyA} r={R} />
            </clipPath>
            <mask id={`cmaskOnlyA-${uid}`}>
              <rect x={0} y={0} width={W} height={H} fill="white" />
              <circle cx={cxB} cy={cyB} r={R} fill="black" />
            </mask>
            <mask id={`cmaskOnlyB-${uid}`}>
              <rect x={0} y={0} width={W} height={H} fill="white" />
              <circle cx={cxA} cy={cyA} r={R} fill="black" />
            </mask>
          </defs>

          <circle
            cx={cxA}
            cy={cyA}
            r={R}
            fill={hlLeft ? '#DCE5DF' : '#FFFFFF'}
            fillOpacity={hlLeft ? 0.92 : 0.85}
            mask={`url(#cmaskOnlyA-${uid})`}
            onClick={() => setConceptualVennRegion('onlyA')}
            className="cursor-pointer transition-all"
          />
          <circle
            cx={cxB}
            cy={cyB}
            r={R}
            fill={hlRight ? '#F4D8B4' : '#FFFFFF'}
            fillOpacity={hlRight ? 0.88 : 0.85}
            mask={`url(#cmaskOnlyB-${uid})`}
            onClick={() => setConceptualVennRegion('onlyB')}
            className="cursor-pointer transition-all"
          />
          <circle
            cx={cxB}
            cy={cyB}
            r={R}
            fill={hlShared ? '#C7DED3' : '#F3EFE7'}
            fillOpacity={hlShared ? 0.96 : 0.85}
            clipPath={`url(#cclipA-${uid})`}
            onClick={() => setConceptualVennRegion('intersection')}
            className="cursor-pointer transition-all"
          />

          <circle cx={cxA} cy={cyA} r={R} fill="none" stroke="#003629" strokeWidth={2.2} pointerEvents="none" />
          <circle cx={cxB} cy={cyB} r={R} fill="none" stroke="#8E4E00" strokeWidth={2.2} pointerEvents="none" />

          {/* Clean Top Headings */}
          <text
            x={cxA - 28}
            y={28}
            textAnchor="middle"
            fontSize={14}
            fontWeight="700"
            fill="#003629"
            fontFamily="Space Grotesk, sans-serif"
          >
            {leftLabel.length > 26 ? `${leftLabel.slice(0, 25)}…` : leftLabel}
          </text>
          <text
            x={cxB + 28}
            y={28}
            textAnchor="middle"
            fontSize={14}
            fontWeight="700"
            fill="#8E4E00"
            fontFamily="Space Grotesk, sans-serif"
          >
            {rightLabel.length > 26 ? `${rightLabel.slice(0, 25)}…` : rightLabel}
          </text>

          {/* Concise region indicators inside circles */}
          <g onClick={() => setConceptualVennRegion('onlyA')} className="cursor-pointer">
            <text
              x={cxA - 42}
              y={cyA - 4}
              textAnchor="middle"
              fontSize={12}
              fontWeight="700"
              fill="#003629"
              fontFamily="Inter, sans-serif"
            >
              Unique focus
            </text>
            <text
              x={cxA - 42}
              y={cyA + 16}
              textAnchor="middle"
              fontSize={11}
              fill="#404945"
              fontFamily="Inter, sans-serif"
            >
              {leftOnlyPoints.length} {leftOnlyPoints.length === 1 ? 'point' : 'points'}
            </text>
          </g>

          <g onClick={() => setConceptualVennRegion('intersection')} className="cursor-pointer">
            <text
              x={(cxA + cxB) / 2}
              y={cyA - 4}
              textAnchor="middle"
              fontSize={12}
              fontWeight="700"
              fill="#003629"
              fontFamily="Inter, sans-serif"
            >
              Shared
            </text>
            <text
              x={(cxA + cxB) / 2}
              y={cyA + 16}
              textAnchor="middle"
              fontSize={11}
              fill="#003629"
              fontFamily="Inter, sans-serif"
            >
              {sharedPoints.length} {sharedPoints.length === 1 ? 'point' : 'points'}
            </text>
          </g>

          <g onClick={() => setConceptualVennRegion('onlyB')} className="cursor-pointer">
            <text
              x={cxB + 42}
              y={cyA - 4}
              textAnchor="middle"
              fontSize={12}
              fontWeight="700"
              fill="#8E4E00"
              fontFamily="Inter, sans-serif"
            >
              Unique focus
            </text>
            <text
              x={cxB + 42}
              y={cyA + 16}
              textAnchor="middle"
              fontSize={11}
              fill="#404945"
              fontFamily="Inter, sans-serif"
            >
              {rightOnlyPoints.length} {rightOnlyPoints.length === 1 ? 'point' : 'points'}
            </text>
          </g>
        </svg>
        </div>

        {/* Clean Conceptual Readout Card */}
        <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface-container-low p-3.5 sm:p-4 flex flex-col gap-2">
          <div>
            <div className="font-label text-label-md text-light-primary dark:text-dark-primary font-semibold">
              {active.heading}
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {active.subtitle}
            </p>
          </div>
          {active.points.length > 0 ? (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {active.points.map((pt, idx) => (
                <li
                  key={`${conceptualVennRegion}-${idx}`}
                  className="rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface flex items-start gap-2"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-light-primary dark:bg-dark-primary mt-1.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="font-body text-body-sm text-light-on-surface-variant italic">
              Tap another region above to view key points.
            </p>
          )}
        </div>
      </div>
    );
  };

  const renderConceptMap = () => {
    const cfg = payload.conceptMapConfig;
    const branches =
      cfg?.branches && cfg.branches.length > 0
        ? cfg.branches
        : (payload.parts || []).map((p, idx) => ({
            id: p.id || `branch-${idx}`,
            label: p.label,
            summary: p.description,
            details: [] as string[],
            example: undefined as string | undefined,
            examTip: undefined as string | undefined,
            tone: (idx % 3 === 0 ? 'primary' : idx % 3 === 1 ? 'secondary' : 'accent') as
              | 'primary'
              | 'secondary'
              | 'accent',
          }));

    if (branches.length === 0) return null;
    const centerLabel = cfg?.centerLabel || payload.title;
    const centerSummary = cfg?.centerSummary || payload.subtitle;
    const activeIdx = Math.max(
      0,
      branches.findIndex((b) => b.id === selectedBranchId)
    );
    const activeBranch = branches[activeIdx] || branches[0];
    const isCauseEffect = cfg?.layout === 'cause_effect';

    const goToBranch = (nextIdx: number) => {
      const wrapped = (nextIdx + branches.length) % branches.length;
      setSelectedBranchId(branches[wrapped].id);
    };

    return (
      <div className="flex flex-col gap-4 p-4 sm:p-5 bg-zinc-50 dark:bg-zinc-950">
        {/* Central Core Concept Header */}
        <div className="rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-zinc-400 dark:text-zinc-600">
              {isCauseEffect ? 'Cause & Effect Chain' : 'Core Concept Breakdown'}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-amber-400 dark:text-amber-600 font-semibold">
              {activeIdx + 1} / {branches.length}
            </span>
          </div>
          <div className="font-headline text-title-md sm:text-headline-sm font-bold leading-snug">
            {centerLabel}
          </div>
          {centerSummary && (
            <p className="font-body text-body-sm text-zinc-300 dark:text-zinc-700 text-pretty">
              {centerSummary}
            </p>
          )}
        </div>

        {/* Interactive Selector: Cause->Effect Flow Chain OR Clean Numbered Pillar Pills */}
        {isCauseEffect ? (
          <div className="flex flex-col sm:flex-row sm:items-stretch gap-2">
            {branches.map((branch, idx) => {
              const isSelected = activeBranch?.id === branch.id;
              return (
                <div key={branch.id} className="flex flex-col sm:flex-row sm:items-center gap-1.5 flex-1 min-w-0">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedBranchId(branch.id)}
                    className={`w-full h-full text-left rounded-xl border p-3 transition-all flex flex-col gap-1 min-h-[64px] ${
                      isSelected
                        ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950 shadow-sm'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:border-zinc-400 dark:hover:border-zinc-600'
                    }`}
                  >
                    <span
                      className={`font-mono text-[10px] uppercase tracking-wider font-semibold ${
                        isSelected
                          ? 'text-amber-400 dark:text-amber-600'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      Step {idx + 1}
                    </span>
                    <span className="font-headline text-title-sm font-semibold leading-snug">
                      {branch.label}
                    </span>
                  </button>
                  {idx < branches.length - 1 && (
                    <span
                      className="material-symbols-outlined text-[18px] text-zinc-400 dark:text-zinc-600 self-center shrink-0 rotate-90 sm:rotate-0"
                      aria-hidden="true"
                    >
                      arrow_forward
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {branches.map((branch, idx) => {
              const isSelected = activeBranch?.id === branch.id;
              return (
                <button
                  key={branch.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedBranchId(branch.id)}
                  className={`text-left rounded-xl border px-3 py-2.5 transition-all flex flex-col gap-1 min-h-[62px] ${
                    isSelected
                      ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950 shadow-sm'
                      : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:border-zinc-400 dark:hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-[11px] font-bold ${
                        isSelected
                          ? 'text-amber-400 dark:text-amber-600'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className={`font-mono text-[10px] ${
                        isSelected
                          ? 'text-zinc-300 dark:text-zinc-600'
                          : 'text-zinc-400 dark:text-zinc-500'
                      }`}
                    >
                      {isSelected ? 'Viewing' : 'Tap'}
                    </span>
                  </div>
                  <div className="font-headline text-sm font-semibold leading-snug line-clamp-2">
                    {branch.label}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Branch Deep-Dive Panel (Meaning + Key Takeaways + Real-World Example + Exam Angle) */}
        {activeBranch && (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-mono text-[11px] font-bold shrink-0">
                  {String(activeIdx + 1).padStart(2, '0')}
                </span>
                <span className="font-headline text-title-sm sm:text-title-md font-bold text-zinc-950 dark:text-white truncate">
                  {activeBranch.label}
                </span>
              </div>

              {branches.length > 1 && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => goToBranch(activeIdx - 1)}
                    aria-label="Previous item"
                    className="w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-800 inline-flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      chevron_left
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToBranch(activeIdx + 1)}
                    aria-label="Next item"
                    className="w-8 h-8 rounded-full border border-zinc-200 dark:border-zinc-800 inline-flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      chevron_right
                    </span>
                  </button>
                </div>
              )}
            </div>

            <p className="font-body text-body-md text-zinc-800 dark:text-zinc-200 leading-relaxed text-pretty">
              {activeBranch.summary}
            </p>

            {activeBranch.details && activeBranch.details.length > 0 && (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeBranch.details.map((d, i) => (
                  <li
                    key={`${activeBranch.id}-d-${i}`}
                    className="rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 px-3 py-2 font-body text-body-sm text-zinc-800 dark:text-zinc-200 flex items-start gap-2"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 mt-1.5 shrink-0" aria-hidden="true" />
                    <span>{d}</span>
                  </li>
                ))}
              </ul>
            )}

            {(activeBranch.example || activeBranch.examTip) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                {activeBranch.example && (
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 flex flex-col gap-1">
                    <span className="font-mono text-[10px] uppercase tracking-wider font-semibold text-zinc-500 dark:text-zinc-400">
                      Real-World Example
                    </span>
                    <p className="font-body text-xs sm:text-body-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
                      {activeBranch.example}
                    </p>
                  </div>
                )}
                {activeBranch.examTip && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20 p-3 flex flex-col gap-1">
                    <span className="font-mono text-[10px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">
                      What Lecturers Test
                    </span>
                    <p className="font-body text-xs sm:text-body-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
                      {activeBranch.examTip}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderAccountingSheet = () => {
    const cfg = payload.accountingConfig;
    if (!cfg) return null;
    const currency = cfg.currency || '';

    if (cfg.mode === 't_account') {
      const debits = cfg.debitEntries || [];
      const credits = cfg.creditEntries || [];
      return (
        <div className="flex flex-col gap-3 p-4 sm:p-5 bg-zinc-50 dark:bg-zinc-950">
          <div className="flex items-center justify-between border-b-2 border-light-on-surface dark:border-dark-on-surface pb-2">
            <span className="font-mono text-mono-sm font-bold text-light-primary dark:text-dark-primary">
              Dr
            </span>
            <span className="font-headline text-title-md font-bold text-light-on-surface dark:text-dark-on-surface text-center">
              {cfg.accountTitle || payload.title}
            </span>
            <span className="font-mono text-mono-sm font-bold text-light-on-surface dark:text-dark-on-surface">
              Cr
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-0 md:divide-x-2 divide-light-on-surface/80 dark:divide-dark-on-surface/70">
            {/* Debit Column */}
            <div className="md:pr-4 flex flex-col justify-between gap-2">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-xs uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant font-label pb-1 border-b border-light-outline-variant/70 dark:border-dark-outline-variant/70">
                  <span>Debit Particulars</span>
                  <span className="whitespace-nowrap">{currency ? `Amount (${currency})` : 'Amount'}</span>
                </div>
                {debits.length === 0 ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant italic py-2">No debit entries</p>
                ) : (
                  debits.map((row, i) => (
                    <div key={`dr-${i}`} className="flex items-baseline justify-between gap-3 py-1 font-body text-body-sm">
                      <div className="min-w-0 flex items-baseline gap-2">
                        {row.date && (
                          <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">{row.date}</span>
                        )}
                        <span className="text-light-on-surface dark:text-dark-on-surface break-words">{row.particulars}</span>
                      </div>
                      <span className="font-mono text-mono-sm tabular-nums whitespace-nowrap text-light-on-surface dark:text-dark-on-surface shrink-0">
                        {row.amount}
                      </span>
                    </div>
                  ))
                )}
              </div>
              {cfg.debitTotal && (
                <div className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-light-on-surface/60 dark:border-dark-on-surface/60 border-b-4 border-double font-mono text-mono-sm font-bold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                  <span>Total</span>
                  <span className="whitespace-nowrap">
                    {currency}
                    {cfg.debitTotal}
                  </span>
                </div>
              )}
            </div>

            {/* Credit Column */}
            <div className="md:pl-4 flex flex-col justify-between gap-2">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-xs uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant font-label pb-1 border-b border-light-outline-variant/70 dark:border-dark-outline-variant/70">
                  <span>Credit Particulars</span>
                  <span className="whitespace-nowrap">{currency ? `Amount (${currency})` : 'Amount'}</span>
                </div>
                {credits.length === 0 ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant italic py-2">No credit entries</p>
                ) : (
                  credits.map((row, i) => (
                    <div key={`cr-${i}`} className="flex items-baseline justify-between gap-3 py-1 font-body text-body-sm">
                      <div className="min-w-0 flex items-baseline gap-2">
                        {row.date && (
                          <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">{row.date}</span>
                        )}
                        <span className="text-light-on-surface dark:text-dark-on-surface break-words">{row.particulars}</span>
                      </div>
                      <span className="font-mono text-mono-sm tabular-nums whitespace-nowrap text-light-on-surface dark:text-dark-on-surface shrink-0">
                        {row.amount}
                      </span>
                    </div>
                  ))
                )}
              </div>
              {cfg.creditTotal && (
                <div className="flex items-center justify-between gap-2 pt-2 mt-1 border-t border-light-on-surface/60 dark:border-dark-on-surface/60 border-b-4 border-double font-mono text-mono-sm font-bold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                  <span>Total</span>
                  <span className="whitespace-nowrap">
                    {currency}
                    {cfg.creditTotal}
                  </span>
                </div>
              )}
            </div>
          </div>

          {cfg.summaryNote && (
            <div className="rounded-sm bg-white dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 font-body text-body-sm text-light-primary dark:text-dark-primary font-medium">
              {cfg.summaryNote}
            </div>
          )}
        </div>
      );
    }

    if (cfg.mode === 'equation' && cfg.equation) {
      const eq = cfg.equation;
      const pillars = [
        {
          label: eq.assetsLabel || 'Assets',
          value: eq.assetsValue,
          items: eq.assetsItems || [],
          accent: 'border-light-primary bg-[#E6EFEA]/70 dark:bg-emerald-950/30',
          symbolAfter: '=',
        },
        {
          label: eq.liabilitiesLabel || 'Liabilities',
          value: eq.liabilitiesValue,
          items: eq.liabilitiesItems || [],
          accent: 'border-[#8E4E00]/60 bg-[#FDF2E6]/80 dark:bg-amber-950/30',
          symbolAfter: '+',
        },
        {
          label: eq.equityLabel || "Owner's Equity",
          value: eq.equityValue,
          items: eq.equityItems || [],
          accent: 'border-light-outline-variant bg-white dark:bg-dark-surface-container-low',
          symbolAfter: null,
        },
      ];
      return (
        <div className="flex flex-col gap-3 p-4 sm:p-5 bg-[#FBF9F5] dark:bg-dark-surface-container">
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch gap-2.5">
            {pillars.map((p, idx) => (
              <div key={p.label} className="contents">
                <div className={`rounded-DEFAULT border p-3.5 flex flex-col gap-2 ${p.accent}`}>
                  <div className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {p.label}
                  </div>
                  <div className="font-mono text-title-md font-bold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                    {p.value}
                  </div>
                  {p.items.length > 0 && (
                    <ul className="flex flex-col gap-1 pt-1 border-t border-light-outline-variant/60">
                      {p.items.map((item, i) => (
                        <li key={`${idx}-${i}`} className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                          • {item}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {p.symbolAfter && (
                  <div className="flex items-center justify-center font-headline text-headline-sm font-bold text-light-primary dark:text-dark-primary">
                    {p.symbolAfter}
                  </div>
                )}
              </div>
            ))}
          </div>
          {cfg.summaryNote && (
            <div className="rounded-sm bg-white dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 font-body text-body-sm text-light-primary dark:text-dark-primary font-medium">
              {cfg.summaryNote}
            </div>
          )}
        </div>
      );
    }

    // Financial statement / Trial balance / Structured accounting table
    const cols = cfg.columns && cfg.columns.length > 0 ? cfg.columns : ['Particulars', currency ? `Amount (${currency})` : 'Amount'];
    const rows = cfg.rows || [];
    return (
      <div className="flex flex-col gap-3 p-4 sm:p-5 bg-[#FBF9F5] dark:bg-dark-surface-container">
        <div className="overflow-x-auto rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface-container-low">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
                {cols.map((col, idx) => (
                  <th
                    key={idx}
                    className={`px-3.5 py-2.5 font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap ${
                      idx > 0 ? 'text-right' : 'text-left'
                    }`}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/50 dark:divide-dark-outline-variant/50">
              {rows.map((row, idx) => (
                <tr
                  key={idx}
                  className={
                    row.isTotal
                      ? 'bg-light-surface-variant/40 dark:bg-dark-surface-variant/30 font-semibold'
                      : row.isSubtotal
                        ? 'bg-light-surface-container-low/70 dark:bg-dark-surface-container/60 font-medium'
                        : row.isSectionHeader
                          ? 'bg-light-surface-container-low/40 dark:bg-dark-surface-container/40'
                          : ''
                  }
                >
                  <td
                    className={`px-3.5 py-2.5 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface min-w-[140px] ${
                      row.isSectionHeader ? 'font-label uppercase tracking-wide text-xs text-light-primary dark:text-dark-primary' : ''
                    } ${row.isTotal ? 'font-bold' : ''}`}
                  >
                    {row.label}
                  </td>
                  {row.values.map((val, vIdx) => (
                    <td
                      key={vIdx}
                      className={`px-3.5 py-2.5 text-right font-mono text-mono-sm tabular-nums whitespace-nowrap text-light-on-surface dark:text-dark-on-surface ${
                        row.isTotal ? 'font-bold underline decoration-double underline-offset-4' : ''
                      }`}
                    >
                      {val}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {cfg.summaryNote && (
          <div className="rounded-sm bg-white dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 font-body text-body-sm text-light-primary dark:text-dark-primary font-medium">
            {cfg.summaryNote}
          </div>
        )}
      </div>
    );
  };

  const renderVennDiagramSvg = () => {
    if (isConceptualVenn) {
      return renderConceptualVennDiagram();
    }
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
      <div className="flex flex-col gap-3 p-3 sm:p-4 bg-[#FBF9F5] dark:bg-dark-surface-container">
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
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold'
                      : 'border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high'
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
                ? 'border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high'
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
          <div className="rounded-DEFAULT bg-[#FBF9F5] p-1">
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
          </div>
        )}

        {/* Active Region Readout */}
        <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface-container-low px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-mono text-mono-sm text-light-primary dark:text-dark-primary font-semibold mr-2">
              {activeInfo.formula}
            </span>
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              {activeInfo.title}
            </span>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {activeInfo.meaning}
            </p>
          </div>
          <div className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface bg-light-surface-container-low dark:bg-dark-surface-container px-2.5 py-1 rounded-sm shrink-0">
            {'{ '}
            {activeInfo.elements.length > 0 ? activeInfo.elements.join(', ') : '∅'}
            {' }'}
          </div>
        </div>
      </div>
    );
  };

  const renderNodeDiagramSvg = (isExpandedView = false) => {
    if (positionedParts.length === 0) return null;
    const edges = Array.isArray(payload.edges) ? payload.edges : [];
    const minX = Math.min(...positionedParts.map((p) => p.cx - p.w / 2));
    const minY = Math.min(...positionedParts.map((p) => p.cy - p.h / 2));
    const rightMost = Math.max(...positionedParts.map((p) => p.cx + p.w / 2));
    const bottomMost = Math.max(...positionedParts.map((p) => p.cy + p.h / 2));

    const showCellBoundary =
      payload.kind === 'biology_diagram' &&
      payload.biologyConfig?.mode !== 'pathway' &&
      edges.length === 0 &&
      positionedParts.length <= 7;

    const padX = showCellBoundary ? 56 : 44;
    const padY = showCellBoundary ? 52 : 40;
    const viewW = Math.max(620, rightMost + padX);
    const viewH = Math.max(280, bottomMost + padY);
    const hasActiveStepHighlights = highlightSet.size > 0;

    // Helper: clip connector line cleanly to box perimeter so arrows never poke inside cards
    const clipToRectEdge = (
      from: PositionedPart,
      to: PositionedPart
    ): { x1: number; y1: number; x2: number; y2: number } => {
      const dx = to.cx - from.cx;
      const dy = to.cy - from.cy;
      if (dx === 0 && dy === 0) return { x1: from.cx, y1: from.cy, x2: to.cx, y2: to.cy };

      const scaleFrom = Math.min(
        dx !== 0 ? (from.w / 2 + 4) / Math.abs(dx) : Infinity,
        dy !== 0 ? (from.h / 2 + 4) / Math.abs(dy) : Infinity
      );
      const scaleTo = Math.min(
        dx !== 0 ? (to.w / 2 + 6) / Math.abs(dx) : Infinity,
        dy !== 0 ? (to.h / 2 + 6) / Math.abs(dy) : Infinity
      );
      return {
        x1: from.cx + dx * Math.min(0.45, scaleFrom),
        y1: from.cy + dy * Math.min(0.45, scaleFrom),
        x2: to.cx - dx * Math.min(0.45, scaleTo),
        y2: to.cy - dy * Math.min(0.45, scaleTo),
      };
    };

    return (
      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        className={`w-full h-auto select-none ${isExpandedView ? 'max-h-[70vh]' : 'max-h-[460px]'}`}
        role="img"
        aria-label={payload.title}
      >
        <defs>
          <marker id="apex-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#707974" />
          </marker>
          <marker id="apex-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#8E4E00" />
          </marker>
        </defs>
        <rect x={0} y={0} width={viewW} height={viewH} rx={12} fill="#FBF9F5" />

        {/* Clean Cell Membrane Backdrop ONLY for genuine spatial cell diagrams (fits cleanly around all nodes) */}
        {showCellBoundary && (
          <g>
            <rect
              x={Math.max(16, minX - 30)}
              y={Math.max(16, minY - 26)}
              width={Math.min(viewW - 32, rightMost - minX + 60)}
              height={Math.min(viewH - 32, bottomMost - minY + 52)}
              rx={36}
              fill="#F3F6F3"
              stroke="#003629"
              strokeWidth={2.2}
              strokeDasharray="7 5"
            />
            <text
              x={Math.max(36, minX - 10)}
              y={Math.max(32, minY - 10)}
              fontSize={10.5}
              fontWeight="600"
              fill="#003629"
              opacity={0.75}
              fontFamily="Space Mono, monospace"
            >
              Cell boundary
            </text>
          </g>
        )}

        {/* Edges (drawn cleanly between node perimeters behind opaque node cards) */}
        {edges.map((edge, idx) => {
          const from = positionedParts.find((p) => p.id === edge.from);
          const to = positionedParts.find((p) => p.id === edge.to);
          if (!from || !to) return null;
          const { x1, y1, x2, y2 } = clipToRectEdge(from, to);
          const midX = (x1 + x2) / 2;
          const midY = (y1 + y2) / 2;
          const isWrapRowEdge = Math.abs(to.cy - from.cy) > 35 && to.cx < from.cx - 40;
          const edgeActive = highlightSet.has(edge.from) || highlightSet.has(edge.to);
          const strokeColor = edgeActive ? '#8E4E00' : '#9AA39E';

          // Gentle curved path when wrapping across rows so it never cuts flatly through cards
          const pathD = isWrapRowEdge
            ? `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`
            : `M ${x1} ${y1} L ${x2} ${y2}`;

          return (
            <g key={idx} opacity={hasActiveStepHighlights && !edgeActive ? 0.35 : 0.9}>
              <path
                d={pathD}
                fill="none"
                stroke={strokeColor}
                strokeWidth={edgeActive ? 2.2 : 1.6}
                strokeDasharray={edge.dashed ? '5 4' : undefined}
                markerEnd={edgeActive ? 'url(#apex-arrow-active)' : 'url(#apex-arrow)'}
              />
              {edge.label && (
                <>
                  <rect
                    x={midX - Math.max(24, edge.label.length * 3.5 + 8)}
                    y={midY - 10}
                    width={Math.max(48, edge.label.length * 7 + 16)}
                    height={20}
                    rx={6}
                    fill="#FFFFFF"
                    stroke="#C0C9C3"
                  />
                  <text x={midX} y={midY + 3.5} textAnchor="middle" fontSize={10.5} fill="#1B1C1A" fontFamily="Space Mono, monospace">
                    {edge.label}
                  </text>
                </>
              )}
            </g>
          );
        })}

        {/* Clickable Parts — ALWAYS opaque fills so lines never bleed through labels */}
        {positionedParts.map((part, idx) => {
          const pal = getPartPalette(part.color);
          const isSelected = selectedPartId === part.id;
          const isHighlighted = highlightSet.has(part.id);
          const isActive = isSelected || isHighlighted;
          const isMuted = hasActiveStepHighlights && !isActive;
          const isHiddenLabel = recallMode && !revealedPartIds[part.id];
          const strokeWidth = isActive ? 2.6 : 1.5;
          const stroke = isActive ? '#8E4E00' : isMuted ? '#B8C1BC' : pal.stroke;
          const fillColor = isHiddenLabel
            ? '#F5F3EF'
            : isHighlighted
              ? '#FFF0DF'
              : isSelected
                ? '#FFF6EC'
                : isMuted
                  ? '#FFFFFF'
                  : pal.fill;
          const textColor = isMuted ? '#5E6662' : '#1B1C1A';
          const subTextColor = isMuted ? '#7A837E' : '#404945';

          const totalTextLines =
            part.labelLines.length + (part.sublabelLines.length > 0 ? part.sublabelLines.length : 0);
          const totalTextHeight =
            part.labelLines.length * 15.5 +
            (part.sublabelLines.length > 0 ? 5 + part.sublabelLines.length * 13 : 0);
          const startTextY = part.cy - totalTextHeight / 2 + 12;

          return (
            <g
              key={part.id}
              onClick={() => {
                if (inspectMode || true) {
                  setSelectedPartId(part.id);
                  if (recallMode) {
                    setRevealedPartIds((prev) => ({ ...prev, [part.id]: true }));
                  }
                }
              }}
              className="cursor-pointer"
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
              ) : part.shape === 'pin' ? (
                <circle
                  cx={part.cx}
                  cy={part.cy}
                  r={Math.min(part.w, part.h) / 2}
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
                  rx={part.shape === 'pill' || part.shape === 'ellipse' || part.shape === 'circle' ? 22 : 12}
                  fill={fillColor}
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  strokeDasharray={isHiddenLabel ? '5 4' : undefined}
                />
              )}

              {part.shape === 'pin' ? (
                <text x={part.cx} y={part.cy + 4.5} textAnchor="middle" fontSize={13} fontWeight="bold" fill={textColor} fontFamily="Space Mono, monospace">
                  {isHiddenLabel ? `?${idx + 1}` : idx + 1}
                </text>
              ) : isHiddenLabel ? (
                <>
                  <text x={part.cx} y={part.cy - 2} textAnchor="middle" fontSize={12.5} fontWeight="700" fill="#8E4E00" fontFamily="Space Mono, monospace">
                    ? Part {idx + 1}
                  </text>
                  <text x={part.cx} y={part.cy + 14} textAnchor="middle" fontSize={10.5} fill="#5E6662" fontFamily="Instrument Sans, sans-serif">
                    Tap to reveal
                  </text>
                </>
              ) : totalTextLines > 0 ? (
                <>
                  {part.labelLines.map((line, lIdx) => (
                    <text
                      key={`l-${lIdx}`}
                      x={part.cx}
                      y={startTextY + lIdx * 15.5}
                      textAnchor="middle"
                      fontSize={12}
                      fontWeight="600"
                      fill={textColor}
                      fontFamily="Instrument Sans, sans-serif"
                    >
                      {line}
                    </text>
                  ))}
                  {part.sublabelLines.map((line, sIdx) => (
                    <text
                      key={`s-${sIdx}`}
                      x={part.cx}
                      y={startTextY + part.labelLines.length * 15.5 + 4 + sIdx * 13}
                      textAnchor="middle"
                      fontSize={10}
                      fill={subTextColor}
                      fontFamily="Space Mono, monospace"
                    >
                      {line}
                    </text>
                  ))}
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
    );
  };

  const renderVisualCanvas = (isExpandedView = false) => {
    if (payload.kind === 'concept_map' || payload.conceptMapConfig) {
      return renderConceptMap() || renderNodeDiagramSvg(isExpandedView);
    }
    if (payload.kind === 'accounting_sheet' || payload.accountingConfig) {
      return renderAccountingSheet() || renderNodeDiagramSvg(isExpandedView);
    }
    if (payload.kind === 'venn_diagram' || payload.vennConfig) {
      return renderVennDiagramSvg();
    }
    if (payload.kind === 'math_plot' && payload.mathConfig?.curves?.length) {
      return renderMathPlotSvg();
    }
    if ((payload.kind === 'physics_circuit' || payload.kind === 'physics_diagram') && payload.physicsConfig) {
      return renderPhysicsSvg() || renderNodeDiagramSvg(isExpandedView);
    }
    if (payload.kind === 'chemistry_reaction' && payload.chemistryConfig) {
      return renderChemistrySvg() || renderNodeDiagramSvg(isExpandedView);
    }
    return renderNodeDiagramSvg(isExpandedView);
  };

  const renderDeck = (isExpandedView = false) => (
    <div className="flex flex-col gap-4">
      <div className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container overflow-hidden">
        {renderVisualCanvas(isExpandedView)}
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
                Step {activeStepIdx + 1}: {cleanStepTitle(activeStep.title)}
              </div>
              <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface mt-0.5">
                {activeStep.description}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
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
                className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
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
                className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface disabled:opacity-40"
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
              {isConceptualVenn
                ? 'Conceptual overlap diagram'
                : KIND_LABELS[payload.kind] || 'Interactive visual'}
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

        {renderDeck(false)}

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
        {renderDeck(true)}
      </ExpandModal>
    </>
  );
}
