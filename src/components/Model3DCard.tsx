import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Model3DPayload, SimulatorQuizItem } from '../types';
import { buildProcedural3DModel, BuiltPartEntry } from './simulators/procedural3DModels';
import { emitOwlMood } from './ApexOwlAvatar';

type CameraViewPreset = 'perspective' | 'front' | 'back' | 'side';

interface ProjectedLabel {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
}

interface Model3DCardProps {
  payload: Model3DPayload;
  /** When rendered inside the full Simulation Studio modal, start in expanded studio layout */
  studioEmbedded?: boolean;
}

function detectSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const rendererStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}

function getCameraCoordsForPreset(
  preset: CameraViewPreset,
  defaultPos: [number, number, number]
): THREE.Vector3 {
  const base = new THREE.Vector3(...defaultPos);
  const dist = Math.max(4.4, base.length());
  switch (preset) {
    case 'front':
      return new THREE.Vector3(0, 0.25, dist);
    case 'back':
      return new THREE.Vector3(0, 0.25, -dist);
    case 'side':
      return new THREE.Vector3(dist, 0.35, 0.05);
    case 'perspective':
    default:
      return base;
  }
}

function TestYourselfMiniCard({
  items,
  compact = false,
}: {
  items: SimulatorQuizItem[];
  compact?: boolean;
}) {
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);

  if (!items || items.length === 0) return null;
  const current = items[Math.min(idx, items.length - 1)];
  const answered = selected !== null;
  const isCorrect = answered && selected === current.correctIndex;

  const handlePick = (optIdx: number) => {
    if (answered) return;
    setSelected(optIdx);
    if (optIdx === current.correctIndex) {
      emitOwlMood('celebrating', 'Spot on!', 3200);
    } else {
      emitOwlMood('encouraging', 'Check the key takeaway!', 2800);
    }
  };

  const handleNext = () => {
    setSelected(null);
    setIdx((prev) => (prev + 1) % items.length);
  };

  return (
    <div
      className={`rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="font-label text-[11px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">
          Test yourself
        </span>
        {items.length > 1 && (
          <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
            {idx + 1} / {items.length}
          </span>
        )}
      </div>

      <p className="font-body text-[13.5px] font-semibold text-light-on-surface dark:text-dark-on-surface leading-snug mb-2.5">
        {current.question}
      </p>

      <div className="flex flex-col gap-1.5">
        {current.options.map((opt, optIdx) => {
          const picked = selected === optIdx;
          const right = optIdx === current.correctIndex;
          let style =
            'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/60 dark:bg-dark-surface-container-low/60 text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary';
          if (answered) {
            if (right) {
              style =
                'border-emerald-600/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100 font-medium';
            } else if (picked) {
              style =
                'border-red-500/60 bg-red-50 dark:bg-red-950/40 text-red-950 dark:text-red-100';
            } else {
              style =
                'border-light-outline-variant/50 dark:border-dark-outline-variant/50 opacity-60 text-light-on-surface-variant dark:text-dark-on-surface-variant';
            }
          }
          return (
            <button
              key={`${idx}-${optIdx}`}
              type="button"
              disabled={answered}
              onClick={() => handlePick(optIdx)}
              className={`w-full text-left rounded-lg border px-3 py-2 font-body text-[13px] transition-colors flex items-center justify-between gap-2 min-h-[38px] ${style}`}
            >
              <span>{opt}</span>
              {answered && right && (
                <span className="material-symbols-outlined text-[16px] text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true">
                  check_circle
                </span>
              )}
              {answered && picked && !right && (
                <span className="material-symbols-outlined text-[16px] text-red-600 dark:text-red-400 shrink-0" aria-hidden="true">
                  cancel
                </span>
              )}
            </button>
          );
        })}
      </div>

      {answered && (
        <div className="mt-2.5 pt-2.5 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex flex-col gap-2">
          <p className="font-body text-[12.5px] leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <strong className={isCorrect ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
              {isCorrect ? 'Spot on: ' : 'Key takeaway: '}
            </strong>
            {current.explanation}
          </p>
          {items.length > 1 && (
            <button
              type="button"
              onClick={handleNext}
              className="self-end inline-flex items-center gap-1 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3 py-1 font-label text-[12px] hover:opacity-90 transition-opacity"
            >
              <span>Next question</span>
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Interactive3DViewport({
  payload,
  heightClass,
  selectedPartId,
  onSelectPart,
  explodeTarget,
  cameraPreset,
  cameraRequestNonce,
  autoRotate,
  showSmartLabels,
  onPartsReady,
}: {
  payload: Model3DPayload;
  heightClass: string;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  explodeTarget: number;
  cameraPreset: CameraViewPreset;
  cameraRequestNonce: number;
  autoRotate: boolean;
  showSmartLabels: boolean;
  onPartsReady: (meta: {
    parts: Array<{ id: string; label: string; category: string; description: string; examTip?: string; color: string }>;
    disciplineTag: string;
    defaultQuiz: SimulatorQuizItem[];
  }) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);

  // Mutable refs for smooth animation loop without tearing down WebGL context
  const explodeTargetRef = useRef(explodeTarget);
  const explodeCurrentRef = useRef(explodeTarget);
  const selectedPartIdRef = useRef<string | null>(selectedPartId);
  const autoRotateRef = useRef(autoRotate);
  const showLabelsRef = useRef(showSmartLabels);
  const cameraGoalRef = useRef<THREE.Vector3 | null>(null);
  const defaultCameraPosRef = useRef<[number, number, number]>([0.6, 2.5, 5.2]);
  const requestRenderRef = useRef<() => void>(() => {});
  const onSelectPartRef = useRef(onSelectPart);
  onSelectPartRef.current = onSelectPart;

  const payloadKey = useMemo(
    () =>
      JSON.stringify({
        preset: payload.preset,
        elementOrFormula: payload.elementOrFormula,
        solidType: payload.solidType,
        vectors: payload.vectors,
        parts: payload.parts,
      }),
    [payload.preset, payload.elementOrFormula, payload.solidType, payload.vectors, payload.parts]
  );

  useEffect(() => {
    explodeTargetRef.current = explodeTarget;
    requestRenderRef.current();
  }, [explodeTarget]);

  useEffect(() => {
    selectedPartIdRef.current = selectedPartId;
    requestRenderRef.current();
  }, [selectedPartId]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    requestRenderRef.current();
  }, [autoRotate]);

  useEffect(() => {
    showLabelsRef.current = showSmartLabels;
    requestRenderRef.current();
  }, [showSmartLabels]);

  useEffect(() => {
    if (cameraRequestNonce === 0) return;
    cameraGoalRef.current = getCameraCoordsForPreset(cameraPreset, defaultCameraPosRef.current);
    requestRenderRef.current();
  }, [cameraPreset, cameraRequestNonce]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    setWebglError(null);
    let disposed = false;

    const width = Math.max(260, host.clientWidth || 560);
    const height = Math.max(260, host.clientHeight || 380);

    // Probe WebGL availability safely
    let renderer: THREE.WebGLRenderer;
    let isSoftwareGl = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl =
        probeCanvas.getContext('webgl2') ||
        probeCanvas.getContext('webgl');
      if (!probeGl) {
        setWebglError('3D WebGL is not available on this device.');
        return;
      }
      isSoftwareGl = detectSoftwareWebGL(probeGl);
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('Could not initialize 3D WebGL viewer.');
      return;
    }

    const isDark = document.documentElement.classList.contains('dark');
    const bgHex = isDark ? 0x0b0b0e : 0xf7f7f8;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = !isSoftwareGl;
    if (!isSoftwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgHex);

    // Studio IBL environment via RoomEnvironment (identical on hardware & software GL)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Three-point Studio Lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, isDark ? 0x1e293b : 0xd4d4d8, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.45);
    keyLight.position.set(5.5, 7.5, 6.0);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.65);
    rimLight.position.set(-5.0, 3.0, -5.5);
    scene.add(rimLight);

    // Subtle grounded contact studio disc
    const stageDisc = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 48),
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x141419 : 0xebebee,
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    stageDisc.rotation.x = -Math.PI / 2;
    stageDisc.position.y = -2.32;
    stageDisc.receiveShadow = !isSoftwareGl;
    scene.add(stageDisc);

    // Build procedural composite 3D model
    const built = buildProcedural3DModel(payload);
    scene.add(built.root);
    defaultCameraPosRef.current = built.defaultCameraPos;

    // Notify parent of parts & default quiz
    onPartsReady({
      parts: built.parts.map((p) => ({
        id: p.id,
        label: p.label,
        category: p.category,
        description: p.description,
        examTip: p.examTip,
        color: p.color,
      })),
      disciplineTag: built.disciplineTag,
      defaultQuiz: built.defaultQuiz,
    });

    // Camera & OrbitControls
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(...built.defaultCameraPos);
    camera.lookAt(0, 0, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = true;
    controls.minDistance = 2.4;
    controls.maxDistance = 12.5;
    controls.target.set(0, 0, 0);
    controls.update();

    // Cancel camera preset transitions immediately when user drags
    const handleControlsStart = () => {
      cameraGoalRef.current = null;
    };
    controls.addEventListener('start', handleControlsStart);

    // Click raycasting (distinguish click vs orbit drag)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return; // User orbited, not clicked

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(built.root.children, true);
      if (hits.length > 0) {
        const hitPartId = hits[0].object.userData?.partId as string | undefined;
        if (hitPartId) {
          onSelectPartRef.current(hitPartId);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    // WebGL context loss/restore protection
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D graphics context paused. Tap Reset or reopen to restore.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Software-GL fenceSync helper so frames never pile up on software rasterizers
    const rawGl = renderer.getContext();
    const gl2 = typeof WebGL2RenderingContext !== 'undefined' && rawGl instanceof WebGL2RenderingContext ? rawGl : null;
    const afterDraw = (cb: () => void) => {
      if (!isSoftwareGl || !gl2) {
        cb();
        return;
      }
      const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        cb();
        return;
      }
      gl2.flush();
      const poll = () => {
        if (disposed) {
          gl2.deleteSync(sync);
          return;
        }
        const status = gl2.clientWaitSync(sync, 0, 0);
        if (status === gl2.TIMEOUT_EXPIRED) {
          setTimeout(poll, 16);
        } else {
          gl2.deleteSync(sync);
          cb();
        }
      };
      setTimeout(poll, 8);
    };

    // Highlight active part subtly
    const applySelectionVisuals = (partsList: BuiltPartEntry[], activeId: string | null) => {
      for (const p of partsList) {
        const isSelected = activeId !== null && p.id === activeId;
        p.group.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (!mat || !('emissiveIntensity' in mat)) return;
          if (mat.userData.baseEmissiveIntensity === undefined) {
            mat.userData.baseEmissiveIntensity = mat.emissiveIntensity;
            mat.userData.baseEmissiveHex = mat.emissive.getHex();
          }
          if (isSelected) {
            mat.emissive.set(p.color);
            mat.emissiveIntensity = Math.max(0.32, (mat.userData.baseEmissiveIntensity as number) + 0.25);
          } else {
            mat.emissive.setHex(mat.userData.baseEmissiveHex as number);
            mat.emissiveIntensity = mat.userData.baseEmissiveIntensity as number;
          }
        });
      }
    };

    // Project 3D part anchors to 2D overlay labels (throttled neatly to avoid React spam)
    let lastLabelSync = 0;
    const tempVec = new THREE.Vector3();
    const syncProjectedLabels = (force = false) => {
      const now = performance.now();
      if (!force && now - lastLabelSync < 65) return;
      lastLabelSync = now;
      if (!showLabelsRef.current) {
        setProjectedLabels((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      const w = renderer.domElement.clientWidth || width;
      const h = renderer.domElement.clientHeight || height;
      const next: ProjectedLabel[] = built.parts.map((part) => {
        tempVec.copy(part.anchorLocal).add(part.group.position);
        built.root.localToWorld(tempVec);
        tempVec.project(camera);
        const visible = tempVec.z >= -1 && tempVec.z <= 1;
        return {
          id: part.id,
          label: part.label,
          color: part.color,
          x: Math.max(10, Math.min(w - 10, (tempVec.x * 0.5 + 0.5) * w)),
          y: Math.max(12, Math.min(h - 12, (-tempVec.y * 0.5 + 0.5) * h)),
          visible,
        };
      });
      setProjectedLabels(next);
    };

    let rafId = 0;
    let renderPending = false;
    let lastFrameTime = performance.now();
    let elapsed = 0;

    const renderFrame = () => {
      renderPending = false;
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      elapsed += dt;

      let needsNextFrame = false;

      // 1. Smoothly damp explode factor
      if (Math.abs(explodeCurrentRef.current - explodeTargetRef.current) > 0.002) {
        explodeCurrentRef.current = THREE.MathUtils.damp(
          explodeCurrentRef.current,
          explodeTargetRef.current,
          8,
          dt
        );
        needsNextFrame = true;
      } else {
        explodeCurrentRef.current = explodeTargetRef.current;
      }
      for (const p of built.parts) {
        p.group.position.copy(p.basePosition).addScaledVector(p.explodeVector, explodeCurrentRef.current);
      }

      // 2. Smoothly damp camera preset transitions
      if (cameraGoalRef.current) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.x, 7, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.y, 7, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.z, 7, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, 0, 7, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, 0, 7, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, 0, 7, dt);
        if (camera.position.distanceTo(cameraGoalRef.current) < 0.03) {
          camera.position.copy(cameraGoalRef.current);
          cameraGoalRef.current = null;
        } else {
          needsNextFrame = true;
        }
      }

      // 3. Auto-rotate & gentle procedural motion (paused on software GL unless user explicitly enables)
      if (autoRotateRef.current && !isSoftwareGl) {
        built.root.rotation.y += dt * 0.28;
        needsNextFrame = true;
      }
      if (!isSoftwareGl && built.animatedObjects.length > 0) {
        for (const anim of built.animatedObjects) {
          if (anim.kind === 'spin') {
            const axis = anim.axis || 'y';
            anim.obj.rotation[axis] += dt * anim.speed;
          } else if (anim.kind === 'pulse') {
            const s = 1 + Math.sin(elapsed * anim.speed * 2.2) * 0.035;
            anim.obj.scale.setScalar(s);
          } else if (anim.kind === 'electron_flow' && anim.path) {
            const u = ((elapsed * anim.speed) + (anim.phase || 0)) % 1;
            anim.obj.position.copy(anim.path.getPointAt(u));
          }
        }
        needsNextFrame = true;
      }

      // 4. Selection highlight & controls update
      applySelectionVisuals(built.parts, selectedPartIdRef.current);
      if (controls.update()) {
        needsNextFrame = true;
      }

      renderer.render(scene, camera);
      syncProjectedLabels(!needsNextFrame);

      if (needsNextFrame && !disposed) {
        afterDraw(() => {
          if (!disposed) requestRender();
        });
      }
    };

    const requestRender = () => {
      if (disposed || renderPending) return;
      renderPending = true;
      rafId = requestAnimationFrame(renderFrame);
    };
    requestRenderRef.current = requestRender;

    controls.addEventListener('change', requestRender);

    // ResizeObserver
    const ro = new ResizeObserver((entries) => {
      if (disposed) return;
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 20 || rect.height < 20) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height, false);
      requestRender();
    });
    ro.observe(host);

    // First draw
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlsStart);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      envTarget.dispose();
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m.dispose());
        }
      });
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadKey]);

  return (
    <div className={`relative w-full ${heightClass} overflow-hidden bg-[#f7f7f8] dark:bg-[#0b0b0e] select-none`}>
      <div ref={hostRef} className="w-full h-full" />

      {/* Smart Labels 2D Projected Overlay (NO backdrop-filter over WebGL!) */}
      {showSmartLabels && !webglError && projectedLabels.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {projectedLabels.map((lbl) => {
            if (!lbl.visible) return null;
            const active = selectedPartId === lbl.id;
            return (
              <button
                key={lbl.id}
                type="button"
                onClick={() => onSelectPart(lbl.id)}
                style={{
                  left: `${lbl.x}px`,
                  top: `${lbl.y}px`,
                  transform: 'translate(-50%, -120%)',
                }}
                className={`pointer-events-auto absolute inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-label text-[11px] font-medium shadow-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-neutral-950 text-white border-amber-500 dark:bg-white dark:text-neutral-950 dark:border-amber-400 z-20'
                    : 'bg-white/95 dark:bg-[#111115]/95 text-neutral-900 dark:text-neutral-100 border-neutral-300 dark:border-neutral-700 hover:border-amber-500'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: lbl.color }}
                  aria-hidden="true"
                />
                <span>{lbl.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {webglError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center bg-light-surface-container-low dark:bg-dark-surface-container">
          <span className="material-symbols-outlined text-[32px] text-amber-600 dark:text-amber-400 mb-2" aria-hidden="true">
            view_in_ar
          </span>
          <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface max-w-sm">
            {webglError} You can still inspect every structure and take the quick quiz below.
          </p>
        </div>
      )}
    </div>
  );
}

export function Model3DCard({ payload, studioEmbedded = false }: Model3DCardProps) {
  const [partsMeta, setPartsMeta] = useState<
    Array<{ id: string; label: string; category: string; description: string; examTip?: string; color: string }>
  >([]);
  const [disciplineTag, setDisciplineTag] = useState('Interactive 3D Lab');
  const [defaultQuiz, setDefaultQuiz] = useState<SimulatorQuizItem[]>([]);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [explodePct, setExplodePct] = useState(0);
  const [cameraPreset, setCameraPreset] = useState<CameraViewPreset>('perspective');
  const [cameraRequestNonce, setCameraRequestNonce] = useState(0);
  const [autoRotate, setAutoRotate] = useState(true);
  const [showSmartLabels, setShowSmartLabels] = useState(true);
  const [dockExpanded, setDockExpanded] = useState(true);
  const [showQuiz, setShowQuiz] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [structureQuery, setStructureQuery] = useState('');

  const handlePartsReady = useCallback(
    (meta: {
      parts: Array<{ id: string; label: string; category: string; description: string; examTip?: string; color: string }>;
      disciplineTag: string;
      defaultQuiz: SimulatorQuizItem[];
    }) => {
      setPartsMeta(meta.parts);
      setDisciplineTag(meta.disciplineTag);
      setDefaultQuiz(meta.defaultQuiz);
      setSelectedPartId((prev) => (prev && meta.parts.some((p) => p.id === prev) ? prev : meta.parts[0]?.id ?? null));
    },
    []
  );

  const activePart = useMemo(
    () => partsMeta.find((p) => p.id === selectedPartId) || partsMeta[0] || null,
    [partsMeta, selectedPartId]
  );

  const filteredParts = useMemo(() => {
    const q = structureQuery.trim().toLowerCase();
    if (!q) return partsMeta;
    return partsMeta.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [partsMeta, structureQuery]);

  const quizItems = useMemo(
    () => (payload.quiz && payload.quiz.length > 0 ? payload.quiz : defaultQuiz),
    [payload.quiz, defaultQuiz]
  );

  const triggerCamera = (preset: CameraViewPreset) => {
    setCameraPreset(preset);
    setCameraRequestNonce((n) => n + 1);
  };

  const handleReset = () => {
    setExplodePct(0);
    setAutoRotate(true);
    triggerCamera('perspective');
  };

  // Shared Bottom Collapsible Control Dock (ZERO backdrop-filter over WebGL!)
  const renderControlDock = () => (
    <div className="border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 sm:px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Camera view buttons (Front / Back / Side / Perspective — inspired by 3D Atlas screenshot) */}
        <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Camera views">
          {(
            [
              ['perspective', '3D'],
              ['front', 'Front'],
              ['back', 'Back'],
              ['side', 'Side'],
            ] as Array<[CameraViewPreset, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => triggerCamera(key)}
              className={`min-h-[32px] rounded-md border px-2.5 py-1 font-label text-[11.5px] transition-colors ${
                cameraPreset === key
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-light-primary dark:border-dark-primary font-semibold'
                  : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Right utility toggles */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowSmartLabels((v) => !v)}
            aria-pressed={showSmartLabels}
            className={`min-h-[32px] inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-label text-[11.5px] transition-colors ${
              showSmartLabels
                ? 'border-amber-500/60 bg-amber-500/10 text-amber-900 dark:text-amber-300 font-medium'
                : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              label
            </span>
            <span>Labels</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            aria-pressed={autoRotate}
            className="min-h-[32px] inline-flex items-center gap-1 rounded-md border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1 font-label text-[11.5px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {autoRotate ? 'pause' : 'play_arrow'}
            </span>
            <span className="hidden sm:inline">{autoRotate ? 'Pause' : 'Spin'}</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="min-h-[32px] inline-flex items-center gap-1 rounded-md border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1 font-label text-[11.5px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              restart_alt
            </span>
            <span className="hidden sm:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={() => setDockExpanded((v) => !v)}
            aria-label={dockExpanded ? 'Hide explode controls' : 'Show explode controls'}
            className="min-h-[32px] inline-flex items-center justify-center rounded-md border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              {dockExpanded ? 'expand_more' : 'tune'}
            </span>
          </button>
        </div>
      </div>

      {/* Collapsible Spread / Explode Slider Row */}
      {dockExpanded && (
        <div className="mt-2.5 pt-2.5 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-[200px]">
            <label
              htmlFor={`explode-${payload.title}`}
              className="font-label text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface whitespace-nowrap"
            >
              Spread structures apart
            </label>
            <input
              id={`explode-${payload.title}`}
              type="range"
              min={0}
              max={100}
              step={2}
              value={explodePct}
              onChange={(e) => setExplodePct(Number(e.target.value))}
              className="flex-1 accent-amber-500 cursor-pointer h-1.5"
            />
            <span className="font-mono text-[11.5px] font-semibold text-light-on-surface dark:text-dark-on-surface tabular-nums w-9 text-right">
              {explodePct}%
            </span>
          </div>

          {explodePct > 0 && (
            <button
              type="button"
              onClick={() => setExplodePct(0)}
              className="min-h-[30px] inline-flex items-center gap-1 rounded-md border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1 font-label text-[11.5px] font-medium text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low"
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                compress
              </span>
              <span>Reassemble</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  // Embedded or Fullscreen Atlas Split Layout
  const renderAtlasStudio = (isModal: boolean) => (
    <div
      className={
        isModal
          ? 'fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-2 sm:p-4'
          : 'w-full'
      }
    >
      <div
        className={`w-full ${
          isModal ? 'max-w-[1220px] max-h-[94vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col' : 'rounded-xl overflow-hidden flex flex-col'
        } border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container`}
      >
        {/* Studio Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
          <div className="min-w-0">
            <p className="font-label text-[11px] uppercase tracking-wider text-amber-700 dark:text-amber-400 font-semibold">
              {disciplineTag}
            </p>
            <h3 className="font-headline text-title-md sm:text-title-lg text-light-on-surface dark:text-dark-on-surface truncate">
              {payload.title}
            </h3>
          </div>
          {isModal && (
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              aria-label="Close 3D studio"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                close
              </span>
            </button>
          )}
        </div>

        {/* 3-Column Atlas Body (Responsive) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[240px_1fr_290px] overflow-y-auto lg:overflow-hidden">
          {/* Left: Searchable Structure Directory */}
          <div className="border-b lg:border-b-0 lg:border-r border-light-outline-variant dark:border-dark-outline-variant p-3 flex flex-col gap-2 bg-light-surface-container-lowest dark:bg-dark-surface-container lg:overflow-y-auto max-h-[200px] lg:max-h-none">
            <div className="relative">
              <span className="material-symbols-outlined text-[16px] text-light-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true">
                search
              </span>
              <input
                type="text"
                value={structureQuery}
                onChange={(e) => setStructureQuery(e.target.value)}
                placeholder="Search structures..."
                className="w-full rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low pl-8 pr-3 py-1.5 font-body text-[12.5px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-col gap-1">
              {filteredParts.map((part) => {
                const selected = activePart?.id === part.id;
                return (
                  <button
                    key={part.id}
                    type="button"
                    onClick={() => setSelectedPartId(part.id)}
                    className={`w-full text-left rounded-lg px-2.5 py-2 transition-colors flex items-start gap-2 ${
                      selected
                        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                        : 'hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full mt-1 shrink-0 border border-white/40"
                      style={{ backgroundColor: part.color }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="font-label text-[12.5px] font-medium leading-tight truncate">{part.label}</p>
                      <p
                        className={`font-body text-[11px] truncate ${
                          selected ? 'opacity-80' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        {part.category}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Center: 3D Interactive Stage + Collapsible Control Dock */}
          <div className="flex flex-col min-w-0">
            <Interactive3DViewport
              payload={payload}
              heightClass={isModal ? 'h-[360px] lg:h-[520px]' : 'h-[340px] lg:h-[460px]'}
              selectedPartId={activePart?.id ?? null}
              onSelectPart={setSelectedPartId}
              explodeTarget={explodePct / 100}
              cameraPreset={cameraPreset}
              cameraRequestNonce={cameraRequestNonce}
              autoRotate={autoRotate}
              showSmartLabels={showSmartLabels}
              onPartsReady={handlePartsReady}
            />
            {renderControlDock()}
          </div>

          {/* Right: Structure Inspector + Test Yourself Quiz */}
          <div className="border-t lg:border-t-0 lg:border-l border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-3 bg-light-surface-container-low/50 dark:bg-dark-surface-container-low/50 lg:overflow-y-auto">
            {activePart && (
              <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container p-3.5">
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: activePart.color }}
                    aria-hidden="true"
                  />
                  <span className="font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {activePart.category}
                  </span>
                </div>
                <h4 className="font-headline text-title-sm text-light-on-surface dark:text-dark-on-surface mb-1.5">
                  {activePart.label}
                </h4>
                <p className="font-body text-[13px] leading-relaxed text-light-on-surface dark:text-dark-on-surface">
                  {activePart.description}
                </p>
                {activePart.examTip && (
                  <div className="mt-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 px-2.5 py-2">
                    <p className="font-body text-[12px] leading-snug text-amber-950 dark:text-amber-200">
                      <strong className="font-semibold">Exam note: </strong>
                      {activePart.examTip}
                    </p>
                  </div>
                )}
              </div>
            )}

            {quizItems.length > 0 && <TestYourselfMiniCard items={quizItems} compact />}
          </div>
        </div>
      </div>
    </div>
  );

  if (studioEmbedded) {
    return renderAtlasStudio(false);
  }

  return (
    <>
      <div className="my-3.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container overflow-hidden shadow-sm">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
          <div className="min-w-0">
            <p className="font-label text-[11px] uppercase tracking-wider font-semibold text-amber-700 dark:text-amber-400">
              {disciplineTag}
            </p>
            <h4 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
              {payload.title}
            </h4>
            {payload.subtitle && (
              <p className="font-body text-[12.5px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {payload.subtitle}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {quizItems.length > 0 && (
              <button
                type="button"
                onClick={() => setShowQuiz((v) => !v)}
                className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-label text-[12px] transition-colors ${
                  showQuiz
                    ? 'border-amber-500 bg-amber-500/15 text-amber-950 dark:text-amber-200 font-semibold'
                    : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-amber-500'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  quiz
                </span>
                <span>Test yourself</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3 py-1 font-label text-[12px] text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                open_in_full
              </span>
              <span>Full Atlas</span>
            </button>
          </div>
        </div>

        {/* 3D Interactive Stage */}
        {!fullscreen && (
          <Interactive3DViewport
            payload={payload}
            heightClass="h-[310px] sm:h-[360px]"
            selectedPartId={activePart?.id ?? null}
            onSelectPart={setSelectedPartId}
            explodeTarget={explodePct / 100}
            cameraPreset={cameraPreset}
            cameraRequestNonce={cameraRequestNonce}
            autoRotate={autoRotate}
            showSmartLabels={showSmartLabels}
            onPartsReady={handlePartsReady}
          />
        )}

        {/* Controls Dock */}
        {renderControlDock()}

        {/* Interactive Structure Selector + Active Structure Explanation */}
        {partsMeta.length > 0 && (
          <div className="border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70 px-4 py-3 bg-light-surface-container-low/40 dark:bg-dark-surface-container-low/40">
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {partsMeta.map((part) => {
                const active = activePart?.id === part.id;
                return (
                  <button
                    key={part.id}
                    type="button"
                    onClick={() => setSelectedPartId(part.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-label text-[12px] transition-colors ${
                      active
                        ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary border-light-primary dark:border-dark-primary font-semibold'
                        : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-light-primary'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: part.color }}
                      aria-hidden="true"
                    />
                    <span>{part.label}</span>
                  </button>
                );
              })}
            </div>

            {activePart && (
              <div className="rounded-lg border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface-container-lowest dark:bg-dark-surface-container p-3">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-headline text-[14px] font-semibold text-light-on-surface dark:text-dark-on-surface">
                    {activePart.label}
                  </span>
                  <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {activePart.category}
                  </span>
                </div>
                <p className="font-body text-[13px] leading-relaxed text-light-on-surface dark:text-dark-on-surface">
                  {activePart.description}
                </p>
                {activePart.examTip && (
                  <p className="mt-1.5 font-body text-[12px] text-amber-800 dark:text-amber-300">
                    <strong>Exam note:</strong> {activePart.examTip}
                  </p>
                )}
              </div>
            )}

            {showQuiz && quizItems.length > 0 && (
              <div className="mt-3">
                <TestYourselfMiniCard items={quizItems} />
              </div>
            )}
          </div>
        )}

        {payload.caption && (
          <div className="px-4 py-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60 font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {payload.caption}
          </div>
        )}
      </div>

      {fullscreen && renderAtlasStudio(true)}
    </>
  );
}
