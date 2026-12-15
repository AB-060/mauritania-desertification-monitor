"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "three";

const v = new THREE.Vector3();

/**
 * DOM label pinned to a 3D position (replaces drei's <Html>).
 *
 * drei's Html unmounts its private React root synchronously inside React's
 * commit phase and removes its node from a parent that may already be gone,
 * which logs "Attempted to synchronously unmount a root while React was
 * already rendering" and throws "removeChild ... not a child of this node"
 * when a canvas unmounts. Here the teardown is deferred to a macrotask and the
 * node is removed with el.remove(), which is a no-op once detached.
 */
export default function SceneLabel({
  position,
  children,
  zIndex = 10,
}: {
  position: [number, number, number];
  children?: ReactNode;
  zIndex?: number;
}) {
  const group = useRef<THREE.Group>(null);
  const gl = useThree((s) => s.gl);
  const elRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<Root | null>(null);

  useLayoutEffect(() => {
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;top:0;left:0;pointer-events:none;display:none;will-change:transform;";
    el.style.zIndex = String(zIndex);
    gl.domElement.parentNode?.appendChild(el);
    const root = createRoot(el);
    elRef.current = el;
    rootRef.current = root;
    return () => {
      if (rootRef.current === root) rootRef.current = null;
      if (elRef.current === el) elRef.current = null;
      setTimeout(() => {
        root.unmount();
        el.remove();
      }, 0);
    };
  }, [gl, zIndex]);

  // Re-render the label content on every render of this component.
  useLayoutEffect(() => {
    rootRef.current?.render(<div style={{ transform: "translate(-50%, -50%)" }}>{children}</div>);
  });

  useFrame(({ camera, size }) => {
    const el = elRef.current;
    if (!el || !group.current) return;
    v.setFromMatrixPosition(group.current.matrixWorld).project(camera);
    const visible = v.z > -1 && v.z < 1;
    el.style.display = visible ? "block" : "none";
    if (visible)
      el.style.transform = `translate3d(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px, 0)`;
  });

  return <group ref={group} position={position} />;
}
