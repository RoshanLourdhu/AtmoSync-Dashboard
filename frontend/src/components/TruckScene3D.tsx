import {
  ContactShadows,
  Environment,
  Lightformer,
  OrbitControls,
  PerspectiveCamera,
  useGLTF,
} from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

const MODEL_URL = "/models/reefer-semi.glb";
const DEFAULT_CAMERA_POS: [number, number, number] = [5.4, 2.5, 5.8];
const TARGET_LENGTH_UNITS = 6.2;
const WHEEL_RADIUS_METERS = 0.52;

export interface TruckScene3DProps {
  riskLevel: string;
  bearingDeg: number;
  isPlaying: boolean;
  progress: number;
  distanceCoveredKm?: number;
  speedKmh?: number;
}

class ModelErrorBoundary extends Component<
  { children: ReactNode; onError?: (err: Error) => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    this.props.onError?.(error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center p-4 text-center text-xs text-rose-200">
          <div className="font-semibold text-rose-300">3D vehicle view temporarily unavailable</div>
          <div className="mt-1 text-[11px] text-rose-200/80">{this.state.error.message}</div>
        </div>
      );
    }
    return this.props.children;
  }
}

function CameraController({
  cameraMode,
  resetCounter,
  dirX,
  dirZ,
}: {
  cameraMode: "follow" | "inspect";
  resetCounter: number;
  dirX: number;
  dirZ: number;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  useEffect(() => {
    camera.position.set(...DEFAULT_CAMERA_POS);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0.75, 0);
      controlsRef.current.update();
    }
  }, [resetCounter, camera]);

  useFrame((_, delta) => {
    if (cameraMode === "follow") {
      const desiredPos = new THREE.Vector3(-dirX * 6.4 + 2.1, 2.75, -dirZ * 6.4 + 2.1);
      camera.position.lerp(desiredPos, Math.min(1, delta * 3.5));
      camera.lookAt(dirX * 0.6, 0.75, dirZ * 0.6);
    }
  });

  if (cameraMode !== "inspect") return null;

  return (
    <OrbitControls
      ref={controlsRef}
      target={[0, 0.75, 0]}
      enableDamping
      dampingFactor={0.08}
      enableZoom
      enablePan={false}
      minDistance={2.8}
      maxDistance={14}
      maxPolarAngle={Math.PI / 2.04}
    />
  );
}

function applySilverRimMaterials(mesh: THREE.Mesh) {
  const updateMat = (mat: THREE.Material): THREE.Material => {
    const name = mat.name || "";
    if (name === "Rim_Alu" || name === "Hub" || name === "Nut" || name === "Bolt") {
      const cloned = mat.clone() as THREE.MeshStandardMaterial;
      if (name === "Rim_Alu") {
        cloned.color.set("#e2e8f0");
        cloned.metalness = 0.88;
        cloned.roughness = 0.16;
      } else if (name === "Hub") {
        cloned.color.set("#94a3b8");
        cloned.metalness = 0.85;
        cloned.roughness = 0.24;
      } else {
        cloned.color.set("#cbd5e1");
        cloned.metalness = 0.9;
        cloned.roughness = 0.2;
      }
      cloned.needsUpdate = true;
      return cloned;
    }
    return mat;
  };

  if (Array.isArray(mesh.material)) {
    mesh.material = mesh.material.map(updateMat);
  } else if (mesh.material) {
    mesh.material = updateMat(mesh.material);
  }
}

function ReeferSemiGLB({
  riskLevel,
  bearingDeg,
  isPlaying,
  distanceCoveredKm = 0,
  speedKmh = 62,
  cameraMode,
  resetCounter,
}: TruckScene3DProps & { cameraMode: "follow" | "inspect"; resetCounter: number }) {
  const gltf = useGLTF(MODEL_URL);
  const headingGroupRef = useRef<THREE.Group>(null);
  const roadMarksRef = useRef<THREE.Group>(null);
  const prevDistanceKmRef = useRef<number>(distanceCoveredKm);

  const { clonedScene, scale, offset, wheelNodes } = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const wheels: THREE.Object3D[] = [];

    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        applySilverRimMaterials(mesh);
      }
      if (obj.name && obj.name.toLowerCase().includes("wheel") && obj.name !== "Steering_Wheel") {
        wheels.push(obj);
      }
    });

    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxHorizontal = Math.max(size.z, size.x, 1);
    const computedScale = TARGET_LENGTH_UNITS / maxHorizontal;
    const computedOffset: [number, number, number] = [
      -center.x * computedScale,
      -box.min.y * computedScale,
      -center.z * computedScale,
    ];

    return {
      clonedScene: clone,
      scale: computedScale,
      offset: computedOffset,
      wheelNodes: wheels,
    };
  }, [gltf.scene]);

  useEffect(() => {
    return () => {
      clonedScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry?.dispose();
        }
      });
    };
  }, [clonedScene]);

  const { dirX, dirZ, targetYaw } = useMemo(() => {
    const rad = (bearingDeg * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dz = -Math.cos(rad);
    return { dirX: dx, dirZ: dz, targetYaw: Math.atan2(dx, dz) };
  }, [bearingDeg]);

  const beaconColor =
    riskLevel === "CRITICAL" ? "#f43f5e" : riskLevel === "WARNING" ? "#f59e0b" : "#10b981";

  useFrame((_, delta) => {
    if (headingGroupRef.current) {
      const cur = headingGroupRef.current.rotation.y;
      let diff = targetYaw - cur;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      headingGroupRef.current.rotation.y = cur + diff * Math.min(1, delta * 6);
    }

    // Distance-based wheel rotation around local X axle (supports forward, reverse & pause)
    const deltaKm = distanceCoveredKm - prevDistanceKmRef.current;
    prevDistanceKmRef.current = distanceCoveredKm;
    if (Math.abs(deltaKm) > 1e-7) {
      // Visual-sync scale: preserves exact proportionality to distance / wheelRadius while staying smooth
      const deltaRadians = ((deltaKm * 1000) / WHEEL_RADIUS_METERS) * 0.04;
      for (const w of wheelNodes) {
        w.rotation.x += deltaRadians;
      }
    }

    if (isPlaying && roadMarksRef.current) {
      roadMarksRef.current.position.z =
        (roadMarksRef.current.position.z - delta * (speedKmh / 14)) % 2.4;
    }
  });

  return (
    <>
      <CameraController
        cameraMode={cameraMode}
        resetCounter={resetCounter}
        dirX={dirX}
        dirZ={dirZ}
      />

      {/* Asphalt Road aligned with truck heading */}
      <group rotation={[0, targetYaw, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.004, 0]} receiveShadow>
          <planeGeometry args={[4.6, 26]} />
          <meshStandardMaterial color="#172030" roughness={0.9} metalness={0.08} />
        </mesh>
        {[-2.15, 2.15].map((x) => (
          <mesh key={`shoulder-${x}`} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.002, 0]}>
            <planeGeometry args={[0.08, 26]} />
            <meshStandardMaterial color="#475569" roughness={0.8} />
          </mesh>
        ))}
        <group ref={roadMarksRef}>
          {[-9.6, -7.2, -4.8, -2.4, 0, 2.4, 4.8, 7.2, 9.6, 12.0].map((z) => (
            <mesh key={`dash-${z}`} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, z]}>
              <planeGeometry args={[0.09, 1.1]} />
              <meshStandardMaterial color="#eab308" roughness={0.55} />
            </mesh>
          ))}
        </group>
      </group>

      {/* Supplied GLB Truck Model */}
      <group ref={headingGroupRef}>
        <primitive object={clonedScene} scale={scale} position={offset} />
        <mesh position={[0, 1.32, -0.5]}>
          <sphereGeometry args={[0.075, 16, 16]} />
          <meshStandardMaterial
            color={beaconColor}
            emissive={beaconColor}
            emissiveIntensity={1.6}
          />
        </mesh>
      </group>

      <ContactShadows position={[0, 0.002, 0]} opacity={0.55} scale={12} blur={1.8} far={3.5} />
    </>
  );
}

useGLTF.preload(MODEL_URL);

export function TruckScene3D(props: TruckScene3DProps) {
  const [cameraMode, setCameraMode] = useState<"follow" | "inspect">("inspect");
  const [resetCounter, setResetCounter] = useState(0);
  const [modelLoaded, setModelLoaded] = useState(false);

  return (
    <div className="relative h-72 w-full overflow-hidden rounded-xl border border-[#1E3252] bg-[#0b1424]">
      <ModelErrorBoundary>
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center text-xs text-cyan-300">
              Loading refrigerated transport view...
            </div>
          }
        >
          <Canvas shadows onCreated={() => setModelLoaded(true)}>
            <color attach="background" args={["#0b1424"]} />
            <PerspectiveCamera makeDefault position={DEFAULT_CAMERA_POS} fov={38} near={0.1} far={100} />
            <ambientLight intensity={0.75} />
            <hemisphereLight args={["#e0f2fe", "#1e293b", 0.75]} />
            <directionalLight
              position={[7, 10, 7]}
              intensity={1.85}
              castShadow
              shadow-mapSize-width={1024}
              shadow-mapSize-height={1024}
            />
            <directionalLight position={[-6, 5, -6]} intensity={0.65} color="#7dd3fc" />
            {/* Procedural studio environment for crisp silver rim & chrome reflections */}
            <Environment resolution={128}>
              <Lightformer intensity={2.5} position={[0, 6, 4]} scale={[10, 4, 1]} color="#f8fafc" />
              <Lightformer intensity={1.8} position={[-6, 3, 0]} scale={[6, 3, 1]} color="#bae6fd" />
              <Lightformer intensity={1.8} position={[6, 3, 0]} scale={[6, 3, 1]} color="#e2e8f0" />
            </Environment>
            <ReeferSemiGLB {...props} cameraMode={cameraMode} resetCounter={resetCounter} />
          </Canvas>
        </Suspense>
      </ModelErrorBoundary>

      <div className="absolute left-3 top-2.5 flex items-center gap-1.5 rounded-lg border border-[#1E3252] bg-[#0C1729]/90 p-0.5 text-[10px] backdrop-blur">
        <button
          type="button"
          onClick={() => setCameraMode("inspect")}
          className={`rounded px-2 py-0.5 font-semibold ${
            cameraMode === "inspect"
              ? "bg-cyan-500/25 text-cyan-300"
              : "text-slate-400 hover:text-white"
          }`}
        >
          Inspect 360°
        </button>
        <button
          type="button"
          onClick={() => setCameraMode("follow")}
          className={`rounded px-2 py-0.5 font-semibold ${
            cameraMode === "follow"
              ? "bg-cyan-500/25 text-cyan-300"
              : "text-slate-400 hover:text-white"
          }`}
        >
          Follow Nav
        </button>
        <button
          type="button"
          onClick={() => {
            setCameraMode("inspect");
            setResetCounter((c) => c + 1);
          }}
          className="rounded px-2 py-0.5 font-semibold text-slate-300 hover:bg-[#1E3252] hover:text-white"
        >
          Reset Camera
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-2 left-3 rounded bg-[#0C1729]/85 px-2 py-0.5 text-[10px] text-slate-300">
        {modelLoaded ? "Vehicle: Refrigerated Transport" : "Loading vehicle..."} • Heading{" "}
        {Math.round(props.bearingDeg)}°
      </div>
    </div>
  );
}
