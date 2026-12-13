"use client";
import { useEffect, useRef, type CSSProperties } from "react";
import {
  scheduleVisualFrame,
  cancelVisualFrame,
} from "@/shared/lib/visual-frame";
import styles from "./Portfolio.module.css";

const modules = Array.from({ length: 27 }, (_, i) => ({
  x: (i % 3) - 1,
  y: (Math.floor(i / 3) % 3) - 1,
  z: Math.floor(i / 9) - 1,
}));
const faces = ["front", "back", "left", "right", "top", "bottom"] as const;

// Turn one outer slice at a time, then retrace the moves to solve the cube.
const turns = [
  { axis: "y", layer: -1, degrees: -90 },
  { axis: "x", layer: 1, degrees: -90 },
  { axis: "y", layer: 1, degrees: 90 },
  { axis: "z", layer: 1, degrees: 90 },
] as const;

export default function ProductScene({
  labels,
  note,
}: {
  labels: string[];
  note: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scene = root.current;
    const hero = scene?.closest("section");
    if (!scene || !hero) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const compact = window.matchMedia("(max-width: 640px)");
    const blocks = Array.from(
      scene.querySelectorAll<HTMLElement>("[data-module]"),
    );
    const model = scene.querySelector<HTMLElement>("[data-model]");
    let pointerX = 0,
      pointerY = 0;
    let structureDirty = true,
      progress = 0,
      scale = 1;
    // The server already renders the assembled voxel positions.
    let renderedProgress = 0,
      renderedCompact = compact.matches;
    let visible = true,
      disposed = false;
    const poses = modules.map(() => new DOMMatrix());
    let step = 0;
    let timer: number | undefined;
    let turning: Animation[] = [];
    const renderBlocks = () => {
      const spread = Math.max(0, (progress - 0.12) / 0.88);
      const collapse = Math.max(0, (progress - 0.6) / 0.4);
      const gap = 66 + spread * (compact.matches ? 65 : 125);
      blocks.forEach((block, i) => {
        const { x, y, z } = modules[i];
        const seed = Math.sin(i * 127.1 + 5) * 0.5;
        const pose = poses[i].isIdentity ? "" : poses[i].toString();
        block.style.transform = `${pose} translate3d(${x * gap + seed * collapse * 130}px,${y * gap + Math.sin(i * 2.4) * collapse * 100}px,${z * gap}px) rotateX(${collapse * ((i % 3) - 1) * 100}deg) rotateZ(${collapse * seed * 180}deg) scale(${1 - collapse * 0.83})`;
        block.style.opacity = `${1 - collapse * 0.62}`;
      });
    };
    const canTurn = () =>
      !disposed && visible && !document.hidden && !reduced.matches && progress === 0;
    const stopTurn = () => {
      window.clearTimeout(timer);
      timer = undefined;
      turning.forEach((animation) => animation.cancel());
      turning = [];
    };
    const turn = () => {
      timer = undefined;
      if (!canTurn()) return;
      const undo = step >= turns.length;
      const { axis, layer, degrees } =
        turns[undo ? turns.length * 2 - 1 - step : step];
      const angle = undo ? -degrees : degrees;
      // Each block's current position determines which nine move together.
      const slice = modules.flatMap((point, i) =>
        Math.round(poses[i].transformPoint(point)[axis]) === layer ? [i] : [],
      );
      // Individual rotate precedes the translation, so all nine orbit the
      // same pivot while the scroll transform remains independently writable.
      turning = slice.map((i) =>
        blocks[i].animate(
          { rotate: [`${axis} 0deg`, `${axis} ${angle}deg`] },
          {
            duration: 1150,
            easing: "cubic-bezier(0.77, 0, 0.175, 1)",
            fill: "forwards",
          },
        ),
      );
      turning[0].onfinish = () => {
        const rotation = new DOMMatrix(`rotate${axis.toUpperCase()}(${angle}deg)`);
        step = (step + 1) % (turns.length * 2);
        for (const i of slice) poses[i].preMultiplySelf(rotation);
        if (!step) poses.forEach((pose) => pose.setMatrixValue("none"));
        stopTurn();
        renderBlocks();
        if (canTurn()) timer = window.setTimeout(turn, step ? 580 : 1400);
      };
    };
    const syncTurns = () => {
      if (canTurn()) {
        if (!turning.length && timer === undefined)
          timer = window.setTimeout(turn, 700);
      } else if (reduced.matches || document.hidden || !visible) {
        stopTurn();
      } else {
        window.clearTimeout(timer);
        timer = undefined;
        // Settle an in-flight move promptly as scrolling takes over.
        for (const animation of turning)
          if (animation.playbackRate === 1) animation.updatePlaybackRate(4);
      }
    };
    const draw = () => {
      if (disposed || !model) return;
      const updateStructure = structureDirty;
      structureDirty = false;
      if (updateStructure) {
        const rect = hero.getBoundingClientRect();
        progress = reduced.matches
          ? 0
          : Math.min(1, Math.max(0, -rect.top / (rect.height * 0.52)));
        scale = compact.matches ? Math.min(0.76, scene.clientWidth / 380) : 1;
      }
      return () => {
        if (disposed) return;
        if (updateStructure) syncTurns();
        model.style.transform = `translate3d(-50%,-50%,0) scale(${scale * (1 + progress * 0.32)}) rotateX(${-22 + progress * 20 + (reduced.matches ? 0 : pointerY)}deg) rotateY(${-34 + progress * 75 + (reduced.matches ? 0 : pointerX)}deg) rotateZ(${-8 + progress * 12}deg)`;
        if (
          !updateStructure ||
          (progress === renderedProgress && compact.matches === renderedCompact)
        )
          return;
        renderedProgress = progress;
        renderedCompact = compact.matches;
        renderBlocks();
        scene.dataset.phase =
          progress > 0.6
            ? "particles"
            : progress > 0.15
              ? "layers"
              : "assembled";
      };
    };
    const schedule = () => {
      if (visible && !document.hidden && !disposed) scheduleVisualFrame(draw);
    };
    const layoutChanged = () => {
      structureDirty = true;
      if (document.hidden || !visible) stopTurn();
      schedule();
    };
    const pointer = (event: PointerEvent) => {
      if (reduced.matches || event.pointerType !== "mouse") return;
      if (!visible) return;
      pointerX =
        (Math.min(1, Math.max(0, event.clientX / innerWidth)) - 0.5) * 14;
      pointerY =
        -(Math.min(1, Math.max(0, event.clientY / innerHeight)) - 0.5) * 10;
      schedule();
    };
    const reset = () => {
      pointerX = 0;
      pointerY = 0;
      schedule();
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        layoutChanged();
      },
      { rootMargin: "120px" },
    );
    observer.observe(hero);
    const resize = new ResizeObserver(layoutChanged);
    resize.observe(hero);
    resize.observe(scene);
    window.addEventListener("scroll", layoutChanged, { passive: true });
    window.addEventListener("resize", layoutChanged);
    document.addEventListener("visibilitychange", layoutChanged);
    reduced.addEventListener("change", layoutChanged);
    window.addEventListener("pointermove", pointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", reset);
    window.addEventListener("blur", reset);
    schedule();
    return () => {
      disposed = true;
      stopTurn();
      cancelVisualFrame(draw);
      observer.disconnect();
      resize.disconnect();
      window.removeEventListener("scroll", layoutChanged);
      window.removeEventListener("resize", layoutChanged);
      document.removeEventListener("visibilitychange", layoutChanged);
      reduced.removeEventListener("change", layoutChanged);
      window.removeEventListener("pointermove", pointer);
      document.documentElement.removeEventListener("pointerleave", reset);
      window.removeEventListener("blur", reset);
    };
  }, []);
  return (
    <div
      ref={root}
      className={styles.scene}
      aria-hidden="true"
      data-phase="assembled"
    >
      <div className={styles.cubeGlow} />
      <div className={styles.orbit} />
      <div className={styles.orbitInner} />
      <div className={styles.sceneCross}>
        <span />
        <span />
      </div>
      <div className={styles.sceneModel} data-model>
        {modules.map(({ x, y, z }, i) => (
          <div
            key={i}
            data-module
            className={`${styles.voxel} ${i === 13 ? styles.core : ""}`}
            style={
              {
                transform: `translate3d(${x * 66}px,${y * 66}px,${z * 66}px)`,
                "--tile-hue": 174 + (x + 1) * 8 + (y + 1) * 4 + (1 - z) * 3,
                "--tile-light": `${49 - (y + 1) * 5 - (1 - z) * 3}%`,
              } as CSSProperties
            }
          >
            {faces.map((face) => (
              <span key={face} className={`${styles.face} ${styles[face]}`} />
            ))}
          </div>
        ))}
      </div>
      <span className={`${styles.sceneLabel} ${styles.labelOne}`}>
        {labels[0]}
      </span>
      <span className={`${styles.sceneLabel} ${styles.labelTwo}`}>
        {labels[1]}
      </span>
      <span className={`${styles.sceneLabel} ${styles.labelThree}`}>
        {labels[2]}
      </span>
      <p className={styles.sceneNote}>{note}</p>
    </div>
  );
}
