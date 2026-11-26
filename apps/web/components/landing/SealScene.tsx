"use client";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Float, Image as DreiImage, Lightformer } from "@react-three/drei";

export interface SceneCard { url: string; position: [number, number, number]; rotation?: [number, number, number]; scale: [number, number] }

const WAX = "#5B1A48";
const GOLD = "#D9AE5A";

/** Wax disc with a hand-pressed, slightly irregular rim. */
function useWaxGeometry() {
  return useMemo(() => {
    const g = new THREE.CylinderGeometry(1.5, 1.5, 0.3, 160, 8, false);
    g.rotateX(Math.PI / 2);
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const r = Math.hypot(x, y);
      if (r > 1.2) {
        const t = Math.atan2(y, x);
        const wobble = 1 + 0.032 * Math.sin(9 * t) + 0.02 * Math.sin(14 * t + 1.3) + 0.011 * Math.sin(23 * t + 0.4);
        const k = 1 + (wobble - 1) * Math.min(1, (r - 1.2) / 0.3);
        p.setX(i, x * k);
        p.setY(i, y * k);
      }
    }
    g.computeVertexNormals();
    return g;
  }, []);
}

/** Convert the SVG mark's 64-unit coordinates to scene units (ring radius 21.5 -> 1.02). */
const K = 1.02 / 21.5;
const P = (x: number, y: number): [number, number] => [(x - 32) * K, -(y - 32) * K];
const poly = (pts: Array<[number, number]>) => {
  const s = new THREE.Shape();
  pts.map(([x, y]) => P(x, y)).forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return s;
};

function Emblem() {
  const sails = useMemo(() => [poly([[31, 16], [31, 38.5], [19.5, 38.5]]), poly([[34, 20], [34, 38.5], [44.5, 38.5]])], []);
  const hull = useMemo(() => poly([[17.5, 41.5], [46.5, 41.5], [42.5, 47], [21.5, 47]]), []);
  const wave = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const [x, y] = P(23 + t * 18, 50.5 + Math.sin(t * Math.PI * 3) * 1.1);
      pts.push(new THREE.Vector3(x, y, 0));
    }
    return new THREE.CatmullRomCurve3(pts);
  }, []);
  const extrude = { depth: 0.045, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3 };
  const gold = <meshStandardMaterial color={GOLD} metalness={1} roughness={0.28} envMapIntensity={1.6} />;
  return (
    <group position={[0, 0, 0.16]}>
      {sails.map((s, i) => (
        <mesh key={i} castShadow><extrudeGeometry args={[s, extrude]} />{gold}</mesh>
      ))}
      <mesh><extrudeGeometry args={[hull, extrude]} />{gold}</mesh>
      <mesh position={[0, 0, 0.02]}><tubeGeometry args={[wave, 48, 0.014, 8, false]} />{gold}</mesh>
    </group>
  );
}

function Seal({ interactive }: { interactive: boolean }) {
  const group = useRef<THREE.Group>(null);
  const wax = useWaxGeometry();
  useFrame((state, dt) => {
    const g = group.current;
    if (!g || !interactive) return;
    const t = state.clock.elapsedTime;
    const { x, y } = state.pointer;
    // slow drift plus a lean toward the cursor
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, Math.sin(t * 0.35) * 0.3 + x * 0.5, 4, dt);
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, -y * 0.32 + Math.sin(t * 0.27) * 0.06, 4, dt);
  });
  return (
    <group ref={group} rotation={interactive ? [0, 0, 0] : [-0.08, 0.28, 0]}>
      <mesh geometry={wax}>
        <meshPhysicalMaterial color={WAX} roughness={0.42} clearcoat={0.55} clearcoatRoughness={0.28} sheen={0.35} sheenRoughness={0.5} sheenColor="#C98BBE" />
      </mesh>
      {/* raised wax lip */}
      <mesh position={[0, 0, 0.15]}>
        <torusGeometry args={[1.3, 0.055, 24, 160]} />
        <meshPhysicalMaterial color={WAX} roughness={0.38} clearcoat={0.6} clearcoatRoughness={0.25} sheen={0.3} sheenColor="#C98BBE" />
      </mesh>
      {/* gilt rings */}
      <mesh position={[0, 0, 0.165]}>
        <torusGeometry args={[1.02, 0.045, 32, 200]} />
        <meshStandardMaterial color={GOLD} metalness={1} roughness={0.18} envMapIntensity={1.5} />
      </mesh>
      <mesh position={[0, 0, 0.16]}>
        <torusGeometry args={[0.88, 0.014, 16, 200]} />
        <meshStandardMaterial color={GOLD} metalness={1} roughness={0.25} envMapIntensity={1.3} />
      </mesh>
      <Emblem />
    </group>
  );
}

function Studio() {
  // Procedural softboxes: no HDR download, no third-party request.
  // Flat metal mirrors whatever sits behind the camera, so a large warm panel faces the front.
  return (
    <Environment resolution={512} frames={1}>
      <Lightformer form="rect" intensity={0.55} color="#FFF4DE" position={[0, 0.5, 9]} scale={[18, 10, 1]} />
      <Lightformer form="rect" intensity={2.4} color="#FFEFD0" position={[-5, 3.5, 4]} scale={[6, 3.5, 1]} />
      <Lightformer form="rect" intensity={1.5} color="#FFFFFF" position={[5.5, 1, 3]} scale={[2.5, 6, 1]} />
      <Lightformer form="ring" intensity={1.2} color="#FFE7B8" position={[0.8, 1.2, 7]} scale={2.2} />
      <Lightformer form="rect" intensity={0.5} color="#E4D2EE" position={[0, -4.5, 3]} scale={[10, 2.5, 1]} />
      <Lightformer form="rect" intensity={0.8} color="#FFFFFF" position={[0, 5.5, -3]} scale={[10, 2, 1]} />
    </Environment>
  );
}

export interface SealSceneProps {
  cards?: SceneCard[];
  /** false = paused (off-screen). */
  active?: boolean;
  /** Fixed pose, no drift or floating (used for the static render). */
  still?: boolean;
  onReady?: () => void;
}

export default function SealScene({ cards = [], active = true, still = false, onReady }: SealSceneProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={active ? "always" : "never"}
      camera={{ position: [0, 0, 8.6], fov: 34 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: still }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.0;
        gl.setClearColor(0x000000, 0);
        onReady?.();
      }}
      style={{ touchAction: "pan-y" }}
    >
      <Studio />
      <ambientLight intensity={0.1} />
      <directionalLight position={[2.5, 3, 6]} intensity={0.9} color="#FFF1D6" />
      <Float enabled={!still} speed={1.2} rotationIntensity={0.08} floatIntensity={0.35}>
        <Seal interactive={!still} />
      </Float>
      {cards.map((c, i) => (
        <Float key={c.url} enabled={!still} speed={0.9 + i * 0.15} rotationIntensity={0.18} floatIntensity={0.5}>
          <group position={c.position} rotation={c.rotation ?? [0, 0, 0]}>
            {/* gilt hairline frame */}
            <mesh position={[0, 0, -0.01]}>
              <planeGeometry args={[c.scale[0] + 0.05, c.scale[1] + 0.05]} />
              <meshBasicMaterial color={GOLD} toneMapped={false} />
            </mesh>
            <DreiImage url={c.url} scale={c.scale} toneMapped={false} />
          </group>
        </Float>
      ))}
    </Canvas>
  );
}
