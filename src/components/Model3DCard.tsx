import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Model3DPartSpec, Model3DPayload } from '../types';
import { ExpandModal } from './CodeTraceBlocks';

function buildPresetParts(payload: Model3DPayload): Model3DPartSpec[] {
  if (Array.isArray(payload.parts) && payload.parts.length > 0) {
    return payload.parts;
  }

  switch (payload.preset) {
    case 'atom_bohr': {
      return [
        {
          id: 'proton-1',
          label: 'Nucleus (Protons & Neutrons)',
          description: `Dense positively charged core containing protons and neutrons for ${payload.elementOrFormula || 'the atom'}.`,
          shape: 'sphere',
          position: [0, 0, 0],
          scale: [0.55, 0.55, 0.55],
          color: '#8E4E00',
        },
        {
          id: 'shell-1',
          label: 'Inner Electron Shell (n = 1)',
          description: 'First energy level closest to the nucleus, holding up to 2 electrons.',
          shape: 'ring',
          position: [0, 0, 0],
          rotation: [Math.PI / 2, 0.25, 0],
          scale: [1.35, 1.35, 1.35],
          color: '#003629',
        },
        {
          id: 'shell-2',
          label: 'Valence Shell (n = 2)',
          description: 'Outer electron shell responsible for chemical bonding and reactivity.',
          shape: 'ring',
          position: [0, 0, 0],
          rotation: [Math.PI / 2, -0.45, 0.3],
          scale: [2.2, 2.2, 2.2],
          color: '#1B6B4A',
        },
        {
          id: 'electron-1',
          label: 'Core Electron',
          description: 'Negatively charged electron occupying the inner n = 1 shell.',
          shape: 'sphere',
          position: [1.3, 0.32, 0],
          scale: [0.16, 0.16, 0.16],
          color: '#C87D32',
        },
        {
          id: 'electron-2',
          label: 'Valence Electron',
          description: 'Outer electron involved in ionic or covalent bond formation.',
          shape: 'sphere',
          position: [-1.85, -0.8, 0.72],
          scale: [0.18, 0.18, 0.18],
          color: '#C87D32',
        },
      ];
    }

    case 'molecule': {
      const formula = (payload.elementOrFormula || 'H2O').toUpperCase();
      if (formula.includes('CH4')) {
        return [
          {
            id: 'carbon',
            label: 'Carbon (C) Central Atom',
            description: 'sp3 hybridized central carbon atom forming tetrahedral 109.5° bonds.',
            shape: 'sphere',
            position: [0, 0, 0],
            scale: [0.5, 0.5, 0.5],
            color: '#30312E',
          },
          {
            id: 'h1',
            label: 'Hydrogen (H1)',
            description: 'Covalent C-H vertex at 109.5° tetrahedral angle.',
            shape: 'sphere',
            position: [0, 1.35, 0],
            scale: [0.3, 0.3, 0.3],
            color: '#9ED1BD',
          },
          {
            id: 'h2',
            label: 'Hydrogen (H2)',
            description: 'Tetrahedral C-H hydrogen vertex.',
            shape: 'sphere',
            position: [1.27, -0.45, 0],
            scale: [0.3, 0.3, 0.3],
            color: '#9ED1BD',
          },
          {
            id: 'h3',
            label: 'Hydrogen (H3)',
            description: 'Tetrahedral C-H hydrogen vertex.',
            shape: 'sphere',
            position: [-0.64, -0.45, 1.1],
            scale: [0.3, 0.3, 0.3],
            color: '#9ED1BD',
          },
          {
            id: 'h4',
            label: 'Hydrogen (H4)',
            description: 'Tetrahedral C-H hydrogen vertex.',
            shape: 'sphere',
            position: [-0.64, -0.45, -1.1],
            scale: [0.3, 0.3, 0.3],
            color: '#9ED1BD',
          },
        ];
      }
      // Default bent polar H2O / trigonal layout
      return [
        {
          id: 'oxygen',
          label: `Central Atom (${payload.elementOrFormula || 'Oxygen O'})`,
          description: 'Electronegative central atom carrying partial negative charge (δ−) and two lone pairs.',
          shape: 'sphere',
          position: [0, 0.35, 0],
          scale: [0.55, 0.55, 0.55],
          color: '#BA1A1A',
        },
        {
          id: 'bond-1',
          label: 'Polar Covalent Bond 1',
          description: 'Shared electron pair drawn closer to the central atom (~104.5° bond angle).',
          shape: 'cylinder',
          position: [-0.65, -0.2, 0],
          rotation: [0, 0, -0.9],
          scale: [0.12, 1.35, 0.12],
          color: '#707974',
        },
        {
          id: 'bond-2',
          label: 'Polar Covalent Bond 2',
          description: 'Second covalent O-H bond creating a net molecular dipole.',
          shape: 'cylinder',
          position: [0.65, -0.2, 0],
          rotation: [0, 0, 0.9],
          scale: [0.12, 1.35, 0.12],
          color: '#707974',
        },
        {
          id: 'h-left',
          label: 'Hydrogen Atom (δ+)',
          description: 'Partially positive hydrogen end capable of hydrogen bonding.',
          shape: 'sphere',
          position: [-1.2, -0.65, 0],
          scale: [0.34, 0.34, 0.34],
          color: '#DCE5DF',
        },
        {
          id: 'h-right',
          label: 'Hydrogen Atom (δ+)',
          description: 'Partially positive hydrogen end capable of hydrogen bonding.',
          shape: 'sphere',
          position: [1.2, -0.65, 0],
          scale: [0.34, 0.34, 0.34],
          color: '#DCE5DF',
        },
      ];
    }

    case 'crystal_lattice': {
      const parts: Model3DPartSpec[] = [];
      const coords = [-0.9, 0.9];
      let idx = 0;
      for (const x of coords) {
        for (const y of coords) {
          for (const z of coords) {
            const isCation = (idx++ % 2) === 0;
            parts.push({
              id: `node-${x}-${y}-${z}`,
              label: isCation ? 'Lattice Cation (+)' : 'Lattice Anion (−)',
              description: 'Corner ion in the 3D repeating crystal unit cell.',
              shape: 'sphere',
              position: [x, y, z],
              scale: isCation ? [0.28, 0.28, 0.28] : [0.36, 0.36, 0.36],
              color: isCation ? '#003629' : '#C87D32',
            });
          }
        }
      }
      parts.push({
        id: 'unit-cell-frame',
        label: 'Unit Cell Boundary',
        description: 'Smallest repeating cubic volume defining the crystal symmetry.',
        shape: 'box',
        position: [0, 0, 0],
        scale: [1.8, 1.8, 1.8],
        color: '#707974',
        opacity: 0.22,
      });
      return parts;
    }

    case 'cell_3d': {
      return [
        {
          id: 'membrane',
          label: 'Plasma Membrane',
          description: 'Selectively permeable phospholipid bilayer enclosing the cytoplasm.',
          shape: 'sphere',
          position: [0, 0, 0],
          scale: [2.1, 1.55, 1.65],
          color: '#9ED1BD',
          opacity: 0.24,
        },
        {
          id: 'nucleus',
          label: 'Nucleus',
          description: 'Contains genetic material (DNA) and coordinates transcription & cell division.',
          shape: 'sphere',
          position: [0, 0.1, 0],
          scale: [0.65, 0.65, 0.65],
          color: '#4C221C',
        },
        {
          id: 'mito-1',
          label: 'Mitochondrion',
          description: 'Site of aerobic cellular respiration and ATP synthesis.',
          shape: 'cylinder',
          position: [1.05, -0.35, 0.45],
          rotation: [0.5, 0.4, 1.1],
          scale: [0.26, 0.65, 0.26],
          color: '#8E4E00',
        },
        {
          id: 'golgi',
          label: 'Golgi Apparatus',
          description: 'Modifies, sorts, and packages proteins into vesicles for secretion.',
          shape: 'torus',
          position: [-0.95, 0.35, -0.35],
          rotation: [0.8, 0.3, 0],
          scale: [0.42, 0.42, 0.42],
          color: '#003629',
        },
      ];
    }

    case 'geometry_solid': {
      const solid = payload.solidType || 'cone';
      const shapeMap: Record<NonNullable<Model3DPayload['solidType']>, Model3DPartSpec['shape']> = {
        cube: 'box',
        sphere: 'sphere',
        cylinder: 'cylinder',
        cone: 'cone',
        torus: 'torus',
        pyramid: 'cone',
      };
      return [
        {
          id: 'primary-solid',
          label: `${solid[0].toUpperCase()}${solid.slice(1)} Solid`,
          description: 'Primary 3D geometric figure. Rotate and zoom to inspect faces, edges, and cross-section.',
          shape: shapeMap[solid] || 'box',
          position: [0, 0, 0],
          scale: [1.7, 1.7, 1.7],
          color: '#003629',
          opacity: 0.86,
        },
        {
          id: 'cross-section',
          label: 'Cross-Section Plane',
          description: 'Horizontal reference plane illustrating a 2D slice through the 3D volume.',
          shape: 'box',
          position: [0, -0.15, 0],
          scale: [2.5, 0.05, 2.5],
          color: '#C87D32',
          opacity: 0.45,
        },
      ];
    }

    case 'solar_orbit': {
      return [
        {
          id: 'star',
          label: 'Central Body / Star',
          description: 'Gravitational center anchoring the orbital system.',
          shape: 'sphere',
          position: [0, 0, 0],
          scale: [0.6, 0.6, 0.6],
          color: '#C87D32',
        },
        {
          id: 'orbit-inner',
          label: 'Inner Orbit Path',
          description: 'Shorter orbital radius with higher orbital speed.',
          shape: 'ring',
          position: [0, 0, 0],
          rotation: [Math.PI / 2, 0.1, 0],
          scale: [1.35, 1.35, 1.35],
          color: '#707974',
        },
        {
          id: 'planet-1',
          label: 'Inner Planet',
          description: 'Fast-moving inner orbiting body.',
          shape: 'sphere',
          position: [1.35, 0.14, 0],
          scale: [0.22, 0.22, 0.22],
          color: '#003629',
        },
        {
          id: 'orbit-outer',
          label: 'Outer Orbit Path',
          description: 'Larger orbital radius with longer period.',
          shape: 'ring',
          position: [0, 0, 0],
          rotation: [Math.PI / 2, -0.15, 0],
          scale: [2.2, 2.2, 2.2],
          color: '#707974',
        },
        {
          id: 'planet-2',
          label: 'Outer Body',
          description: 'Outer orbiting body demonstrating Kepler period scaling.',
          shape: 'sphere',
          position: [-1.75, -0.2, 1.3],
          scale: [0.28, 0.28, 0.28],
          color: '#8E4E00',
        },
      ];
    }

    case 'vector_3d':
    default: {
      const vecs = payload.vectors?.length
        ? payload.vectors
        : [
            { label: 'Vector u = (1.6, 1.2, 0.4)', components: [1.6, 1.2, 0.4] as [number, number, number], color: '#003629' },
            { label: 'Vector v = (-0.8, 1.4, 1.2)', components: [-0.8, 1.4, 1.2] as [number, number, number], color: '#8E4E00' },
          ];
      return vecs.map((v, i) => ({
        id: `vec-${i}`,
        label: v.label,
        description: v.description || `3D vector components (${v.components.join(', ')})`,
        shape: 'cone',
        position: v.components,
        scale: [0.28, 0.65, 0.28],
        color: v.color || (i === 0 ? '#003629' : '#8E4E00'),
      }));
    }
  }
}

function createGeometry(shape: Model3DPartSpec['shape']): THREE.BufferGeometry {
  switch (shape) {
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 28);
    case 'cone':
      return new THREE.ConeGeometry(0.55, 1, 28);
    case 'torus':
      return new THREE.TorusGeometry(0.65, 0.2, 18, 42);
    case 'ring':
      return new THREE.TorusGeometry(1, 0.025, 12, 64);
    case 'sphere':
    default:
      return new THREE.SphereGeometry(0.65, 32, 24);
  }
}

function Fallback2DProjection({
  parts,
  selectedId,
  onSelect,
  title,
}: {
  parts: Model3DPartSpec[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  title: string;
}) {
  return (
    <svg viewBox="0 0 600 280" className="w-full h-56 sm:h-64 bg-light-surface rounded-DEFAULT border border-light-outline-variant" role="img" aria-label={`2D schematic for ${title}`}>
      <line x1={300} y1={24} x2={300} y2={256} stroke="#EAE8E4" strokeWidth={1.5} strokeDasharray="4 4" />
      <line x1={40} y1={140} x2={560} y2={140} stroke="#EAE8E4" strokeWidth={1.5} strokeDasharray="4 4" />
      {parts.map((p) => {
        const sx = 300 + p.position[0] * 78 + p.position[2] * 24;
        const sy = 140 - p.position[1] * 62 + p.position[2] * 18;
        const isSel = p.id === selectedId;
        const radius = p.shape === 'ring' ? 54 * (p.scale?.[0] || 1) : Math.max(16, 22 * (p.scale?.[0] || 1));

        return (
          <g key={p.id} onClick={() => onSelect(p.id)} className="cursor-pointer">
            {p.shape === 'ring' ? (
              <ellipse
                cx={sx}
                cy={sy}
                rx={radius}
                ry={radius * 0.46}
                fill="none"
                stroke={isSel ? '#8E4E00' : p.color || '#003629'}
                strokeWidth={isSel ? 3 : 2}
              />
            ) : p.shape === 'box' ? (
              <rect
                x={sx - radius * 0.8}
                y={sy - radius * 0.6}
                width={radius * 1.6}
                height={radius * 1.2}
                rx={6}
                fill={p.color || '#DCE5DF'}
                fillOpacity={p.opacity ?? 0.85}
                stroke={isSel ? '#8E4E00' : '#1B1C1A'}
                strokeWidth={isSel ? 3 : 1.5}
              />
            ) : (
              <circle
                cx={sx}
                cy={sy}
                r={Math.min(34, radius)}
                fill={p.color || '#003629'}
                fillOpacity={p.opacity ?? 0.9}
                stroke={isSel ? '#8E4E00' : '#FFFFFF'}
                strokeWidth={isSel ? 3 : 1.5}
              />
            )}
            <text x={sx} y={sy + Math.min(44, radius + 14)} textAnchor="middle" fontSize={10.5} fill="#1B1C1A" fontFamily="Instrument Sans, sans-serif">
              {p.label.slice(0, 22)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ThreeViewport({
  payload,
  parts,
  selectedId,
  resetSignal,
  onSelectPart,
  onFallbackTriggered,
}: {
  payload: Model3DPayload;
  parts: Model3DPartSpec[];
  selectedId: string | null;
  resetSignal: number;
  onSelectPart: (id: string) => void;
  onFallbackTriggered: (reason: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshListRef = useRef<THREE.Mesh[]>([]);
  const renderRequestRef = useRef<() => void>(() => {});

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let scene: THREE.Scene | null = null;
    let controls: OrbitControls | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    let roomEnv: RoomEnvironment | null = null;
    let envRT: THREE.WebGLRenderTarget | null = null;
    let rafId = 0;
    let resizeObs: ResizeObserver | null = null;
    let disposed = false;

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    try {
      const width = Math.max(240, container.clientWidth || 320);
      const height = Math.max(220, container.clientHeight || 280);

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;

      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      const isSoftwareGl = /SwiftShader|llvmpipe|Software|Microsoft Basic Render Driver/i.test(gpuName);

      container.innerHTML = '';
      container.appendChild(renderer.domElement);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';

      scene = new THREE.Scene();
      scene.background = new THREE.Color('#F5F3EF');

      pmrem = new THREE.PMREMGenerator(renderer);
      roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;

      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
      camera.position.set(3.8, 2.7, 4.6);
      cameraRef.current = camera;

      // 3-point warm/cool academic studio lighting
      scene.add(new THREE.HemisphereLight('#FFFDF8', '#D8D4CC', 0.65));
      const keyLight = new THREE.DirectionalLight('#FFF6EA', 2.0);
      keyLight.position.set(5, 7, 5);
      scene.add(keyLight);
      const rimLight = new THREE.DirectionalLight('#CFE3DA', 0.9);
      rimLight.position.set(-5, 3, -4);
      scene.add(rimLight);

      const assemblyGroup = new THREE.Group();
      scene.add(assemblyGroup);

      // Add subtle axis guides for vector_3d
      if (payload.preset === 'vector_3d') {
        const axesHelper = new THREE.AxesHelper(2.6);
        assemblyGroup.add(axesHelper);
        (payload.vectors || []).forEach((v, idx) => {
          const dir = new THREE.Vector3(...v.components);
          const len = dir.length();
          if (len > 0.01) {
            const arrow = new THREE.ArrowHelper(
              dir.clone().normalize(),
              new THREE.Vector3(0, 0, 0),
              len,
              idx === 0 ? 0x003629 : 0x8e4e00,
              0.28,
              0.15
            );
            assemblyGroup.add(arrow);
          }
        });
      }

      const meshes: THREE.Mesh[] = [];
      for (const part of parts) {
        const geo = createGeometry(part.shape);
        geometries.push(geo);

        const isTransparent = typeof part.opacity === 'number' && part.opacity < 0.99;
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(part.color || '#003629'),
          roughness: 0.35,
          metalness: 0.08,
          transparent: isTransparent,
          opacity: part.opacity ?? 1,
          depthWrite: !isTransparent,
        });
        materials.push(mat);

        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(...part.position);
        if (part.rotation) mesh.rotation.set(...part.rotation);
        if (part.scale) mesh.scale.set(...part.scale);
        mesh.userData.partId = part.id;
        assemblyGroup.add(mesh);
        meshes.push(mesh);

        if (payload.preset === 'geometry_solid' && part.id === 'primary-solid') {
          const edgesGeo = new THREE.EdgesGeometry(geo);
          geometries.push(edgesGeo);
          const lineMat = new THREE.LineBasicMaterial({ color: 0x1b1c1a, transparent: true, opacity: 0.35 });
          materials.push(lineMat);
          mesh.add(new THREE.LineSegments(edgesGeo, lineMat));
        }
      }
      meshListRef.current = meshes;

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.minDistance = 2.0;
      controls.maxDistance = 12.0;
      controls.target.set(0, 0, 0);
      controls.update();
      controlsRef.current = controls;

      let scheduled = false;
      const renderOnce = () => {
        scheduled = false;
        if (disposed || !renderer || !scene || !controls) return;
        const needsMore = controls.update();
        renderer.render(scene, camera);
        if (needsMore && !isSoftwareGl) {
          requestRender();
        }
      };

      const requestRender = () => {
        if (disposed || scheduled) return;
        scheduled = true;
        rafId = window.requestAnimationFrame(renderOnce);
      };
      renderRequestRef.current = requestRender;

      controls.addEventListener('change', requestRender);

      // Raycaster click selection (only when pointer did not drag)
      const raycaster = new THREE.Raycaster();
      const pointerDownPos = { x: 0, y: 0 };

      const handlePointerDown = (e: PointerEvent) => {
        pointerDownPos.x = e.clientX;
        pointerDownPos.y = e.clientY;
      };

      const handlePointerUp = (e: PointerEvent) => {
        const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
        if (dist > 6 || !renderer || !cameraRef.current) return;
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndc, cameraRef.current);
        const hits = raycaster.intersectObjects(meshListRef.current, false);
        if (hits.length > 0) {
          const hitId = hits[0].object.userData.partId as string | undefined;
          if (hitId) onSelectPart(hitId);
        }
      };

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        onFallbackTriggered('WebGL rendering context was interrupted — switched to 2D schematic view.');
      };

      renderer.domElement.addEventListener('pointerdown', handlePointerDown);
      renderer.domElement.addEventListener('pointerup', handlePointerUp);
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

      resizeObs = new ResizeObserver((entries) => {
        if (!entries[0] || !renderer || !cameraRef.current) return;
        const cr = entries[0].contentRect;
        if (cr.width < 10 || cr.height < 10) return;
        cameraRef.current.aspect = cr.width / cr.height;
        cameraRef.current.updateProjectionMatrix();
        renderer.setSize(cr.width, cr.height);
        requestRender();
      });
      resizeObs.observe(container);

      requestRender();

      return () => {
        disposed = true;
        window.cancelAnimationFrame(rafId);
        resizeObs?.disconnect();
        renderer?.domElement.removeEventListener('pointerdown', handlePointerDown);
        renderer?.domElement.removeEventListener('pointerup', handlePointerUp);
        renderer?.domElement.removeEventListener('webglcontextlost', handleContextLost);
        controls?.dispose();
        envRT?.dispose();
        roomEnv?.dispose();
        pmrem?.dispose();
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
        renderer?.dispose();
      };
    } catch {
      onFallbackTriggered('Hardware 3D view is unavailable in this browser session — showing interactive 2D schematic.');
      return undefined;
    }
  }, [payload, parts, onFallbackTriggered, onSelectPart]);

  // Highlight selected part emissive tint
  useEffect(() => {
    for (const mesh of meshListRef.current) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat || !('emissive' in mat)) continue;
      if (mesh.userData.partId === selectedId) {
        mat.emissive.set('#8E4E00');
        mat.emissiveIntensity = 0.35;
      } else {
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
      }
    }
    renderRequestRef.current();
  }, [selectedId]);

  // Reset camera view
  useEffect(() => {
    if (resetSignal === 0) return;
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(3.8, 2.7, 4.6);
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
      renderRequestRef.current();
    }
  }, [resetSignal]);

  return (
    <div
      ref={containerRef}
      className="w-full min-w-0 h-64 sm:h-80 rounded-DEFAULT overflow-hidden border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low cursor-grab active:cursor-grabbing"
    />
  );
}

export function Model3DCard({ payload }: { payload: Model3DPayload }) {
  const parts = useMemo(() => buildPresetParts(payload), [payload]);
  const [selectedId, setSelectedId] = useState<string | null>(parts[0]?.id || null);
  const [resetSignal, setResetSignal] = useState(0);
  const [use2DFallback, setUse2DFallback] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const [fallbackReason, setFallbackReason] = useState<string>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 'Reduced motion preference detected — showing interactive 2D fallback schematic.'
      : ''
  );
  const [expanded, setExpanded] = useState(false);

  const selectedPart = useMemo(
    () => parts.find((p) => p.id === selectedId) || parts[0] || null,
    [parts, selectedId]
  );

  const handleFallback = useCallback((reason: string) => {
    setFallbackReason(reason);
    setUse2DFallback(true);
  }, []);

  const renderViewer = (inModal: boolean) => (
    <div className="flex flex-col gap-3">
      {use2DFallback && (
        <div
          role="status"
          className="rounded-DEFAULT bg-light-secondary-container/60 dark:bg-dark-secondary-container/30 border border-light-secondary/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 font-body text-body-sm text-light-on-secondary-container dark:text-dark-on-surface"
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              info
            </span>
            <span>{fallbackReason || '2D schematic fallback active.'}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFallbackReason('');
              setUse2DFallback(false);
            }}
            className="font-label text-label-sm underline"
          >
            Try 3D view
          </button>
        </div>
      )}

      {use2DFallback ? (
        <Fallback2DProjection
          parts={parts}
          selectedId={selectedId}
          onSelect={setSelectedId}
          title={payload.title}
        />
      ) : (
        <ThreeViewport
          key={inModal ? 'modal-3d' : 'inline-3d'}
          payload={payload}
          parts={parts}
          selectedId={selectedId}
          resetSignal={resetSignal}
          onSelectPart={setSelectedId}
          onFallbackTriggered={handleFallback}
        />
      )}

      {/* Part Selector & Explanation */}
      <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {parts.map((part) => (
            <button
              key={part.id}
              type="button"
              onClick={() => setSelectedId(part.id)}
              className={`min-h-[36px] rounded-DEFAULT px-3 py-1.5 font-label text-label-sm border transition-colors ${
                selectedPart?.id === part.id
                  ? 'border-light-primary bg-light-primary text-light-on-primary dark:border-dark-primary dark:bg-dark-primary dark:text-dark-on-primary'
                  : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container'
              }`}
            >
              {part.label}
            </button>
          ))}
        </div>

        {selectedPart && (
          <div className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
            <span className="font-semibold text-light-primary dark:text-dark-primary">
              {selectedPart.label}:{' '}
            </span>
            {selectedPart.description}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <figure className="my-3 md:my-4 rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 sm:p-5 flex flex-col gap-3.5 sm:gap-4 min-w-0 max-w-full">
        <header className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-label text-label-sm text-light-primary dark:text-dark-primary">
              Interactive 3D model · Drag to rotate, tap part to inspect
            </div>
            <h4 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface line-clamp-2 sm:truncate">
              {payload.title}
            </h4>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!use2DFallback && (
              <button
                type="button"
                onClick={() => setResetSignal((n) => n + 1)}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  restart_alt
                </span>
                <span>Reset view</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setUse2DFallback((prev) => {
                  const next = !prev;
                  setFallbackReason(next ? 'Switched to 2D schematic view.' : '');
                  return next;
                });
              }}
              className="min-h-[38px] rounded-full border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container"
            >
              {use2DFallback ? 'Switch to 3D' : '2D view'}
            </button>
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

        {renderViewer(false)}

        {payload.caption && (
          <figcaption className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {payload.caption}
          </figcaption>
        )}
      </figure>

      <ExpandModal
        open={expanded}
        title={payload.title}
        subtitle={payload.subtitle || 'Interactive 3D educational model'}
        onClose={() => setExpanded(false)}
      >
        {renderViewer(true)}
      </ExpandModal>
    </>
  );
}
