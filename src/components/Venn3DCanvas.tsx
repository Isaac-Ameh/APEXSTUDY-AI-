import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { VennRegionKey } from '../types';

interface Venn3DCanvasProps {
  selectedOp: VennRegionKey;
  hlOnlyA: boolean;
  hlIntersection: boolean;
  hlOnlyB: boolean;
  hlOutside: boolean;
  onSelectOp: (op: VennRegionKey) => void;
  onFallbackTo2D: () => void;
}

type VennPieceKey = 'onlyA' | 'intersection' | 'onlyB' | 'outside';

function buildCircleBoundaryPoints(cx: number, cy: number, r: number, startAngle: number, endAngle: number, steps: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (i / steps) * (endAngle - startAngle);
    pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  return pts;
}

function buildVennShapes(): Record<VennPieceKey, THREE.Shape> {
  // Two intersecting circles of radius R centered at (-d, 0) and (+d, 0)
  const R = 1.45;
  const d = 0.85;
  const theta = Math.acos(d / R); // intersection half-angle from center to crossing points

  // Right crossing point = (0, +yInt), Left crossing point = (0, -yInt)
  // For Circle A centered at (-d, 0), crossing angles are +theta and -theta
  // For Circle B centered at (+d, 0), crossing angles are PI - theta (top) and PI + theta (bottom)

  // 1. Intersection lens (A ∩ B)
  const interPts: THREE.Vector2[] = [
    ...buildCircleBoundaryPoints(-d, 0, R, -theta, theta, 32),
    ...buildCircleBoundaryPoints(d, 0, R, Math.PI - theta, Math.PI + theta, 32),
  ];
  const intersectionShape = new THREE.Shape(interPts);

  // 2. Only A crescent (A \ B): outer arc of A from +theta around left to (2*PI - theta), closed by inner arc of B from bottom (PI + theta) to top (PI - theta)
  const onlyAPts: THREE.Vector2[] = [
    ...buildCircleBoundaryPoints(-d, 0, R, theta, Math.PI * 2 - theta, 48),
    ...buildCircleBoundaryPoints(d, 0, R, Math.PI + theta, Math.PI - theta, 32),
  ];
  const onlyAShape = new THREE.Shape(onlyAPts);

  // 3. Only B crescent (B \ A): outer arc of B from -(PI - theta) around right to (PI - theta), closed by inner arc of A from top (+theta) to bottom (-theta)
  const onlyBPts: THREE.Vector2[] = [
    ...buildCircleBoundaryPoints(d, 0, R, -(Math.PI - theta), Math.PI - theta, 48),
    ...buildCircleBoundaryPoints(-d, 0, R, theta, -theta, 32),
  ];
  const onlyBShape = new THREE.Shape(onlyBPts);

  // 4. Outside Universal Frame U with A ∪ B outer silhouette punched out as a hole
  const hw = 3.2;
  const hh = 2.05;
  const outsideShape = new THREE.Shape();
  outsideShape.moveTo(-hw, -hh);
  outsideShape.lineTo(hw, -hh);
  outsideShape.lineTo(hw, hh);
  outsideShape.lineTo(-hw, hh);
  outsideShape.closePath();

  const unionBoundary: THREE.Vector2[] = [
    ...buildCircleBoundaryPoints(-d, 0, R, theta, Math.PI * 2 - theta, 48),
    ...buildCircleBoundaryPoints(d, 0, R, -(Math.PI - theta), Math.PI - theta, 48),
  ];
  const holePath = new THREE.Path(unionBoundary);
  outsideShape.holes.push(holePath);

  return {
    onlyA: onlyAShape,
    intersection: intersectionShape,
    onlyB: onlyBShape,
    outside: outsideShape,
  };
}

export function Venn3DCanvas({
  hlOnlyA,
  hlIntersection,
  hlOnlyB,
  hlOutside,
  onSelectOp,
  onFallbackTo2D,
}: Venn3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const meshMapRef = useRef<Partial<Record<VennPieceKey, THREE.Mesh>>>({});
  const renderReqRef = useRef<() => void>(() => {});
  const onSelectRef = useRef(onSelectOp);
  onSelectRef.current = onSelectOp;
  const onFallbackRef = useRef(onFallbackTo2D);
  onFallbackRef.current = onFallbackTo2D;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    let envRT: THREE.WebGLRenderTarget | null = null;
    let roomEnv: RoomEnvironment | null = null;
    let resizeObs: ResizeObserver | null = null;
    let rafId = 0;
    let disposed = false;

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    try {
      const width = Math.max(280, container.clientWidth || 560);
      const height = Math.max(240, container.clientHeight || 300);

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const gl = renderer.getContext();
      const debugInfo = gl?.getExtension('WEBGL_debug_renderer_info');
      const rendererName = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
      const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererName);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#FBF9F5');

      const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
      camera.position.set(0.2, 4.7, 4.9);

      pmrem = new THREE.PMREMGenerator(renderer);
      roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;

      scene.add(new THREE.AmbientLight(0xffffff, 0.7));
      const keyLight = new THREE.DirectionalLight(0xffffff, 0.9);
      keyLight.position.set(4, 7, 5);
      scene.add(keyLight);

      const assembly = new THREE.Group();
      scene.add(assembly);

      const shapes = buildVennShapes();
      const pieceConfig: Array<{
        key: VennPieceKey;
        depth: number;
        baseColor: string;
        opTarget: VennRegionKey;
      }> = [
        { key: 'outside', depth: 0.16, baseColor: '#EAE8E4', opTarget: 'complement_union' },
        { key: 'onlyA', depth: 0.28, baseColor: '#DCE5DF', opTarget: 'onlyA' },
        { key: 'onlyB', depth: 0.28, baseColor: '#FFEEE2', opTarget: 'onlyB' },
        { key: 'intersection', depth: 0.34, baseColor: '#C5DDD3', opTarget: 'intersection' },
      ];

      const meshes: THREE.Mesh[] = [];
      for (const cfg of pieceConfig) {
        const geo = new THREE.ExtrudeGeometry(shapes[cfg.key], {
          depth: cfg.depth,
          bevelEnabled: true,
          bevelSegments: 2,
          steps: 1,
          bevelSize: 0.025,
          bevelThickness: 0.025,
        });
        geo.rotateX(-Math.PI / 2);
        geometries.push(geo);

        const mat = new THREE.MeshStandardMaterial({
          color: cfg.baseColor,
          roughness: 0.38,
          metalness: 0.06,
        });
        materials.push(mat);

        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData = { pieceKey: cfg.key, opTarget: cfg.opTarget, baseColor: cfg.baseColor };
        assembly.add(mesh);
        meshes.push(mesh);
        meshMapRef.current[cfg.key] = mesh;

        const edgeGeo = new THREE.EdgesGeometry(geo);
        geometries.push(edgeGeo);
        const edgeMat = new THREE.LineBasicMaterial({ color: '#404945', transparent: true, opacity: 0.35 });
        materials.push(edgeMat);
        mesh.add(new THREE.LineSegments(edgeGeo, edgeMat));
      }

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.minDistance = 3.2;
      controls.maxDistance = 11;
      controls.maxPolarAngle = Math.PI / 2 - 0.08;
      controls.target.set(0, 0, 0);
      controls.update();

      let scheduled = false;
      const renderOnce = () => {
        scheduled = false;
        if (disposed || !renderer || !controls) return;
        const more = controls.update();
        renderer.render(scene, camera);
        if (more && !isSoftwareGl) {
          requestRender();
        }
      };

      const requestRender = () => {
        if (disposed || scheduled) return;
        scheduled = true;
        rafId = window.requestAnimationFrame(renderOnce);
      };
      renderReqRef.current = requestRender;
      controls.addEventListener('change', requestRender);

      const raycaster = new THREE.Raycaster();
      const pointerDown = { x: 0, y: 0 };
      const handleDown = (e: PointerEvent) => {
        pointerDown.x = e.clientX;
        pointerDown.y = e.clientY;
      };
      const handleUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 6 || !renderer) return;
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(meshes, false);
        if (hits.length > 0) {
          const target = hits[0].object.userData.opTarget as VennRegionKey | undefined;
          if (target) onSelectRef.current(target);
        }
      };

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        onFallbackRef.current();
      };

      renderer.domElement.addEventListener('pointerdown', handleDown);
      renderer.domElement.addEventListener('pointerup', handleUp);
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

      resizeObs = new ResizeObserver((entries) => {
        if (!entries[0] || !renderer) return;
        const cr = entries[0].contentRect;
        if (cr.width < 10 || cr.height < 10) return;
        camera.aspect = cr.width / cr.height;
        camera.updateProjectionMatrix();
        renderer.setSize(cr.width, cr.height);
        requestRender();
      });
      resizeObs.observe(container);

      requestRender();

      return () => {
        disposed = true;
        window.cancelAnimationFrame(rafId);
        resizeObs?.disconnect();
        renderer?.domElement.removeEventListener('pointerdown', handleDown);
        renderer?.domElement.removeEventListener('pointerup', handleUp);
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
      onFallbackRef.current();
      return undefined;
    }
  }, []);

  // Update 3D extrusion lift and color highlights whenever active region changes
  useEffect(() => {
    const activeMap: Record<VennPieceKey, boolean> = {
      onlyA: hlOnlyA,
      intersection: hlIntersection,
      onlyB: hlOnlyB,
      outside: hlOutside,
    };
    const activeColorMap: Record<VennPieceKey, string> = {
      onlyA: '#F4B97A',
      onlyB: '#F4B97A',
      intersection: '#7DB8A0',
      outside: '#E5CEAA',
    };
    const mutedColorMap: Record<VennPieceKey, string> = {
      onlyA: '#F5F3EF',
      onlyB: '#F5F3EF',
      intersection: '#F5F3EF',
      outside: '#FAF8F4',
    };

    (Object.keys(activeMap) as VennPieceKey[]).forEach((key) => {
      const mesh = meshMapRef.current[key];
      if (!mesh) return;
      const isLit = activeMap[key];
      mesh.position.y = isLit ? 0.18 : 0;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.color.set(isLit ? activeColorMap[key] : mutedColorMap[key]);
      mat.emissive.set(isLit ? '#8E4E00' : '#000000');
      mat.emissiveIntensity = isLit ? 0.12 : 0;
    });
    renderReqRef.current();
  }, [hlOnlyA, hlIntersection, hlOnlyB, hlOutside]);

  return (
    <div className="relative w-full">
      <div
        ref={containerRef}
        className="w-full h-[270px] sm:h-[310px] cursor-grab active:cursor-grabbing bg-[#FBF9F5]"
        aria-label="Interactive 3D Venn diagram prism. Drag to rotate or tap any region."
      />
      <div className="pointer-events-none absolute bottom-2 left-3 rounded-full bg-white/85 border border-light-outline-variant px-2.5 py-0.5 font-label text-label-sm text-light-on-surface-variant">
        Drag to rotate · Scroll to zoom · Tap any 3D region
      </div>
    </div>
  );
}
