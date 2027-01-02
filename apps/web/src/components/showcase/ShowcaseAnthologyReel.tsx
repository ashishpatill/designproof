"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { specimenHtmlSrc, specimenOpenHref } from "./specimenSrc";
import { SpecimenPreview } from "./SpecimenPreview";

export type AnthologySlide = {
  key: string;
  label: string;
  marketJob: string;
  index: string;
  /** Override open link (defaults to /showcase/{key}). */
  href?: string;
};

/** Curated order — Crease first, then distinct fold instruments. */
export const ANTHOLOGY_KEYS = [
  "crease",
  "baseline",
  "archive",
  "observatory",
  "dossier",
  "foundry",
  "loom",
  "saas",
  "dashboard",
  "corporate",
  "educational",
  "fintech",
  "press",
  "herbarium",
  "lantern",
] as const;

type ShowcaseAnthologyReelProps = {
  slides: AnthologySlide[];
  /** Slow autoplay dwell per specimen (ms). */
  dwellMs?: number;
  totalCount: number;
  testId?: string;
};

/**
 * Featured hero reel: slow tour across best craft beats from *different* templates.
 * Loads one specimen document at a time via cached HTML API — not 14× inline HTML.
 */
export function ShowcaseAnthologyReel({
  slides,
  dwellMs = 5200,
  totalCount,
  testId = "showcase-featured-preview",
}: ShowcaseAnthologyReelProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const sequence = useMemo(() => {
    if (!slides.length) return [] as AnthologySlide[];
    const byKey = new Map(slides.map((s) => [s.key, s]));
    const ordered = ANTHOLOGY_KEYS.map((k) => byKey.get(k)).filter(
      (s): s is AnthologySlide => Boolean(s),
    );
    const rest = slides.filter(
      (s) => !ANTHOLOGY_KEYS.includes(s.key as (typeof ANTHOLOGY_KEYS)[number]),
    );
    return [...ordered, ...rest];
  }, [slides]);

  const [idx, setIdx] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [inView, setInView] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [held, setHeld] = useState(false);
  const holdRef = useRef<number | null>(null);

  // Manual navigation holds the tour so a picked specimen is not auto-advanced away.
  const pick = (next: number) => {
    const len = sequence.length;
    if (!len) return;
    setIdx(((next % len) + len) % len);
    setHeld(true);
    if (holdRef.current) window.clearTimeout(holdRef.current);
    holdRef.current = window.setTimeout(() => {
      holdRef.current = null;
      setHeld(false);
    }, Math.max(dwellMs * 2, 9000));
  };

  useEffect(
    () => () => {
      if (holdRef.current) window.clearTimeout(holdRef.current);
    },
    [],
  );

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.2));
      },
      { threshold: [0.2, 0.35] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reducedMotion || sequence.length < 2 || !inView || hovering || focused || held) return;
    const timer = window.setInterval(() => {
      setIdx((i) => (i + 1) % sequence.length);
    }, dwellMs);
    return () => window.clearInterval(timer);
  }, [reducedMotion, sequence.length, dwellMs, inView, hovering, focused, held]);

  // Warm the next slide’s HTML into HTTP cache while the current one dwells.
  useEffect(() => {
    if (sequence.length < 2) return;
    const next = sequence[(idx + 1) % sequence.length];
    if (!next) return;
    const link = document.createElement("link");
    link.rel = "prefetch";
    link.href = specimenHtmlSrc(next.key);
    link.as = "document";
    document.head.appendChild(link);
    return () => {
      link.remove();
    };
  }, [idx, sequence]);

  const slide = sequence[idx] ?? sequence[0];
  if (!slide) return null;

  return (
    <div
      ref={rootRef}
      className="sx-anthology"
      data-testid="showcase-anthology"
      data-slide={slide.key}
      data-playing={!reducedMotion && inView && !hovering && !focused && !held ? "true" : "false"}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
    >
      <div className="sx-featured-label">
        <span>Across specimens</span>
        <span>
          {String(idx + 1).padStart(2, "0")} / {String(sequence.length).padStart(2, "0")} · {slide.label}
        </span>
      </div>
      <div className="sx-plate sx-plate-stage">
        <SpecimenPreview
          key={slide.key}
          className="sx-plate-frame"
          title={`${slide.label} craft beat`}
          src={specimenHtmlSrc(slide.key)}
          lazy={false}
          designWidth={1440}
          designHeight={1200}
          mode="still"
          prefer="figure"
          testId={testId}
        />
        <div className="sx-plate-meta">
          <h2>{slide.label}</h2>
          <p>{slide.marketJob}</p>
          <Link href={slide.href ?? specimenOpenHref(slide.key)} prefetch={false}>
            Open full specimen →
          </Link>
        </div>
      </div>
      <div className="sx-anthology-dots" role="group" aria-label="Specimen tour">
        {sequence.map((s, i) => (
          <button
            key={s.key}
            type="button"
            className={i === idx ? "is-active" : undefined}
            title={s.label}
            aria-label={`Show ${s.label}`}
            aria-current={i === idx ? "true" : undefined}
            onClick={() => pick(i)}
          />
        ))}
        <em aria-hidden="true">
          {slide.index} · of {String(totalCount).padStart(2, "0")}
        </em>
      </div>
      <div className="sx-anthology-pager" role="group" aria-label="Specimen pager">
        <button
          type="button"
          className="sx-pager-btn"
          aria-label="Previous specimen"
          onClick={() => pick(idx - 1)}
        >
          <span aria-hidden="true">←</span> Prev
        </button>
        <span className="sx-pager-count">
          {String(idx + 1).padStart(2, "0")} / {String(sequence.length).padStart(2, "0")}
        </span>
        <button
          type="button"
          className="sx-pager-btn"
          aria-label="Next specimen"
          onClick={() => pick(idx + 1)}
        >
          Next <span aria-hidden="true">→</span>
        </button>
      </div>
    </div>
  );
}
