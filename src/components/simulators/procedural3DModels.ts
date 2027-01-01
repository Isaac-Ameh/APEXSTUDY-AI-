import * as THREE from 'three';
import { Model3DPayload, Model3DPreset, SimulatorQuizItem } from '../../types';

export interface BuiltPartEntry {
  id: string;
  label: string;
  category: string;
  description: string;
  examTip?: string;
  color: string;
  group: THREE.Group;
  basePosition: THREE.Vector3;
  explodeVector: THREE.Vector3;
  anchorLocal: THREE.Vector3;
}

export interface Built3DSceneResult {
  root: THREE.Group;
  parts: BuiltPartEntry[];
  animatedObjects: Array<{
    obj: THREE.Object3D;
    kind: 'orbit' | 'pulse' | 'spin' | 'electron_flow';
    speed: number;
    radius?: number;
    phase?: number;
    axis?: 'x' | 'y' | 'z';
    path?: THREE.CatmullRomCurve3;
  }>;
  defaultCameraPos: [number, number, number];
  defaultQuiz: SimulatorQuizItem[];
  disciplineTag: string;
}

function makeStandardMaterial(
  colorHex: string | number,
  options: {
    roughness?: number;
    metalness?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    emissive?: string | number;
    emissiveIntensity?: number;
    wireframe?: boolean;
    depthWrite?: boolean;
  } = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: Math.max(0.25, options.roughness ?? 0.45),
    metalness: options.metalness ?? 0.08,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
    side: options.side ?? THREE.FrontSide,
    emissive: options.emissive !== undefined ? new THREE.Color(options.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: options.emissiveIntensity ?? 0,
    wireframe: options.wireframe ?? false,
    depthWrite: options.depthWrite ?? !options.transparent,
  });
}

function registerPart(
  root: THREE.Group,
  parts: BuiltPartEntry[],
  spec: {
    id: string;
    label: string;
    category: string;
    description: string;
    examTip?: string;
    color: string;
    group: THREE.Group;
    explodeVector: [number, number, number];
    anchorLocal?: [number, number, number];
  }
) {
  spec.group.userData.partId = spec.id;
  spec.group.traverse((child) => {
    child.userData.partId = spec.id;
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  root.add(spec.group);

  let anchor = spec.anchorLocal ? new THREE.Vector3(...spec.anchorLocal) : null;
  if (!anchor) {
    const box = new THREE.Box3().setFromObject(spec.group);
    anchor = new THREE.Vector3();
    box.getCenter(anchor);
  }

  parts.push({
    id: spec.id,
    label: spec.label,
    category: spec.category,
    description: spec.description,
    examTip: spec.examTip,
    color: spec.color,
    group: spec.group,
    basePosition: spec.group.position.clone(),
    explodeVector: new THREE.Vector3(...spec.explodeVector),
    anchorLocal: anchor,
  });
}

/** 1. EUKARYOTIC CELL 3D (Biology / Life Sciences) */
function buildCell3D(root: THREE.Group, parts: BuiltPartEntry[], animated: Built3DSceneResult['animatedObjects']): Built3DSceneResult {
  // Plasma membrane cutaway hemisphere + thick lipid bilayer rim
  const membraneGroup = new THREE.Group();
  const outerShell = new THREE.Mesh(
    new THREE.SphereGeometry(2.18, 44, 32, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.72),
    makeStandardMaterial('#cbd5e1', { roughness: 0.35, metalness: 0.05, transparent: true, opacity: 0.34, side: THREE.DoubleSide })
  );
  const innerShell = new THREE.Mesh(
    new THREE.SphereGeometry(2.06, 40, 28, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.72),
    makeStandardMaterial('#94a3b8', { roughness: 0.4, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
  );
  const rimRadius = 2.12 * Math.sin(Math.PI * 0.28);
  const rimY = 2.12 * Math.cos(Math.PI * 0.28);
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(rimRadius, 0.075, 16, 56),
    makeStandardMaterial('#64748b', { roughness: 0.42, metalness: 0.1 })
  );
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.y = rimY;
  // Cytoplasm gel disc at cutaway plane
  const cytoplasmDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(rimRadius * 0.98, rimRadius * 0.98, 0.05, 44),
    makeStandardMaterial('#e2e8f0', { roughness: 0.5, transparent: true, opacity: 0.18, depthWrite: false })
  );
  cytoplasmDisc.position.y = rimY - 0.02;
  membraneGroup.add(outerShell, innerShell, rimRing, cytoplasmDisc);
  registerPart(root, parts, {
    id: 'plasma_membrane',
    label: 'Plasma Membrane',
    category: 'Boundary',
    description: 'Selectively permeable phospholipid bilayer with embedded transport proteins that regulates everything entering and leaving the cell.',
    examTip: 'Remember the Fluid Mosaic Model: phospholipids form the flexible bilayer while proteins handle active transport and signaling.',
    color: '#64748b',
    group: membraneGroup,
    explodeVector: [0, -1.25, 0],
    anchorLocal: [-1.85, 0.55, 0.8],
  });

  // Nucleus + Nuclear Envelope + Nucleolus + Pores
  const nucleusGroup = new THREE.Group();
  const envelope = new THREE.Mesh(
    new THREE.SphereGeometry(0.76, 36, 28, 0, Math.PI * 1.65),
    makeStandardMaterial('#4f46e5', { roughness: 0.36, metalness: 0.06, side: THREE.DoubleSide })
  );
  envelope.rotation.y = -0.3;
  const nucleolus = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 28, 22),
    makeStandardMaterial('#f59e0b', { roughness: 0.32, metalness: 0.14, emissive: '#b45309', emissiveIntensity: 0.18 })
  );
  // Chromatin ribbon inside nucleus
  const chromatinCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.32, 0.2, 0.25),
    new THREE.Vector3(0.28, 0.35, 0.2),
    new THREE.Vector3(0.38, -0.15, -0.15),
    new THREE.Vector3(-0.22, -0.32, 0.18),
    new THREE.Vector3(-0.1, 0.15, -0.35),
  ]);
  const chromatin = new THREE.Mesh(
    new THREE.TubeGeometry(chromatinCurve, 44, 0.035, 8, false),
    makeStandardMaterial('#a5b4fc', { roughness: 0.45 })
  );
  // Nuclear pores studded around envelope
  const poreGeo = new THREE.TorusGeometry(0.06, 0.018, 8, 16);
  const poreMat = makeStandardMaterial('#c7d2fe', { roughness: 0.4 });
  const poreCoords: Array<[number, number, number]> = [
    [0.74, 0.15, 0.1],
    [-0.65, 0.35, 0.2],
    [0.2, 0.72, -0.18],
    [-0.35, -0.58, 0.32],
    [0.18, -0.25, -0.68],
  ];
  poreCoords.forEach(([x, y, z]) => {
    const pore = new THREE.Mesh(poreGeo, poreMat);
    pore.position.set(x, y, z);
    pore.lookAt(0, 0, 0);
    nucleusGroup.add(pore);
  });
  nucleusGroup.add(envelope, nucleolus, chromatin);
  nucleusGroup.position.set(0, 0.15, 0);
  registerPart(root, parts, {
    id: 'nucleus',
    label: 'Nucleus & Nucleolus',
    category: 'Genetic Control',
    description: 'Stores chromosomal DNA inside a double nuclear envelope with pores for mRNA export. The dense golden nucleolus assembles ribosomal subunits.',
    examTip: 'Exam favorite: The nucleolus synthesizes rRNA and assembles ribosomes—NOT proteins directly.',
    color: '#4f46e5',
    group: nucleusGroup,
    explodeVector: [0, 1.35, 0],
    anchorLocal: [0, 0.6, 0.55],
  });

  // Mitochondria (3 sculpted organelles with outer shell + inner cristae wave)
  const mitoGroup = new THREE.Group();
  const mitoSpecs: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
    { pos: [-1.18, 0.05, 0.58], rot: [0.25, 0.6, 0.4] },
    { pos: [1.05, -0.35, -0.65], rot: [-0.2, -0.8, 0.25] },
    { pos: [-0.35, -0.82, -0.95], rot: [0.4, 0.2, -0.5] },
  ];
  const mitoOuterMat = makeStandardMaterial('#ea580c', { roughness: 0.36, metalness: 0.08 });
  const mitoInnerMat = makeStandardMaterial('#fed7aa', { roughness: 0.42 });
  mitoSpecs.forEach((spec) => {
    const single = new THREE.Group();
    const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.46, 12, 20), mitoOuterMat);
    capsule.rotation.z = Math.PI / 2;
    // Serpentine cristae ridge on cutaway face
    const cristaPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = (i / 12) * 0.68 - 0.34;
      const y = (i % 2 === 0 ? 1 : -1) * 0.11;
      cristaPts.push(new THREE.Vector3(t, y, 0.19));
    }
    const cristae = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cristaPts), 36, 0.026, 8, false),
      mitoInnerMat
    );
    single.add(capsule, cristae);
    single.position.set(...spec.pos);
    single.rotation.set(...spec.rot);
    mitoGroup.add(single);
  });
  registerPart(root, parts, {
    id: 'mitochondrion',
    label: 'Mitochondria',
    category: 'Energy (ATP)',
    description: 'Double-membraned powerhouse where aerobic respiration (Krebs cycle & oxidative phosphorylation) generates most of the cell’s ATP.',
    examTip: 'Inner folds called cristae dramatically increase surface area for ATP synthase enzymes.',
    color: '#ea580c',
    group: mitoGroup,
    explodeVector: [-1.45, 0.45, 0.9],
    anchorLocal: [-1.18, 0.25, 0.65],
  });

  // Golgi Apparatus (stacked curved cisternae + secretory vesicles)
  const golgiGroup = new THREE.Group();
  const golgiMat = makeStandardMaterial('#0d9488', { roughness: 0.38, metalness: 0.05 });
  for (let i = 0; i < 4; i++) {
    const r = 0.32 + i * 0.095;
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= 10; j++) {
      const a = -0.85 + (j / 10) * 1.7;
      pts.push(new THREE.Vector3(Math.cos(a) * r, (i - 1.5) * 0.09, Math.sin(a) * r * 0.55));
    }
    const ribbon = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.036, 10, false),
      golgiMat
    );
    golgiGroup.add(ribbon);
  }
  const vesicleOffsets: Array<[number, number, number]> = [
    [0.52, 0.14, 0.22],
    [0.64, -0.05, 0.1],
    [0.42, -0.22, 0.32],
  ];
  vesicleOffsets.forEach(([x, y, z]) => {
    const v = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 16, 14),
      makeStandardMaterial('#2dd4bf', { roughness: 0.35 })
    );
    v.position.set(x, y, z);
    golgiGroup.add(v);
  });
  golgiGroup.position.set(1.12, 0.18, 0.48);
  golgiGroup.rotation.set(0.2, -0.5, 0.15);
  registerPart(root, parts, {
    id: 'golgi',
    label: 'Golgi Apparatus',
    category: 'Sorting & Packaging',
    description: 'Flattened stacks of membrane sacs (cisternae) that modify, fold, sort, and package proteins & lipids into vesicles for secretion or lysosomes.',
    examTip: 'Direction matters: Cis face receives vesicles from the ER; Trans face ships packaged vesicles outward.',
    color: '#0d9488',
    group: golgiGroup,
    explodeVector: [1.55, 0.55, 0.75],
    anchorLocal: [1.18, 0.28, 0.55],
  });

  // Rough Endoplasmic Reticulum + Ribosomes
  const erGroup = new THREE.Group();
  const erMat = makeStandardMaterial('#2563eb', { roughness: 0.4, metalness: 0.05 });
  const riboMat = makeStandardMaterial('#fbbf24', { roughness: 0.35 });
  for (let layer = 0; layer < 3; layer++) {
    const rad = 0.94 + layer * 0.15;
    const arcPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 14; s++) {
      const a = Math.PI * 0.8 + (s / 14) * Math.PI * 0.85;
      arcPts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(s * 0.7) * 0.14 + (layer - 1) * 0.12, Math.sin(a) * rad));
    }
    const sheet = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPts), 36, 0.045, 10, false),
      erMat
    );
    erGroup.add(sheet);
    // Stud ribosomes along ER membrane
    for (let s = 1; s < 14; s += 2) {
      const p = arcPts[s];
      const ribo = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), riboMat);
      ribo.position.set(p.x, p.y + 0.055, p.z + 0.04);
      erGroup.add(ribo);
    }
  }
  registerPart(root, parts, {
    id: 'rough_er',
    label: 'Rough ER & Ribosomes',
    category: 'Protein Synthesis',
    description: 'Continuous membrane network wrapped around the nucleus, studded with ribosomes that translate mRNA into membrane and secreted proteins.',
    examTip: 'Rough ER = protein synthesis (has ribosomes); Smooth ER = lipid synthesis and detoxification (no ribosomes).',
    color: '#2563eb',
    group: erGroup,
    explodeVector: [-0.95, 0.35, -1.3],
    anchorLocal: [-0.85, 0.2, -0.75],
  });

  // Lysosomes & Peroxisomes
  const lysoGroup = new THREE.Group();
  const lysoMat = makeStandardMaterial('#dc2626', { roughness: 0.35, metalness: 0.06 });
  const lysoPositions: Array<[number, number, number]> = [
    [0.55, -0.72, 0.95],
    [-0.78, -0.68, 0.98],
    [0.12, -1.05, 0.35],
  ];
  lysoPositions.forEach(([x, y, z], idx) => {
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.16 + idx * 0.015, 20, 18), lysoMat);
    sphere.position.set(x, y, z);
    lysoGroup.add(sphere);
  });
  registerPart(root, parts, {
    id: 'lysosome',
    label: 'Lysosomes',
    category: 'Waste Digestion',
    description: 'Acidic vesicles packed with hydrolytic enzymes that break down worn-out organelles (autophagy) and engulfed pathogens.',
    examTip: 'Lysosomes maintain an acidic interior (~pH 4.5–5.0) so leaked enzymes do not digest the neutral cytoplasm.',
    color: '#dc2626',
    group: lysoGroup,
    explodeVector: [0.65, -0.85, 1.35],
    anchorLocal: [0.55, -0.72, 0.95],
  });

  animated.push({ obj: nucleolus, kind: 'pulse', speed: 1.4 });

  return {
    root,
    parts,
    animatedObjects: animated,
    defaultCameraPos: [0.6, 3.2, 5.1],
    disciplineTag: 'Cell Biology · 3D Explorer',
    defaultQuiz: [
      {
        question: 'Which organelle generates most of the cell’s ATP via aerobic respiration?',
        options: ['Golgi apparatus', 'Mitochondrion', 'Lysosome', 'Nucleolus'],
        correctIndex: 1,
        explanation: 'Mitochondria carry out the Krebs cycle and oxidative phosphorylation along their folded inner cristae to produce ATP.',
      },
      {
        question: 'What is the primary role of the Golgi apparatus?',
        options: [
          'Storing chromosomal DNA',
          'Modifying, sorting, and packaging proteins into vesicles',
          'Synthesizing rRNA subunits',
          'Controlling osmosis across the cell wall',
        ],
        correctIndex: 1,
        explanation: 'The Golgi receives raw proteins from the ER at its cis face, modifies them, and packages them into transport vesicles.',
      },
      {
        question: 'Why are ribosomes studded along the Rough Endoplasmic Reticulum?',
        options: [
          'To digest old organelles with acid enzymes',
          'To translate mRNA into proteins bound for membranes or secretion',
          'To pump sodium ions out of the cell',
          'To store cellular glycogen',
        ],
        correctIndex: 1,
        explanation: 'Ribosomes on the Rough ER synthesize polypeptide chains directly into the ER lumen for folding and transport.',
      },
    ],
  };
}

/** 2. 3D HUMAN HEART & CHAMBERS ATLAS (Anatomy / Medicine / Physiology) */
function buildHeart3D(root: THREE.Group, parts: BuiltPartEntry[], animated: Built3DSceneResult['animatedObjects']): Built3DSceneResult {
  // Left & Right Ventricular Myocardium (sculpted asymmetric twin lobes)
  const leftVentricleGroup = new THREE.Group();
  const lvMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 32, 26),
    makeStandardMaterial('#b91c1c', { roughness: 0.38, metalness: 0.05 })
  );
  lvMesh.scale.set(0.86, 1.32, 0.85);
  lvMesh.position.set(0.32, -0.45, 0.05);
  lvMesh.rotation.z = -0.22;
  // Coronary artery line over anterior wall
  const coronaryCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.02, 0.35, 0.72),
    new THREE.Vector3(0.18, -0.15, 0.84),
    new THREE.Vector3(0.38, -0.78, 0.72),
    new THREE.Vector3(0.28, -1.32, 0.42),
  ]);
  const coronary = new THREE.Mesh(
    new THREE.TubeGeometry(coronaryCurve, 28, 0.036, 8, false),
    makeStandardMaterial('#ef4444', { roughness: 0.34 })
  );
  leftVentricleGroup.add(lvMesh, coronary);
  registerPart(root, parts, {
    id: 'left_ventricle',
    label: 'Left Ventricle',
    category: 'Systemic Pump',
    description: 'Thickest muscular chamber of the heart—generates high pressure to pump oxygenated blood through the aortic valve to the entire body.',
    examTip: 'The left ventricular wall is ~3× thicker than the right ventricle because systemic resistance is much higher than pulmonary resistance.',
    color: '#b91c1c',
    group: leftVentricleGroup,
    explodeVector: [1.1, -0.65, 0.45],
    anchorLocal: [0.65, -0.65, 0.55],
  });

  const rightVentricleGroup = new THREE.Group();
  const rvMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.85, 32, 26),
    makeStandardMaterial('#dc2626', { roughness: 0.42, metalness: 0.05 })
  );
  rvMesh.scale.set(0.82, 1.12, 0.78);
  rvMesh.position.set(-0.45, -0.32, 0.2);
  rvMesh.rotation.z = 0.16;
  rightVentricleGroup.add(rvMesh);
  registerPart(root, parts, {
    id: 'right_ventricle',
    label: 'Right Ventricle',
    category: 'Pulmonary Pump',
    description: 'Receives deoxygenated blood from the right atrium through the tricuspid valve and pumps it into the pulmonary trunk toward the lungs.',
    examTip: 'Low-pressure crescent-shaped pump—only pushes blood across the short pulmonary circuit.',
    color: '#dc2626',
    group: rightVentricleGroup,
    explodeVector: [-1.15, -0.55, 0.65],
    anchorLocal: [-0.65, -0.45, 0.62],
  });

  // Left & Right Atria
  const atriaGroup = new THREE.Group();
  const ra = new THREE.Mesh(
    new THREE.SphereGeometry(0.56, 26, 22),
    makeStandardMaterial('#2563eb', { roughness: 0.4 })
  );
  ra.position.set(-0.78, 0.58, 0.02);
  const la = new THREE.Mesh(
    new THREE.SphereGeometry(0.54, 26, 22),
    makeStandardMaterial('#e11d48', { roughness: 0.38 })
  );
  la.position.set(0.68, 0.62, -0.25);
  atriaGroup.add(ra, la);
  registerPart(root, parts, {
    id: 'atria',
    label: 'Right & Left Atria',
    category: 'Receiving Chambers',
    description: 'Upper thin-walled chambers: the Right Atrium (blue) receives venous blood from the body & houses the SA node pacemaker; the Left Atrium (crimson) receives oxygenated blood from pulmonary veins.',
    examTip: 'The sinoatrial (SA) node in the right atrium sets normal sinus rhythm (~60–100 bpm).',
    color: '#e11d48',
    group: atriaGroup,
    explodeVector: [0, 0.75, -0.95],
    anchorLocal: [-0.82, 0.68, 0.25],
  });

  // Aortic Arch + 3 Superior Branches
  const aortaGroup = new THREE.Group();
  const aortaMat = makeStandardMaterial('#ef4444', { roughness: 0.34, metalness: 0.08 });
  const archCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.08, 0.45, 0.02),
    new THREE.Vector3(0.18, 1.38, 0.06),
    new THREE.Vector3(0.58, 1.78, -0.1),
    new THREE.Vector3(0.82, 1.32, -0.45),
    new THREE.Vector3(0.66, -0.95, -0.68),
  ]);
  const archMesh = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 44, 0.22, 18, false), aortaMat);
  // 3 branches: brachiocephalic, left common carotid, left subclavian
  [
    [0.24, 1.85, -0.02, -0.12],
    [0.44, 1.94, -0.08, 0.04],
    [0.64, 1.86, -0.16, 0.16],
  ].forEach(([x, y, z, tilt]) => {
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.082, 0.56, 14), aortaMat);
    branch.position.set(x, y, z);
    branch.rotation.z = tilt;
    aortaGroup.add(branch);
  });
  aortaGroup.add(archMesh);
  registerPart(root, parts, {
    id: 'aorta',
    label: 'Aorta & Aortic Arch',
    category: 'Systemic Artery',
    description: 'Largest elastic artery in the body. Distributes oxygen-rich blood from the left ventricle to the head, upper limbs, and descending systemic circulation.',
    examTip: 'Recall the 3 arch branches in order: Brachiocephalic trunk, Left common carotid, Left subclavian.',
    color: '#ef4444',
    group: aortaGroup,
    explodeVector: [0.45, 1.35, -0.35],
    anchorLocal: [0.45, 1.72, 0.0],
  });

  // Superior & Inferior Vena Cava
  const venaGroup = new THREE.Group();
  const veinMat = makeStandardMaterial('#1d4ed8', { roughness: 0.4, metalness: 0.06 });
  const svc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 1.15, 18), veinMat);
  svc.position.set(-0.92, 1.32, -0.08);
  const ivc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.95, 18), veinMat);
  ivc.position.set(-0.85, -0.78, -0.32);
  venaGroup.add(svc, ivc);
  registerPart(root, parts, {
    id: 'vena_cava',
    label: 'Superior & Inferior Vena Cava',
    category: 'Systemic Veins',
    description: 'Major low-pressure veins returning deoxygenated blood from the upper and lower body directly into the right atrium.',
    examTip: 'Superior vena cava drains head/arms; Inferior vena cava drains trunk/abdomen/legs.',
    color: '#1d4ed8',
    group: venaGroup,
    explodeVector: [-1.25, 0.95, -0.45],
    anchorLocal: [-0.95, 1.4, 0.05],
  });

  // Pulmonary Trunk & Arteries
  const pulmGroup = new THREE.Group();
  const pulmMat = makeStandardMaterial('#3b82f6', { roughness: 0.36 });
  const pulmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.25, 0.25, 0.42),
    new THREE.Vector3(-0.18, 0.95, 0.48),
    new THREE.Vector3(0.32, 1.18, 0.28),
    new THREE.Vector3(1.12, 1.08, 0.06),
  ]);
  const pulmMain = new THREE.Mesh(new THREE.TubeGeometry(pulmCurve, 32, 0.17, 14, false), pulmMat);
  const pulmLeftBranch = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.85, 14), pulmMat);
  pulmLeftBranch.position.set(-0.52, 1.08, 0.22);
  pulmLeftBranch.rotation.z = Math.PI / 2 - 0.18;
  pulmGroup.add(pulmMain, pulmLeftBranch);
  registerPart(root, parts, {
    id: 'pulmonary_artery',
    label: 'Pulmonary Artery Trunk',
    category: 'Pulmonary Vessel',
    description: 'Carries deoxygenated blood AWAY from the right ventricle to the left and right lungs for gas exchange.',
    examTip: 'Classic exam trap: Arteries carry blood AWAY from the heart—pulmonary arteries carry DEOXYGENATED blood!',
    color: '#3b82f6',
    group: pulmGroup,
    explodeVector: [0, 0.85, 1.35],
    anchorLocal: [0.05, 1.02, 0.56],
  });

  animated.push({ obj: root, kind: 'pulse', speed: 2.3 });

  return {
    root,
    parts,
    animatedObjects: animated,
    defaultCameraPos: [0.4, 0.9, 5.4],
    disciplineTag: 'Human Anatomy · 3D Heart Atlas',
    defaultQuiz: [
      {
        question: 'Which heart chamber has the thickest muscular wall and why?',
        options: [
          'Right atrium, because it initiates the heartbeat',
          'Right ventricle, to pump blood to the lungs',
          'Left ventricle, to overcome high systemic vascular resistance',
          'Left atrium, to receive pulmonary venous blood',
        ],
        correctIndex: 2,
        explanation: 'The left ventricle must pump oxygenated blood through the entire systemic circulation, requiring roughly 3× the wall thickness of the right ventricle.',
      },
      {
        question: 'Which vessel carries DEOXYGENATED blood away from the heart?',
        options: ['Aorta', 'Pulmonary artery', 'Pulmonary vein', 'Coronary artery'],
        correctIndex: 1,
        explanation: 'Arteries always carry blood away from the heart; the pulmonary artery takes deoxygenated blood from the right ventricle to the lungs.',
      },
    ],
  };
}

/** 3. 3D DNA DOUBLE HELIX (Molecular Biology / Genetics / Biochemistry) */
function buildDna3D(root: THREE.Group, parts: BuiltPartEntry[], animated: Built3DSceneResult['animatedObjects']): Built3DSceneResult {
  const strandAGroup = new THREE.Group();
  const strandBGroup = new THREE.Group();
  const atGroup = new THREE.Group();
  const gcGroup = new THREE.Group();

  const ptsA: THREE.Vector3[] = [];
  const ptsB: THREE.Vector3[] = [];
  const turns = 1.65;
  const height = 4.2;
  const radius = 0.92;
  const steps = 48;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * Math.PI * 2 * turns;
    const y = (t - 0.5) * height;
    ptsA.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
    ptsB.push(new THREE.Vector3(Math.cos(angle + Math.PI) * radius, y, Math.sin(angle + Math.PI) * radius));
  }

  const backboneAMat = makeStandardMaterial('#2563eb', { roughness: 0.32, metalness: 0.14 });
  const backboneBMat = makeStandardMaterial('#0f766e', { roughness: 0.32, metalness: 0.14 });
  strandAGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsA), 72, 0.095, 14, false), backboneAMat));
  strandBGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsB), 72, 0.095, 14, false), backboneBMat));

  // Phosphate nodes along backbones
  const phosMat = makeStandardMaterial('#f59e0b', { roughness: 0.3, metalness: 0.2 });
  for (let i = 2; i < steps; i += 4) {
    const pA = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), phosMat);
    pA.position.copy(ptsA[i]);
    strandAGroup.add(pA);
    const pB = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), phosMat);
    pB.position.copy(ptsB[i]);
    strandBGroup.add(pB);
  }

  // Complementary Base Pairs (11 rungs)
  const rungCount = 11;
  const matA = makeStandardMaterial('#dc2626', { roughness: 0.36 });
  const matT = makeStandardMaterial('#f59e0b', { roughness: 0.36 });
  const matG = makeStandardMaterial('#10b981', { roughness: 0.36 });
  const matC = makeStandardMaterial('#7c3aed', { roughness: 0.36 });

  for (let r = 0; r < rungCount; r++) {
    const idx = Math.round(((r + 0.5) / rungCount) * steps);
    const a = ptsA[idx];
    const b = ptsB[idx];
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const dir = new THREE.Vector3().subVectors(b, a);
    const halfLen = dir.length() * 0.46;
    const isAT = r % 2 === 0;

    const leftHalf = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, halfLen, 12), isAT ? matA : matG);
    const rightHalf = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, halfLen, 12), isAT ? matT : matC);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    leftHalf.quaternion.copy(q);
    rightHalf.quaternion.copy(q);
    leftHalf.position.lerpVectors(a, mid, 0.5);
    rightHalf.position.lerpVectors(mid, b, 0.5);

    const hBond = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 12, 10),
      makeStandardMaterial('#e2e8f0', { roughness: 0.3, metalness: 0.2 })
    );
    hBond.position.copy(mid);

    const targetGroup = isAT ? atGroup : gcGroup;
    targetGroup.add(leftHalf, rightHalf, hBond);
  }

  registerPart(root, parts, {
    id: 'strand_53',
    label: '5′ → 3′ Sugar-Phosphate Backbone',
    category: 'Leading Strand',
    description: 'Alternating deoxyribose sugar and phosphate groups linked by strong covalent phosphodiester bonds running 5′ to 3′.',
    examTip: 'DNA polymerase can ONLY synthesize new DNA in the 5′ → 3′ direction.',
    color: '#2563eb',
    group: strandAGroup,
    explodeVector: [-1.15, 0, 0.45],
    anchorLocal: [-0.95, 1.15, 0.2],
  });
  registerPart(root, parts, {
    id: 'strand_35',
    label: '3′ → 5′ Antiparallel Backbone',
    category: 'Complementary Strand',
    description: 'Runs in the opposite chemical polarity (antiparallel) to stabilize base-pair hydrogen bonding across the major and minor grooves.',
    examTip: 'Antiparallel orientation causes continuous leading-strand synthesis and discontinuous Okazaki fragments on the lagging strand.',
    color: '#0f766e',
    group: strandBGroup,
    explodeVector: [1.15, 0, -0.45],
    anchorLocal: [0.95, -0.95, -0.2],
  });
  registerPart(root, parts, {
    id: 'base_at',
    label: 'Adenine – Thymine (A=T) Pairs',
    category: '2 Hydrogen Bonds',
    description: 'Purine Adenine (red) pairs exclusively with Pyrimidine Thymine (gold) via 2 hydrogen bonds (Chargaff’s Rule: %A = %T).',
    examTip: 'AT-rich regions melt/unzip at lower temperatures because they have 2 H-bonds instead of 3.',
    color: '#dc2626',
    group: atGroup,
    explodeVector: [0, 0.65, 1.1],
    anchorLocal: [0, 0.8, 0.35],
  });
  registerPart(root, parts, {
    id: 'base_gc',
    label: 'Guanine – Cytosine (G≡C) Pairs',
    category: '3 Hydrogen Bonds',
    description: 'Purine Guanine (emerald) pairs exclusively with Pyrimidine Cytosine (violet) via 3 hydrogen bonds, conferring higher thermal stability.',
    examTip: 'Use Chargaff’s math: if a DNA sample is 20% Guanine, it is 20% Cytosine and 30% each of Adenine & Thymine.',
    color: '#10b981',
    group: gcGroup,
    explodeVector: [0, -0.65, -1.1],
    anchorLocal: [0, -0.45, -0.35],
  });

  animated.push({ obj: root, kind: 'spin', speed: 0.25, axis: 'y' });

  return {
    root,
    parts,
    animatedObjects: animated,
    defaultCameraPos: [0.5, 0.4, 5.6],
    disciplineTag: 'Genetics & Biochemistry · 3D DNA',
    defaultQuiz: [
      {
        question: 'If a double-stranded DNA molecule contains 22% Cytosine, what percentage is Adenine?',
        options: ['22%', '28%', '44%', '56%'],
        correctIndex: 1,
        explanation: 'By Chargaff’s Rule, C = G = 22% (44% total). The remaining 56% splits equally between A and T, so A = 28%.',
      },
      {
        question: 'Why do G≡C base pairs increase DNA melting temperature compared to A=T pairs?',
        options: [
          'They are joined by covalent peptide bonds',
          'They form 3 hydrogen bonds instead of 2',
          'They are located on the outside of the helix',
          'They contain ribose instead of deoxyribose',
        ],
        correctIndex: 1,
        explanation: 'Three hydrogen bonds between Guanine and Cytosine require more thermal energy to denature than the two hydrogen bonds of A=T.',
      },
    ],
  };
}

/** 4. 3D HUMAN BODY / TORSO ATLAS (Anatomy & Physiology — inspired by user's 3D Atlas screenshot) */
function buildAnatomyBody3D(root: THREE.Group, parts: BuiltPartEntry[]): Built3DSceneResult {
  // Translucent Body Silhouette + Spine/Ribcage
  const skeletonGroup = new THREE.Group();
  const boneMat = makeStandardMaterial('#e2e8f0', { roughness: 0.45, metalness: 0.05 });
  // Spine vertebrae stack
  for (let i = 0; i < 11; i++) {
    const v = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.19, 12), boneMat);
    v.position.set(0, -1.25 + i * 0.25, -0.45);
    skeletonGroup.add(v);
  }
  // Ribcage curved arches (6 bilateral pairs)
  for (let r = 0; r < 6; r++) {
    const y = 1.05 - r * 0.26;
    const width = 0.85 + Math.sin((r / 5) * Math.PI) * 0.24;
    for (const side of [-1, 1]) {
      const ribCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, y, -0.42),
        new THREE.Vector3(side * width, y - 0.04, -0.02),
        new THREE.Vector3(side * (width * 0.55), y - 0.1, 0.48),
      ]);
      skeletonGroup.add(new THREE.Mesh(new THREE.TubeGeometry(ribCurve, 20, 0.035, 8, false), boneMat));
    }
  }
  // Sternum plate
  const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.12, 0.07), boneMat);
  sternum.position.set(0, 0.42, 0.54);
  skeletonGroup.add(sternum);
  registerPart(root, parts, {
    id: 'thoracic_cage',
    label: 'Ribcage & Thoracic Spine',
    category: 'Skeletal System',
    description: '12 pairs of ribs, sternum, and thoracic vertebrae forming a protective dynamic cage that expands during inhalation.',
    examTip: 'True ribs (1–7) attach directly to the sternum; false ribs (8–10) attach indirectly; floating ribs (11–12) do not attach anteriorly.',
    color: '#94a3b8',
    group: skeletonGroup,
    explodeVector: [0, 0.35, -1.35],
    anchorLocal: [-0.92, 0.72, -0.15],
  });

  // Brain & Cranial Vault
  const brainGroup = new THREE.Group();
  const brainMat = makeStandardMaterial('#f472b6', { roughness: 0.48, metalness: 0.02 });
  const leftHemi = new THREE.Mesh(new THREE.SphereGeometry(0.38, 22, 18), brainMat);
  leftHemi.scale.set(0.8, 0.92, 1.12);
  leftHemi.position.set(-0.2, 2.02, -0.06);
  const rightHemi = new THREE.Mesh(new THREE.SphereGeometry(0.38, 22, 18), brainMat);
  rightHemi.scale.set(0.8, 0.92, 1.12);
  rightHemi.position.set(0.2, 2.02, -0.06);
  const brainstem = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.46, 14), makeStandardMaterial('#fbcfe8', { roughness: 0.45 }));
  brainstem.position.set(0, 1.56, -0.22);
  brainGroup.add(leftHemi, rightHemi, brainstem);
  registerPart(root, parts, {
    id: 'brain_cns',
    label: 'Brain & Brainstem',
    category: 'Nervous System',
    description: 'Cerebral hemispheres process cognition, sensation, and voluntary movement; the brainstem governs breathing, heart rate, and reflexes.',
    examTip: 'Medulla oblongata controls involuntary vital centers (respiration & blood pressure).',
    color: '#ec4899',
    group: brainGroup,
    explodeVector: [0, 1.35, 0],
    anchorLocal: [0, 2.18, 0.25],
  });

  // Respiratory System (Trachea + Paired Lungs)
  const lungsGroup = new THREE.Group();
  const lungMat = makeStandardMaterial('#fb7185', { roughness: 0.46, metalness: 0.03 });
  const trachea = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.65, 14), makeStandardMaterial('#cbd5e1', { roughness: 0.4 }));
  trachea.position.set(0, 1.16, 0.02);
  const rightLung = new THREE.Mesh(new THREE.CapsuleGeometry(0.33, 0.66, 14, 20), lungMat);
  rightLung.position.set(-0.5, 0.48, 0.02);
  rightLung.rotation.z = 0.08;
  const leftLung = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.62, 14, 20), lungMat);
  leftLung.position.set(0.5, 0.48, 0.02);
  leftLung.rotation.z = -0.08;
  lungsGroup.add(trachea, rightLung, leftLung);
  registerPart(root, parts, {
    id: 'lungs',
    label: 'Lungs & Trachea',
    category: 'Respiratory System',
    description: 'Spongy paired organs containing millions of alveoli where O₂ diffuses into pulmonary capillaries and CO₂ is exhaled.',
    examTip: 'Right lung has 3 lobes; Left lung has 2 lobes plus the cardiac notch to accommodate the heart.',
    color: '#fb7185',
    group: lungsGroup,
    explodeVector: [1.4, 0.5, 0.55],
    anchorLocal: [0.65, 0.65, 0.35],
  });

  // Heart nestled in mediastinum
  const heartGroup = new THREE.Group();
  const heartBody = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 22, 18),
    makeStandardMaterial('#dc2626', { roughness: 0.35, metalness: 0.08 })
  );
  heartBody.scale.set(0.88, 1.18, 0.85);
  heartBody.position.set(0.08, 0.34, 0.22);
  heartBody.rotation.z = -0.22;
  heartGroup.add(heartBody);
  registerPart(root, parts, {
    id: 'heart_organ',
    label: 'Heart (Mediastinum)',
    category: 'Cardiovascular System',
    description: 'Four-chambered muscular pump positioned slightly left of midline between the lungs, driving both pulmonary and systemic circulation.',
    examTip: 'Apex beat is normally palpated at the left 5th intercostal space along the midclavicular line.',
    color: '#dc2626',
    group: heartGroup,
    explodeVector: [0, 0.25, 1.45],
    anchorLocal: [0.08, 0.38, 0.48],
  });

  // Digestive Organs (Liver + Stomach)
  const digestGroup = new THREE.Group();
  const liver = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 0.85, 22),
    makeStandardMaterial('#92400e', { roughness: 0.42, metalness: 0.05 })
  );
  liver.rotation.z = -Math.PI / 2.25;
  liver.scale.set(0.85, 1, 0.65);
  liver.position.set(-0.28, -0.35, 0.14);
  const stomach = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.22, 0.38, 12, 18),
    makeStandardMaterial('#f59e0b', { roughness: 0.45 })
  );
  stomach.position.set(0.38, -0.5, 0.1);
  stomach.rotation.z = 0.55;
  digestGroup.add(liver, stomach);
  registerPart(root, parts, {
    id: 'digestive_organs',
    label: 'Liver & Stomach',
    category: 'Digestive & Metabolic',
    description: 'Liver (upper right) produces bile, detoxifies blood, and stores glycogen; Stomach (upper left) secretes HCl & pepsin to begin protein digestion.',
    examTip: 'Hepatic portal vein delivers nutrient-rich blood straight from the GI tract to the liver before systemic circulation.',
    color: '#b45309',
    group: digestGroup,
    explodeVector: [-1.3, -0.75, 0.65],
    anchorLocal: [-0.38, -0.42, 0.42],
  });

  // Kidneys (Paired retroperitoneal organs)
  const kidneyGroup = new THREE.Group();
  const kidMat = makeStandardMaterial('#7c2d12', { roughness: 0.42 });
  for (const side of [-1, 1]) {
    const k = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.24, 12, 16), kidMat);
    k.position.set(side * 0.44, -0.95 + (side === -1 ? -0.08 : 0.04), -0.22);
    k.rotation.z = side * 0.15;
    kidneyGroup.add(k);
  }
  registerPart(root, parts, {
    id: 'kidneys',
    label: 'Kidneys (Renal System)',
    category: 'Excretory System',
    description: 'Paired retroperitoneal organs housing ~1 million nephrons each to filter blood plasma, regulate electrolytes, and maintain water/pH homeostasis.',
    examTip: 'The right kidney sits slightly lower than the left kidney due to the large right lobe of the liver above it.',
    color: '#7c2d12',
    group: kidneyGroup,
    explodeVector: [0.55, -1.25, -0.85],
    anchorLocal: [0.46, -0.95, -0.15],
  });

  return {
    root,
    parts,
    animatedObjects: [],
    defaultCameraPos: [0.8, 0.7, 5.9],
    disciplineTag: 'Human Anatomy · 3D Body Atlas',
    defaultQuiz: [
      {
        question: 'Why does the right kidney sit slightly lower than the left kidney?',
        options: [
          'Because the heart presses down on the right side',
          'Because of the space occupied by the large right lobe of the liver',
          'Because the left lung has fewer lobes',
          'Because the stomach sits on the right side',
        ],
        correctIndex: 1,
        explanation: 'The large liver occupies the upper right abdominal quadrant, displacing the right kidney slightly inferiorly.',
      },
      {
        question: 'Which lung contains the cardiac notch and has only two lobes?',
        options: ['Right lung', 'Left lung', 'Both lungs equally', 'Neither lung'],
        correctIndex: 1,
        explanation: 'The left lung has 2 lobes (superior and inferior) and a cardiac notch to leave room for the heart’s apex.',
      },
    ],
  };
}

/** 5. BOHR ATOM & ELECTRON SHELLS (Chemistry / Physics) */
function buildAtomBohr3D(
  root: THREE.Group,
  parts: BuiltPartEntry[],
  animated: Built3DSceneResult['animatedObjects'],
  formula?: string
): Built3DSceneResult {
  const f = (formula || 'C').trim();
  const atomicMap: Record<string, { name: string; shells: number[] }> = {
    H: { name: 'Hydrogen (Z=1)', shells: [1] },
    He: { name: 'Helium (Z=2)', shells: [2] },
    Li: { name: 'Lithium (Z=3)', shells: [2, 1] },
    C: { name: 'Carbon (Z=6)', shells: [2, 4] },
    N: { name: 'Nitrogen (Z=7)', shells: [2, 5] },
    O: { name: 'Oxygen (Z=8)', shells: [2, 6] },
    Na: { name: 'Sodium (Z=11)', shells: [2, 8, 1] },
    Cl: { name: 'Chlorine (Z=17)', shells: [2, 8, 7] },
  };
  const info = atomicMap[f] || { name: `${f} Atom`, shells: [2, 4] };

  // Nucleus cluster (protons + neutrons)
  const nucGroup = new THREE.Group();
  const pMat = makeStandardMaterial('#dc2626', { roughness: 0.3, metalness: 0.2 });
  const nMat = makeStandardMaterial('#475569', { roughness: 0.36, metalness: 0.16 });
  const clusterPts: Array<[number, number, number]> = [
    [0, 0, 0], [0.22, 0.12, 0.1], [-0.22, -0.1, 0.12], [0.1, -0.22, -0.1],
    [-0.12, 0.22, -0.12], [0.14, 0.08, -0.22], [-0.14, -0.14, -0.18], [0, 0.18, 0.22],
  ];
  clusterPts.forEach(([x, y, z], idx) => {
    const nucleon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), idx % 2 === 0 ? pMat : nMat);
    nucleon.position.set(x, y, z);
    nucGroup.add(nucleon);
  });
  registerPart(root, parts, {
    id: 'nucleus_atom',
    label: `Atomic Nucleus (${info.name})`,
    category: 'Protons & Neutrons',
    description: 'Positively charged dense core holding protons (+1) and neutral neutrons (0). Contains over 99.9% of the atom’s mass.',
    examTip: 'Atomic Number (Z) = number of protons; Mass Number (A) = protons + neutrons.',
    color: '#dc2626',
    group: nucGroup,
    explodeVector: [0, 0.9, 0],
    anchorLocal: [0, 0.35, 0.35],
  });

  const shellNames = ['K-Shell (n=1)', 'L-Shell (n=2)', 'M-Shell (n=3)'];
  const shellColors = ['#2563eb', '#f59e0b', '#10b981'];

  info.shells.forEach((count, sIdx) => {
    const shellGroup = new THREE.Group();
    const radius = 1.15 + sIdx * 0.65;
    const tiltX = sIdx * 0.55;
    const tiltZ = sIdx * 0.4;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.022, 12, 72),
      makeStandardMaterial(shellColors[sIdx % shellColors.length], { roughness: 0.35, metalness: 0.25, transparent: true, opacity: 0.65 })
    );
    shellGroup.add(ring);

    const orbitPivot = new THREE.Group();
    for (let e = 0; e < count; e++) {
      const angle = (e / count) * Math.PI * 2;
      const electron = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 16, 14),
        makeStandardMaterial(shellColors[sIdx % shellColors.length], {
          roughness: 0.25,
          metalness: 0.3,
          emissive: shellColors[sIdx % shellColors.length],
          emissiveIntensity: 0.35,
        })
      );
      electron.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      orbitPivot.add(electron);
    }
    shellGroup.add(orbitPivot);
    shellGroup.rotation.set(tiltX, 0.25 * sIdx, tiltZ);
    animated.push({ obj: orbitPivot, kind: 'spin', speed: 0.75 - sIdx * 0.16, axis: 'z' });

    const isValence = sIdx === info.shells.length - 1;
    registerPart(root, parts, {
      id: `shell_${sIdx + 1}`,
      label: `${shellNames[sIdx] || `Shell n=${sIdx + 1}`} (${count}e⁻)`,
      category: isValence ? 'Valence Shell' : 'Inner Core Shell',
      description: isValence
        ? `Outermost valence shell holding ${count} electron${count === 1 ? '' : 's'}—determines chemical reactivity and covalent/ionic bonding behavior.`
        : `Completed inner energy shell holding ${count} electrons (2n² maximum capacity rule).`,
      examTip: 'Maximum electrons in shell n = 2n² (2, 8, 18, 32). Atoms react to reach a stable valence octet.',
      color: shellColors[sIdx % shellColors.length],
      group: shellGroup,
      explodeVector: [0, (sIdx - 0.5) * -0.9, (sIdx + 1) * 0.65],
      anchorLocal: [radius * 0.85, 0.2 * sIdx, 0.3],
    });
  });

  return {
    root,
    parts,
    animatedObjects: animated,
    defaultCameraPos: [0.8, 1.4, 5.4],
    disciplineTag: 'Atomic Chemistry · 3D Bohr Model',
    defaultQuiz: [
      {
        question: 'Which electrons primarily determine how an atom forms chemical bonds?',
        options: ['Inner K-shell electrons', 'Valence (outermost) shell electrons', 'Nuclear protons', 'Neutrons'],
        correctIndex: 1,
        explanation: 'Valence electrons in the outermost energy shell participate in ionic transfer or covalent sharing.',
      },
      {
        question: 'According to the 2n² rule, what is the maximum electron capacity of the L-shell (n = 2)?',
        options: ['2', '6', '8', '18'],
        correctIndex: 2,
        explanation: 'For n = 2, 2(2²) = 2 × 4 = 8 electrons maximum.',
      },
    ],
  };
}

/** 6. 3D MOLECULAR GEOMETRY (H2O, CH4, CO2, NH3, C6H6) */
function buildMolecule3D(root: THREE.Group, parts: BuiltPartEntry[], formula?: string): Built3DSceneResult {
  const f = (formula || 'H2O').toUpperCase().replace(/\s+/g, '');
  interface AtomSpec { id: string; label: string; color: string; r: number; pos: [number, number, number]; desc: string }
  let atoms: AtomSpec[] = [];
  let bonds: Array<[number, number, number]> = []; // [idxA, idxB, order]
  let titleTag = 'VSEPR Geometry';

  if (f.includes('CH4') || f.includes('METHANE')) {
    titleTag = 'Tetrahedral · 109.5°';
    const d = 1.15;
    atoms = [
      { id: 'c1', label: 'Central Carbon (C)', color: '#334155', r: 0.44, pos: [0, 0, 0], desc: 'sp³ hybridized carbon with 4 equivalent sigma bonds arranged tetrahedrally.' },
      { id: 'h1', label: 'Hydrogen (H₁)', color: '#e2e8f0', r: 0.28, pos: [d, d, d], desc: 'Terminal hydrogen covalently sharing 1 electron pair.' },
      { id: 'h2', label: 'Hydrogen (H₂)', color: '#e2e8f0', r: 0.28, pos: [-d, -d, d], desc: 'Terminal hydrogen at 109.5° bond angle.' },
      { id: 'h3', label: 'Hydrogen (H₃)', color: '#e2e8f0', r: 0.28, pos: [-d, d, -d], desc: 'Terminal hydrogen minimizing electron-pair repulsion.' },
      { id: 'h4', label: 'Hydrogen (H₄)', color: '#e2e8f0', r: 0.28, pos: [d, -d, -d], desc: 'Terminal hydrogen creating symmetric nonpolar dipole balance.' },
    ];
    bonds = [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]];
  } else if (f.includes('CO2') || f.includes('CARBON')) {
    titleTag = 'Linear · 180°';
    atoms = [
      { id: 'c1', label: 'Central Carbon (C)', color: '#334155', r: 0.42, pos: [0, 0, 0], desc: 'sp hybridized carbon with zero lone pairs—forces a strict 180° linear shape.' },
      { id: 'o1', label: 'Oxygen (O₁)', color: '#dc2626', r: 0.4, pos: [-1.55, 0, 0], desc: 'Electronegative oxygen double-bonded (1 σ + 1 π bond) to carbon.' },
      { id: 'o2', label: 'Oxygen (O₂)', color: '#dc2626', r: 0.4, pos: [1.55, 0, 0], desc: 'Opposite dipole cancels out O₁, making CO₂ a nonpolar molecule overall.' },
    ];
    bonds = [[0, 1, 2], [0, 2, 2]];
  } else if (f.includes('NH3') || f.includes('AMMONIA')) {
    titleTag = 'Trigonal Pyramidal · 107°';
    atoms = [
      { id: 'n1', label: 'Central Nitrogen (N)', color: '#2563eb', r: 0.44, pos: [0, 0.42, 0], desc: 'Carries 1 unshared lone pair on top that pushes the 3 N–H bonds down to 107°.' },
      { id: 'h1', label: 'Hydrogen (H₁)', color: '#e2e8f0', r: 0.28, pos: [1.18, -0.35, 0], desc: 'Polar N–H bond contributing to strong hydrogen bonding.' },
      { id: 'h2', label: 'Hydrogen (H₂)', color: '#e2e8f0', r: 0.28, pos: [-0.59, -0.35, 1.02], desc: 'Polar N–H bond at 107°.' },
      { id: 'h3', label: 'Hydrogen (H₃)', color: '#e2e8f0', r: 0.28, pos: [-0.59, -0.35, -1.02], desc: 'Polar N–H bond making NH₃ strongly polar.' },
    ];
    bonds = [[0, 1, 1], [0, 2, 1], [0, 3, 1]];
  } else {
    // Default H2O with visible lone-pair electron clouds!
    titleTag = 'Bent / V-Shaped · 104.5°';
    const halfAngle = THREE.MathUtils.degToRad(104.5 / 2);
    const len = 1.48;
    atoms = [
      { id: 'o1', label: 'Oxygen Atom (δ⁻)', color: '#dc2626', r: 0.48, pos: [0, 0.35, 0], desc: 'Highly electronegative oxygen with TWO lone electron pairs that compress the H–O–H bond angle from 109.5° down to 104.5°.' },
      { id: 'h1', label: 'Hydrogen H₁ (δ⁺)', color: '#e2e8f0', r: 0.3, pos: [-Math.sin(halfAngle) * len, 0.35 - Math.cos(halfAngle) * len, 0], desc: 'Partially positive hydrogen capable of forming hydrogen bonds with neighboring water molecules.' },
      { id: 'h2', label: 'Hydrogen H₂ (δ⁺)', color: '#e2e8f0', r: 0.3, pos: [Math.sin(halfAngle) * len, 0.35 - Math.cos(halfAngle) * len, 0], desc: 'Creates an asymmetric net molecular dipole, making water the universal polar solvent.' },
    ];
    bonds = [[0, 1, 1], [0, 2, 1]];

    // Lone pair clouds on Oxygen
    const lpGroup = new THREE.Group();
    const lpMat = makeStandardMaterial('#f59e0b', { roughness: 0.35, transparent: true, opacity: 0.42 });
    const lp1 = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 14), lpMat);
    lp1.scale.set(0.75, 1.3, 0.75);
    lp1.position.set(0, 0.92, 0.44);
    lp1.rotation.x = 0.65;
    const lp2 = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 14), lpMat);
    lp2.scale.set(0.75, 1.3, 0.75);
    lp2.position.set(0, 0.92, -0.44);
    lp2.rotation.x = -0.65;
    lpGroup.add(lp1, lp2);
    registerPart(root, parts, {
      id: 'lone_pairs',
      label: '2 Non-Bonding Lone Pairs',
      category: 'VSEPR Repulsion',
      description: 'Lone-pair electrons repel more strongly than bonding pairs, squeezing the H–O–H angle down to 104.5°.',
      examTip: 'Repulsion order: Lone–Lone > Lone–Bond > Bond–Bond.',
      color: '#f59e0b',
      group: lpGroup,
      explodeVector: [0, 1.15, 0],
      anchorLocal: [0, 1.15, 0.45],
    });
  }

  atoms.forEach((a) => {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(a.r, 28, 22),
      makeStandardMaterial(a.color, { roughness: 0.28, metalness: 0.14 })
    );
    mesh.position.set(...a.pos);
    g.add(mesh);
    const v = new THREE.Vector3(...a.pos);
    const ex = v.length() > 0.1 ? v.clone().normalize().multiplyScalar(0.95) : new THREE.Vector3(0, 0.45, 0);
    registerPart(root, parts, {
      id: a.id,
      label: a.label,
      category: titleTag,
      description: a.desc,
      color: a.color,
      group: g,
      explodeVector: [ex.x, ex.y, ex.z],
      anchorLocal: a.pos,
    });
  });

  const bondGroup = new THREE.Group();
  const bondMat = makeStandardMaterial('#94a3b8', { roughness: 0.32, metalness: 0.35 });
  bonds.forEach(([ia, ib, order]) => {
    const va = new THREE.Vector3(...atoms[ia].pos);
    const vb = new THREE.Vector3(...atoms[ib].pos);
    const dir = new THREE.Vector3().subVectors(vb, va);
    const len = dir.length();
    const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const offsets = order === 2 ? [-0.09, 0.09] : [0];
    offsets.forEach((off) => {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, len, 14), bondMat);
      cyl.quaternion.copy(q);
      cyl.position.copy(mid);
      cyl.position.y += off;
      bondGroup.add(cyl);
    });
  });
  registerPart(root, parts, {
    id: 'covalent_bonds',
    label: 'Covalent Bond Axes',
    category: 'Shared Electron Pairs',
    description: `Sigma${bonds.some((b) => b[2] === 2) ? ' & Pi double' : ''} covalent bonds holding the atoms at their minimum-repulsion VSEPR geometry (${titleTag}).`,
    color: '#64748b',
    group: bondGroup,
    explodeVector: [0, -0.75, 0],
    anchorLocal: [0, -0.1, 0.25],
  });

  return {
    root,
    parts,
    animatedObjects: [],
    defaultCameraPos: [0.4, 0.8, 4.8],
    disciplineTag: `Molecular Geometry · ${titleTag}`,
    defaultQuiz: [
      {
        question: 'Why is the bond angle in H₂O (104.5°) smaller than the ideal tetrahedral angle (109.5°)?',
        options: [
          'Hydrogen atoms attract each other magnetically',
          'Oxygen’s two lone pairs exert stronger repulsion than bonding pairs',
          'Water is sp hybridized',
          'Oxygen has no valence electrons',
        ],
        correctIndex: 1,
        explanation: 'Lone-pair–lone-pair and lone-pair–bonding-pair repulsions are stronger than bonding–bonding repulsions, compressing the angle.',
      },
    ],
  };
}

/** 7. 3D CRYSTAL LATTICE (Solid-State Chemistry / Materials Science) */
function buildCrystalLattice3D(root: THREE.Group, parts: BuiltPartEntry[]): Built3DSceneResult {
  const cationGroup = new THREE.Group();
  const anionGroup = new THREE.Group();
  const cageGroup = new THREE.Group();

  const spacing = 1.05;
  const cationMat = makeStandardMaterial('#2563eb', { roughness: 0.28, metalness: 0.24 });
  const anionMat = makeStandardMaterial('#10b981', { roughness: 0.3, metalness: 0.16 });
  const strutMat = makeStandardMaterial('#94a3b8', { roughness: 0.38, metalness: 0.3 });

  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const isCation = (x + y + z + 6) % 2 === 0;
        const sphere = new THREE.Mesh(
          new THREE.SphereGeometry(isCation ? 0.21 : 0.29, 20, 16),
          isCation ? cationMat : anionMat
        );
        sphere.position.set(x * spacing, y * spacing, z * spacing);
        (isCation ? cationGroup : anionGroup).add(sphere);
      }
    }
  }

  // Unit cell wireframe edges
  const boxEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(spacing * 2, spacing * 2, spacing * 2)),
    new THREE.LineBasicMaterial({ color: '#f59e0b' })
  );
  cageGroup.add(boxEdge);
  // Connecting ionic struts on outer faces
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      const rodX = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, spacing * 2, 8), strutMat);
      rodX.rotation.z = Math.PI / 2;
      rodX.position.set(0, a * spacing, b * spacing);
      cageGroup.add(rodX);
    }
  }

  registerPart(root, parts, {
    id: 'cations',
    label: 'Cations (e.g. Na⁺)',
    category: 'Coordination 6',
    description: 'Smaller positively charged metal ions occupying octahedral interstices, each surrounded by 6 opposite-charge neighbors.',
    examTip: 'Strong electrostatic attraction across the entire 3D lattice gives ionic crystals high melting points.',
    color: '#2563eb',
    group: cationGroup,
    explodeVector: [-0.95, 0.55, 0.55],
    anchorLocal: [-spacing, spacing, spacing],
  });
  registerPart(root, parts, {
    id: 'anions',
    label: 'Anions (e.g. Cl⁻)',
    category: 'FCC Sub-Lattice',
    description: 'Larger negatively charged non-metal ions forming a face-centered cubic (FCC) repeating framework.',
    examTip: 'Ionic solids do NOT conduct electricity when solid (ions are fixed), only when molten or aqueous.',
    color: '#10b981',
    group: anionGroup,
    explodeVector: [0.95, -0.55, -0.55],
    anchorLocal: [spacing, 0, spacing],
  });
  registerPart(root, parts, {
    id: 'unit_cell',
    label: 'Cubic Unit Cell Boundary',
    category: 'Repeating Lattice',
    description: 'Smallest repeating geometric box that reproduces the entire macroscopic crystal when translated in X, Y, and Z.',
    color: '#f59e0b',
    group: cageGroup,
    explodeVector: [0, 0.95, 0],
    anchorLocal: [0, spacing, 0],
  });

  return {
    root,
    parts,
    animatedObjects: [],
    defaultCameraPos: [3.2, 2.5, 4.4],
    disciplineTag: 'Solid-State Chemistry · Crystal Lattice',
    defaultQuiz: [
      {
        question: 'Why does solid NaCl not conduct electricity, whereas molten NaCl does?',
        options: [
          'Solid NaCl contains no ions',
          'In the solid crystal, ions are locked in fixed lattice positions and cannot move freely',
          'Melting turns NaCl into a metal',
          'Chloride ions evaporate when melted',
        ],
        correctIndex: 1,
        explanation: 'Electrical conduction requires mobile charge carriers—ions are locked in the solid lattice until melted or dissolved.',
      },
    ],
  };
}

/** 8. 3D ELECTRIC CIRCUIT & ELECTROMAGNET LAB (Physics / Engineering) */
function buildCircuit3D(root: THREE.Group, parts: BuiltPartEntry[], animated: Built3DSceneResult['animatedObjects']): Built3DSceneResult {
  // Grounded Insulated Base Board
  const boardGroup = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.16, 2.9),
    makeStandardMaterial('#1e293b', { roughness: 0.55, metalness: 0.1 })
  );
  base.position.set(0, -0.58, 0);
  boardGroup.add(base);
  registerPart(root, parts, {
    id: 'breadboard',
    label: 'Insulated Circuit Base',
    category: 'Mounting Stage',
    description: 'Non-conductive insulated chassis holding the DC power source, copper conductors, load resistor, and solenoid coil.',
    color: '#475569',
    group: boardGroup,
    explodeVector: [0, -1.0, 0],
    anchorLocal: [0, -0.58, 1.35],
  });

  // DC Battery Source
  const batteryGroup = new THREE.Group();
  const cell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 1.15, 24),
    makeStandardMaterial('#0f172a', { roughness: 0.36, metalness: 0.25 })
  );
  cell.rotation.x = Math.PI / 2;
  const goldCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.33, 0.33, 0.32, 24),
    makeStandardMaterial('#f59e0b', { roughness: 0.28, metalness: 0.5 })
  );
  goldCap.rotation.x = Math.PI / 2;
  goldCap.position.z = 0.44;
  const terminal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.14, 16),
    makeStandardMaterial('#fbbf24', { roughness: 0.25, metalness: 0.7 })
  );
  terminal.rotation.x = Math.PI / 2;
  terminal.position.z = 0.65;
  batteryGroup.add(cell, goldCap, terminal);
  batteryGroup.position.set(-1.55, -0.08, 0);
  registerPart(root, parts, {
    id: 'voltage_source',
    label: 'DC Voltage Source (EMF)',
    category: 'Power Supply',
    description: 'Maintains a potential difference (V) across terminals, doing work to push charge continuously around the closed loop.',
    examTip: 'By Ohm’s Law (V = IR), increasing EMF V increases current I proportionally if resistance R stays constant.',
    color: '#f59e0b',
    group: batteryGroup,
    explodeVector: [-1.1, 0.6, 0],
    anchorLocal: [-1.55, 0.3, 0.35],
  });

  // Helical Solenoid / Inductor Coil
  const coilGroup = new THREE.Group();
  const coilPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 80; i++) {
    const t = i / 80;
    const ang = t * Math.PI * 2 * 6;
    coilPts.push(new THREE.Vector3(-0.45 + t * 1.3, Math.sin(ang) * 0.28, Math.cos(ang) * 0.28));
  }
  const coilMesh = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 96, 0.042, 10, false),
    makeStandardMaterial('#d97706', { roughness: 0.28, metalness: 0.68 })
  );
  const ironCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 1.48, 18),
    makeStandardMaterial('#64748b', { roughness: 0.35, metalness: 0.65 })
  );
  ironCore.rotation.z = Math.PI / 2;
  ironCore.position.x = 0.2;
  coilGroup.add(coilMesh, ironCore);
  coilGroup.position.set(0.05, 0.04, -0.82);
  registerPart(root, parts, {
    id: 'solenoid_coil',
    label: 'Copper Solenoid & Iron Core',
    category: 'Electromagnetism',
    description: 'Current flowing through tightly wound copper turns produces a uniform axial magnetic field B = μ₀nI amplified by the ferromagnetic core.',
    examTip: 'Use the Right-Hand Grip Rule: curl fingers in direction of conventional current; your thumb points to the North magnetic pole.',
    color: '#d97706',
    group: coilGroup,
    explodeVector: [0, 1.15, -0.95],
    anchorLocal: [0.2, 0.38, -0.82],
  });

  // Ceramic Resistor with Color Bands
  const resGroup = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.17, 0.62, 10, 18),
    makeStandardMaterial('#e2e8f0', { roughness: 0.48 })
  );
  body.rotation.z = Math.PI / 2;
  const bandColors = ['#dc2626', '#7c3aed', '#f59e0b'];
  bandColors.forEach((c, idx) => {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.178, 0.178, 0.075, 18), makeStandardMaterial(c, { roughness: 0.4 }));
    band.rotation.z = Math.PI / 2;
    band.position.x = -0.18 + idx * 0.18;
    resGroup.add(band);
  });
  resGroup.add(body);
  resGroup.position.set(0.2, -0.18, 0.85);
  registerPart(root, parts, {
    id: 'resistor',
    label: 'Load Resistor (R)',
    category: 'Current Limiter',
    description: 'Opposes charge flow and dissipates electrical power as heat (P = I²R), protecting sensitive components in series.',
    examTip: 'In series circuits, current I is identical through every component while voltage drops add up (V = V₁ + V₂).',
    color: '#7c3aed',
    group: resGroup,
    explodeVector: [0, 0.65, 1.05],
    anchorLocal: [0.2, 0.1, 0.85],
  });

  // Indicator Lamp / LED Load
  const lampGroup = new THREE.Group();
  const socket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.28, 0.26, 20),
    makeStandardMaterial('#64748b', { roughness: 0.32, metalness: 0.55 })
  );
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 22, 18),
    makeStandardMaterial('#fde047', { roughness: 0.28, emissive: '#f59e0b', emissiveIntensity: 0.65, transparent: true, opacity: 0.9 })
  );
  bulb.position.y = 0.34;
  lampGroup.add(socket, bulb);
  lampGroup.position.set(1.55, -0.22, 0);
  registerPart(root, parts, {
    id: 'lamp_load',
    label: 'Indicator Lamp (Load)',
    category: 'Energy Conversion',
    description: 'Converts electrical energy into visible light and thermal radiation whenever the closed circuit conducts current.',
    color: '#eab308',
    group: lampGroup,
    explodeVector: [1.15, 0.7, 0],
    anchorLocal: [1.55, 0.28, 0],
  });

  // Closed Copper Loop + Animated Charge Carrier Beads
  const wireGroup = new THREE.Group();
  const loopPath = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-1.55, -0.1, 0.75),
      new THREE.Vector3(-1.55, -0.18, 0.85),
      new THREE.Vector3(1.55, -0.18, 0.85),
      new THREE.Vector3(1.55, -0.18, -0.82),
      new THREE.Vector3(-1.55, -0.18, -0.82),
      new THREE.Vector3(-1.55, -0.1, -0.62),
    ],
    true
  );
  const wireMesh = new THREE.Mesh(
    new THREE.TubeGeometry(loopPath, 72, 0.036, 10, true),
    makeStandardMaterial('#b45309', { roughness: 0.3, metalness: 0.6 })
  );
  wireGroup.add(wireMesh);
  for (let i = 0; i < 6; i++) {
    const bead = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 10),
      makeStandardMaterial('#38bdf8', { roughness: 0.25, emissive: '#0284c7', emissiveIntensity: 0.5 })
    );
    wireGroup.add(bead);
    animated.push({ obj: bead, kind: 'electron_flow', speed: 0.16, phase: i / 6, path: loopPath });
  }
  registerPart(root, parts, {
    id: 'copper_loop',
    label: 'Closed Conductor & Charge Flow',
    category: 'Series Loop',
    description: 'Continuous copper pathway completing the circuit. Moving blue pulses visualize continuous steady current flow around the closed loop.',
    color: '#0284c7',
    group: wireGroup,
    explodeVector: [0, 0.35, 0],
    anchorLocal: [-0.8, -0.1, 0.85],
  });

  return {
    root,
    parts,
    animatedObjects: animated,
    defaultCameraPos: [2.4, 2.7, 4.7],
    disciplineTag: 'Physics & Engineering · 3D Circuit Lab',
    defaultQuiz: [
      {
        question: 'If a 12 V battery drives a series circuit with total resistance 4 Ω, what is the current flowing through the solenoid?',
        options: ['0.33 A', '3 A', '8 A', '48 A'],
        correctIndex: 1,
        explanation: 'By Ohm’s Law, I = V / R = 12 V / 4 Ω = 3 A, and in a series circuit the same current passes through every component.',
      },
      {
        question: 'What happens to the magnetic field inside a solenoid when a soft iron core is inserted?',
        options: [
          'It drops to zero',
          'It becomes significantly stronger due to high magnetic permeability',
          'It reverses polarity',
          'It stops DC current from flowing',
        ],
        correctIndex: 1,
        explanation: 'Ferromagnetic soft iron concentrates magnetic flux lines, dramatically increasing field strength B.',
      },
    ],
  };
}

/** 9. 3D VECTORS & PLANES (Math / Linear Algebra / Physics) */
function buildVectors3D(root: THREE.Group, parts: BuiltPartEntry[], payload: Model3DPayload): Built3DSceneResult {
  const axesGroup = new THREE.Group();
  const makeAxis = (dir: THREE.Vector3, color: string) => {
    const g = new THREE.Group();
    const len = 2.4;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, len, 10), makeStandardMaterial(color, { roughness: 0.4 }));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 12), makeStandardMaterial(color, { roughness: 0.35 }));
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    shaft.quaternion.copy(q);
    shaft.position.copy(dir.clone().normalize().multiplyScalar(len / 2));
    tip.quaternion.copy(q);
    tip.position.copy(dir.clone().normalize().multiplyScalar(len));
    g.add(shaft, tip);
    return g;
  };
  axesGroup.add(
    makeAxis(new THREE.Vector3(1, 0, 0), '#dc2626'),
    makeAxis(new THREE.Vector3(0, 1, 0), '#16a34a'),
    makeAxis(new THREE.Vector3(0, 0, 1), '#2563eb')
  );
  const grid = new THREE.GridHelper(4.4, 8, 0x94a3b8, 0x475569);
  axesGroup.add(grid);
  registerPart(root, parts, {
    id: 'coord_axes',
    label: 'Orthogonal R³ Axes (X, Y, Z)',
    category: 'Reference Frame',
    description: 'Right-handed 3D Cartesian coordinate frame: X (red), Y (green), Z (blue) intersecting at the origin (0, 0, 0).',
    color: '#64748b',
    group: axesGroup,
    explodeVector: [0, -0.75, 0],
    anchorLocal: [2.1, 0.1, 0],
  });

  const vecList =
    payload.vectors && payload.vectors.length > 0
      ? payload.vectors
      : [
          { label: 'Vector a = (2, 1, 0)', components: [2, 1, 0] as [number, number, number], color: '#f59e0b', description: 'First direction vector lying in the XY plane.' },
          { label: 'Vector b = (0, 1.5, 1.8)', components: [0, 1.5, 1.8] as [number, number, number], color: '#2563eb', description: 'Second vector rising along the YZ plane.' },
          { label: 'Cross Product a × b', components: [1.8, -3.6, 3].map((v) => v * 0.45) as [number, number, number], color: '#10b981', description: 'Orthogonal vector perpendicular to BOTH a and b by the right-hand rule.' },
        ];

  vecList.forEach((vSpec, idx) => {
    const g = new THREE.Group();
    const raw = new THREE.Vector3(...vSpec.components);
    const len = Math.max(0.4, Math.min(2.6, raw.length()));
    const dir = raw.length() > 0.001 ? raw.clone().normalize() : new THREE.Vector3(1, 0, 0);
    const color = vSpec.color || ['#f59e0b', '#2563eb', '#10b981', '#dc2626'][idx % 4];
    const shaftLen = Math.max(0.15, len - 0.24);
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, shaftLen, 14),
      makeStandardMaterial(color, { roughness: 0.3, metalness: 0.18 })
    );
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.28, 16),
      makeStandardMaterial(color, { roughness: 0.28, metalness: 0.2 })
    );
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    shaft.quaternion.copy(q);
    shaft.position.copy(dir.clone().multiplyScalar(shaftLen / 2));
    cone.quaternion.copy(q);
    cone.position.copy(dir.clone().multiplyScalar(shaftLen + 0.12));
    g.add(shaft, cone);

    const endPt = dir.clone().multiplyScalar(len);
    registerPart(root, parts, {
      id: `vec_${idx}`,
      label: vSpec.label,
      category: `|v| = ${raw.length().toFixed(2)}`,
      description: vSpec.description || `3D vector with components (${vSpec.components.join(', ')}) and Euclidean magnitude ${raw.length().toFixed(2)}.`,
      color,
      group: g,
      explodeVector: [dir.x * 0.65, dir.y * 0.65, dir.z * 0.65],
      anchorLocal: [endPt.x, endPt.y, endPt.z],
    });
  });

  return {
    root,
    parts,
    animatedObjects: [],
    defaultCameraPos: [3.6, 2.8, 4.6],
    disciplineTag: 'Linear Algebra & Physics · 3D Vectors',
    defaultQuiz: [
      {
        question: 'What is the geometric relationship between the cross product (a × b) and the original vectors a and b?',
        options: [
          'It is parallel to vector a',
          'It is strictly perpendicular (90°) to the plane containing both a and b',
          'It always equals zero unless a = b',
          'It lies halfway between a and b',
        ],
        correctIndex: 1,
        explanation: 'The cross product a × b produces a vector orthogonal to both a and b, with magnitude |a||b|sin(θ).',
      },
    ],
  };
}

/** 10. 3D GEOMETRY SOLID & CROSS-SECTION LAB */
function buildGeometrySolid3D(root: THREE.Group, parts: BuiltPartEntry[], solidType: Model3DPayload['solidType'] = 'cone'): Built3DSceneResult {
  const solidGroup = new THREE.Group();
  let geo: THREE.BufferGeometry;
  let solidName = 'Right Circular Cone';
  let formula = 'V = ⅓πr²h · Surface Area = πr(r + l)';
  switch (solidType) {
    case 'cube':
      geo = new THREE.BoxGeometry(2.1, 2.1, 2.1);
      solidName = 'Cube (Regular Hexahedron)';
      formula = 'V = a³ · Surface Area = 6a² · Space Diagonal = a√3';
      break;
    case 'sphere':
      geo = new THREE.SphereGeometry(1.45, 36, 28);
      solidName = 'Sphere';
      formula = 'V = ⁴⁄₃πr³ · Surface Area = 4πr²';
      break;
    case 'cylinder':
      geo = new THREE.CylinderGeometry(1.15, 1.15, 2.3, 36);
      solidName = 'Right Circular Cylinder';
      formula = 'V = πr²h · Surface Area = 2πr(r + h)';
      break;
    case 'torus':
      geo = new THREE.TorusGeometry(1.15, 0.42, 24, 52);
      solidName = 'Torus (Solid of Revolution)';
      formula = 'V = 2π²Rr² · Surface Area = 4π²Rr';
      break;
    case 'pyramid':
      geo = new THREE.ConeGeometry(1.45, 2.35, 4);
      solidName = 'Square Pyramid';
      formula = 'V = ⅓b²h · 5 Faces, 8 Edges, 5 Vertices';
      break;
    default:
      geo = new THREE.ConeGeometry(1.3, 2.4, 36);
      break;
  }

  const mesh = new THREE.Mesh(
    geo,
    makeStandardMaterial('#2563eb', { roughness: 0.34, metalness: 0.12, transparent: true, opacity: 0.72 })
  );
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geo),
    new THREE.LineBasicMaterial({ color: '#0f172a' })
  );
  solidGroup.add(mesh, edges);
  registerPart(root, parts, {
    id: 'solid_body',
    label: solidName,
    category: '3D Solid',
    description: formula,
    color: '#2563eb',
    group: solidGroup,
    explodeVector: [0, 0.7, 0],
    anchorLocal: [0.9, 0.55, 0.5],
  });

  // Translucent Cutting Cross-Section Plane
  const planeGroup = new THREE.Group();
  const plane = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.04, 3.2),
    makeStandardMaterial('#f59e0b', { roughness: 0.35, transparent: true, opacity: 0.45 })
  );
  plane.rotation.z = 0.25;
  planeGroup.add(plane);
  registerPart(root, parts, {
    id: 'cross_section',
    label: 'Cross-Section Cutting Plane',
    category: 'Conic / Slice',
    description: 'Slicing a 3D solid at different angles reveals 2D cross-sections (circles, ellipses, parabolas, or polygons).',
    color: '#f59e0b',
    group: planeGroup,
    explodeVector: [0, -0.95, 0.85],
    anchorLocal: [-1.1, -0.25, 0.9],
  });

  // Height Axis Rod
  const axisGroup = new THREE.Group();
  const hRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 2.5, 12),
    makeStandardMaterial('#dc2626', { roughness: 0.35 })
  );
  axisGroup.add(hRod);
  registerPart(root, parts, {
    id: 'height_axis',
    label: 'Perpendicular Height Axis (h)',
    category: 'Dimension',
    description: 'True perpendicular height h from the base center to the apex (distinct from slant height l).',
    color: '#dc2626',
    group: axisGroup,
    explodeVector: [-1.25, 0, 0],
    anchorLocal: [0, 0.95, 0],
  });

  return {
    root,
    parts,
    animatedObjects: [],
    defaultCameraPos: [2.8, 2.2, 4.4],
    disciplineTag: 'Solid Geometry · 3D Cross-Section',
    defaultQuiz: [
      {
        question: 'How does the volume of a cone compare to a cylinder with the exact same base radius and height?',
        options: ['It is half (½)', 'It is one-third (⅓)', 'It is identical', 'It is one-quarter (¼)'],
        correctIndex: 1,
        explanation: 'A cone holds exactly ⅓ the volume of its enclosing cylinder: V_cone = ⅓πr²h.',
      },
    ],
  };
}

/** 11. 3D SOLAR ORBITAL MECHANICS */
function buildSolarOrbit3D(root: THREE.Group, parts: BuiltPartEntry[], animated: Built3DSceneResult['animatedObjects']): Built3DSceneResult {
  const sunGroup = new THREE.Group();
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(0.68, 32, 24),
    makeStandardMaterial('#f59e0b', { roughness: 0.3, emissive: '#ea580c', emissiveIntensity: 0.7 })
  );
  sunGroup.add(sun);
  registerPart(root, parts, {
    id: 'central_star',
    label: 'Central Star (Gravity Well)',
    category: 'Primary Mass',
    description: 'Contains >99.8% of the system’s mass; provides the centripetal gravitational force F = GMm/r² keeping planets in orbit.',
    color: '#f59e0b',
    group: sunGroup,
    explodeVector: [0, 0.95, 0],
    anchorLocal: [0, 0.72, 0],
  });

  const planets = [
    { id: 'inner_planet', label: 'Inner Rocky Planet', r: 1.4, size: 0.18, color: '#3b82f6', speed: 0.95, desc: 'Shorter orbital radius means stronger gravity and faster orbital speed (Kepler’s 3rd Law: T² ∝ r³).' },
    { id: 'outer_ringed', label: 'Outer Ringed Giant', r: 2.35, size: 0.3, color: '#eab308', speed: 0.45, hasRing: true, desc: 'Longer orbital radius produces a much longer orbital period around the central star.' },
  ];

  planets.forEach((p, idx) => {
    const g = new THREE.Group();
    const track = new THREE.Mesh(
      new THREE.TorusGeometry(p.r, 0.018, 10, 72),
      makeStandardMaterial('#94a3b8', { roughness: 0.45, transparent: true, opacity: 0.55 })
    );
    track.rotation.x = Math.PI / 2;
    const pivot = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(p.size, 22, 18), makeStandardMaterial(p.color, { roughness: 0.38 }));
    body.position.set(p.r, 0, 0);
    pivot.add(body);
    if (p.hasRing) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(p.size * 1.35, p.size * 2.05, 36),
        makeStandardMaterial('#cbd5e1', { roughness: 0.45, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
      );
      ring.rotation.x = Math.PI / 2.4;
      ring.position.copy(body.position);
      pivot.add(ring);
    }
    g.add(track, pivot);
    animated.push({ obj: pivot, kind: 'spin', speed: p.speed, axis: 'y' });
    registerPart(root, parts, {
      id: p.id,
      label: p.label,
      category: `Orbit r = ${p.r.toFixed(1)} AU`,
      description: p.desc,
      color: p.color,
      group: g,
      explodeVector: [0, (idx + 1) * -0.75, 0],
      anchorLocal: [p.r, 0.32, 0],
    });
  });

  return {
    root,
    parts,
    animatedObjects: animated,
    defaultCameraPos: [0.6, 3.2, 5.2],
    disciplineTag: 'Astrophysics · Keplerian Orbits',
    defaultQuiz: [
      {
        question: 'According to Kepler’s Third Law (T² ∝ r³), how does a planet’s orbital speed change as its distance from the star increases?',
        options: ['It orbits faster', 'It orbits slower', 'Orbital speed stays constant', 'It stops rotating'],
        correctIndex: 1,
        explanation: 'Gravitational pull weakens with distance (1/r²), so outer planets travel slower and take much longer to complete one orbit.',
      },
    ],
  };
}

/** Custom AI-specified parts fallback */
function buildCustom3D(root: THREE.Group, parts: BuiltPartEntry[], payload: Model3DPayload): Built3DSceneResult {
  const specs = payload.parts || [];
  if (specs.length === 0) {
    return buildGeometrySolid3D(root, parts, payload.solidType || 'cube');
  }
  specs.forEach((spec, idx) => {
    const g = new THREE.Group();
    const s = spec.scale || [1, 1, 1];
    let geo: THREE.BufferGeometry;
    switch (spec.shape) {
      case 'box': geo = new THREE.BoxGeometry(s[0], s[1], s[2]); break;
      case 'cylinder': geo = new THREE.CylinderGeometry(s[0] * 0.5, s[0] * 0.5, s[1], 24); break;
      case 'cone': geo = new THREE.ConeGeometry(s[0] * 0.5, s[1], 24); break;
      case 'torus': geo = new THREE.TorusGeometry(s[0] * 0.6, s[1] * 0.2, 16, 40); break;
      default: geo = new THREE.SphereGeometry(s[0] * 0.5, 24, 18); break;
    }
    const mesh = new THREE.Mesh(
      geo,
      makeStandardMaterial(spec.color || '#2563eb', {
        roughness: 0.36,
        transparent: (spec.opacity ?? 1) < 1,
        opacity: spec.opacity ?? 1,
      })
    );
    mesh.position.set(...(spec.position || [0, 0, 0]));
    if (spec.rotation) mesh.rotation.set(...spec.rotation);
    g.add(mesh);
    const baseV = new THREE.Vector3(...(spec.position || [0, 0, 0]));
    const ev: [number, number, number] = spec.explodeVector || [
      baseV.x * 0.65 || (idx % 2 === 0 ? 0.6 : -0.6),
      baseV.y * 0.65 + 0.35,
      baseV.z * 0.65,
    ];
    registerPart(root, parts, {
      id: spec.id || `part_${idx}`,
      label: spec.label,
      category: 'Structure',
      description: spec.description || spec.label,
      color: spec.color || '#2563eb',
      group: g,
      explodeVector: ev,
      anchorLocal: spec.position || [0, 0, 0],
    });
  });

  return {
    root,
    parts,
    animatedObjects: [],
    defaultCameraPos: [2.8, 2.2, 4.8],
    disciplineTag: 'Interactive 3D Model',
    defaultQuiz: [],
  };
}

export function buildProcedural3DModel(payload: Model3DPayload): Built3DSceneResult {
  const root = new THREE.Group();
  const parts: BuiltPartEntry[] = [];
  const animatedObjects: Built3DSceneResult['animatedObjects'] = [];

  const preset: Model3DPreset = payload.preset;
  switch (preset) {
    case 'cell_3d':
      return buildCell3D(root, parts, animatedObjects);
    case 'organ_heart':
      return buildHeart3D(root, parts, animatedObjects);
    case 'dna_helix':
      return buildDna3D(root, parts, animatedObjects);
    case 'anatomy_body':
      return buildAnatomyBody3D(root, parts);
    case 'atom_bohr':
      return buildAtomBohr3D(root, parts, animatedObjects, payload.elementOrFormula);
    case 'molecule':
      return buildMolecule3D(root, parts, payload.elementOrFormula);
    case 'crystal_lattice':
      return buildCrystalLattice3D(root, parts);
    case 'circuit_3d':
      return buildCircuit3D(root, parts, animatedObjects);
    case 'vector_3d':
      return buildVectors3D(root, parts, payload);
    case 'geometry_solid':
      return buildGeometrySolid3D(root, parts, payload.solidType);
    case 'solar_orbit':
      return buildSolarOrbit3D(root, parts, animatedObjects);
    case 'custom':
    default:
      return buildCustom3D(root, parts, payload);
  }
}
