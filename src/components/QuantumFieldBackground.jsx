import { useEffect, useRef } from "react";
import * as THREE from "three";

export default function QuantumFieldBackground() {
  const hostRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
    camera.position.set(0, 5.8, 13);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
    renderer.setClearColor(0x020817, 0);
    host.appendChild(renderer.domElement);

    const group = new THREE.Group();
    scene.add(group);

    const width = 24;
    const depth = 17;
    const columns = 100;
    const rows = 72;
    const positions = new Float32Array((columns + 1) * (rows + 1) * 3);
    const indices = [];
    for (let z = 0; z <= rows; z++) {
      for (let x = 0; x <= columns; x++) {
        const i = z * (columns + 1) + x;
        positions[i * 3] = (x / columns - 0.5) * width;
        positions[i * 3 + 1] = 0;
        positions[i * 3 + 2] = (z / rows - 0.5) * depth;
        if (x < columns && z < rows) {
          const a = i, b = i + 1, d = i + columns + 1, cc = d + 1;
          indices.push(a, d, b, b, d, cc);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    const material = new THREE.MeshBasicMaterial({
      color: 0x087cff, wireframe: true, transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -0.08;
    mesh.position.y = -2.0;
    group.add(mesh);

    const particleCount = 520;
    const particlePositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      particlePositions[i * 3] = (Math.random() - 0.5) * width;
      particlePositions[i * 3 + 1] = (Math.random() - 0.5) * 4.8;
      particlePositions[i * 3 + 2] = (Math.random() - 0.5) * depth;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particleMaterial = new THREE.PointsMaterial({
      color: 0x65baff, size: 0.035, transparent: true, opacity: 0.78,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    group.add(particles);

    const glow = new THREE.PointLight(0x087cff, 2.5, 18);
    glow.position.set(0, 2.8, 1);
    scene.add(glow);

    let frame = 0;
    let animationId = 0;
    const clock = new THREE.Clock();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const w = Math.max(host.clientWidth, 1);
      const h = Math.max(host.clientHeight, 1);
      camera.aspect = w / h;
      camera.position.z = w < 650 ? 16 : 13;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const animate = () => {
      const t = clock.getElapsedTime();
      const attr = geometry.attributes.position;
      for (let z = 0; z <= rows; z++) {
        for (let x = 0; x <= columns; x++) {
          const i = z * (columns + 1) + x;
          const px = positions[i * 3];
          const pz = positions[i * 3 + 2];
          attr.array[i * 3 + 1] =
            Math.sin(px * 0.48 + t * 0.72) * 0.34 +
            Math.cos(pz * 0.72 - t * 0.58) * 0.25 +
            Math.sin((px + pz) * 0.31 - t * 0.42) * 0.18;
        }
      }
      attr.needsUpdate = true;
      geometry.computeVertexNormals();
      group.rotation.y = reducedMotion ? 0 : Math.sin(t * 0.11) * 0.055;
      particles.rotation.y = reducedMotion ? 0 : t * 0.012;
      glow.position.x = Math.sin(t * 0.24) * 4;
      renderer.render(scene, camera);
      if (!reducedMotion) animationId = window.requestAnimationFrame(animate);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(animationId);
      observer.disconnect();
      geometry.dispose();
      material.dispose();
      particleGeometry.dispose();
      particleMaterial.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
  }, []);

  return <div className="quantum-field" ref={hostRef} aria-hidden="true" />;
}
