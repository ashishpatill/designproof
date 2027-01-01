"use client";

import Link from "next/link";
import {
  ArrowRight,
  FileCode2,
  Github,
  ImageIcon,
  PenLine,
} from "lucide-react";
import { DesignControls } from "@/components/design-controls";
import { COMPOSER_STARTER_CHIPS } from "@/lib/composer-starters";
import type { DesignControlsValue } from "@/lib/design-controls-catalog";
import type { ComposerMode, RecentSession } from "@/lib/recent-sessions";
import { svgSessionThumb } from "@/lib/session-thumb";

// Never show third-party product brands as templates/chips under the composer
// (see composer-brand-denylist.ts). Starters must be DesignProof specimens only.

const MODES: { id: ComposerMode; label: string; icon: typeof PenLine }[] = [
  { id: "design", label: "Create a site", icon: PenLine },
  { id: "url", label: "Live URL", icon: ImageIcon },
  { id: "github", label: "GitHub", icon: Github },
  { id: "offline", label: "Offline fixture", icon: FileCode2 },
];

const MODE_COPY: Record<
  ComposerMode,
  { field: string; submit: string; placeholder: string; hint: string; need: string }
> = {
  design: {
    field: "Design brief",
    submit: "Create preview",
    placeholder:
      "Describe the site — a B2B SaaS landing for ops teams, warmer editorial, less shadow.",
    hint: "⌘/Ctrl + Enter to run",
    need: "Add a brief to enable the preview.",
  },
  url: {
    field: "Page URL",
    submit: "Capture page",
    placeholder: "https://your-app.com or localhost:3001",
    hint: "⌘/Ctrl + Enter to run",
    need: "Paste a page URL to enable capture.",
  },
  github: {
    field: "Repository URL",
    submit: "Connect repo",
    placeholder: "github.com/owner/repo",
    hint: "⌘/Ctrl + Enter to run",
    need: "Paste a repo URL to enable the connect action.",
  },
  offline: {
    field: "Offline fixture",
    submit: "Open demo",
    placeholder: "Loads the committed offline demo report — no live capture, no network",
    hint: "No URL needed — submit to open the fixture session",
    need: "No URL needed — submit to open the fixture session",
  },
};

const RECENT_MODE_LABEL: Record<string, string> = {
  design: "Site",
  url: "Live capture",
  github: "Repo",
  offline: "Offline fixture",
};

const SHEET_STEPS = [
  {
    num: "01",
    name: "Niche and research first",
    body: "DesignProof matches the site kind and audience, then routes domain research before a layout is chosen.",
  },
  {
    num: "02",
    name: "A real page, not a theme",
    body: "The brief composes a preview with its own art direction. Nothing is written to your repo until you approve a patch.",
  },
  {
    num: "03",
    name: "Proven in a clean checkout",
    body: "Proof re-captures in a disposable checkout and records the result. Humans approve the merge.",
  },
];

export function EntryHome({
  mode,
  onModeChange,
  value,
  onChange,
  onSubmit,
  submitting,
  recent,
  onOpenRecent,
  showAllRecent,
  onToggleShowAll,
  designControls,
  onDesignControlsChange,
}: {
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  submitting?: boolean;
  recent: RecentSession[];
  onOpenRecent: (session: RecentSession) => void;
  showAllRecent: boolean;
  onToggleShowAll: () => void;
  designControls: DesignControlsValue;
  onDesignControlsChange: (next: DesignControlsValue) => void;
}) {
  const copy = MODE_COPY[mode];
  const canSubmit = mode === "offline" || value.trim().length > 0;
  const visible = showAllRecent ? recent : recent.slice(0, 6);

  return (
    <div className="designproof-home">
      <div className="designproof-home__grid">
        <div className="designproof-home__col">
          <div className="designproof-home__hero">
            <p className="designproof-home__eyebrow">DesignProof studio · New project</p>
            <h1 className="designproof-home__title">What do you want to design?</h1>
            <p className="designproof-home__sub">
              Describe the product and surface. DesignProof matches the niche, routes
              research, and previews before anything is applied — or paste a URL to
              diagnose its tells.
            </p>
          </div>

          <form
            className="designproof-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) onSubmit();
            }}
          >
            <div className="designproof-composer__modes" role="group" aria-label="Capture source">
              {MODES.map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    className="designproof-modes__pill"
                    data-active={mode === m.id ? "true" : "false"}
                    aria-pressed={mode === m.id}
                    onClick={() => onModeChange(m.id)}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <label className="designproof-composer__label" htmlFor="designproof-composer-input">
              {copy.field}
            </label>
            <textarea
              id="designproof-composer-input"
              className="designproof-composer__input"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder={copy.placeholder}
              rows={4}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  if (canSubmit) onSubmit();
                }
              }}
            />
            {mode === "design" ? (
              <DesignControls
                layout="compact"
                value={designControls}
                onChange={onDesignControlsChange}
              />
            ) : null}
            <div className="designproof-composer__toolbar">
              <p className="designproof-composer__hint" aria-live="polite">
                {mode === "offline" ? (
                  copy.hint
                ) : canSubmit ? (
                  <span className="designproof-composer__shortcut">{copy.hint}</span>
                ) : (
                  <span className="designproof-composer__need">{copy.need}</span>
                )}
              </p>
              <button
                type="submit"
                className="designproof-composer__submit"
                disabled={submitting || !canSubmit}
              >
                <span>{submitting ? "Working…" : copy.submit}</span>
                <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </form>

          {COMPOSER_STARTER_CHIPS.length > 0 && mode === "design" ? (
            <div className="designproof-modes" role="group" aria-label="Starter templates">
              {COMPOSER_STARTER_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className="designproof-modes__pill"
                  onClick={() => onChange(chip.brief ?? chip.label)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <aside className="designproof-home__aside" aria-label="What the workspace returns">
          <div className="designproof-sheet">
            <div className="designproof-sheet__head">
              <span className="designproof-sheet__stamp">Inside the workspace</span>
              <span className="designproof-sheet__count">No auto-apply</span>
            </div>
            <p className="designproof-sheet__lede">
              One brief, checked before merge.
            </p>
            <ol className="designproof-sheet__steps">
              {SHEET_STEPS.map((step) => (
                <li key={step.num} className="designproof-sheet__step">
                  <span className="designproof-sheet__num" aria-hidden>
                    {step.num}
                  </span>
                  <div>
                    <h2>{step.name}</h2>
                    <p>{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="designproof-sheet__foot">
              <Link href="/showcase">Browse specimens</Link>
              <Link href="/verify">How proof works</Link>
            </div>
          </div>
        </aside>
      </div>

      {recent.length > 0 ? (
        <section className="designproof-recent" aria-label="Recent sessions">
          <div className="designproof-recent__head">
            <h2 className="designproof-recent__title">Recent work</h2>
            {recent.length > 6 ? (
              <button
                type="button"
                className="font-mono text-meta text-accent underline-offset-2 hover:underline"
                onClick={onToggleShowAll}
              >
                {showAllRecent ? "Show fewer" : "View all"}
              </button>
            ) : null}
          </div>
          <div className="designproof-recent__grid">
            {visible.map((session) => {
              const thumb =
                session.thumbDataUrl ||
                svgSessionThumb({
                  title: session.title,
                  findingCount: session.findingCount,
                  live: session.live,
                  accent: session.mode === "offline" ? "#8A7A68" : "#D4714A",
                });
              const meta = [
                RECENT_MODE_LABEL[session.mode] ?? session.mode,
                typeof session.findingCount === "number"
                  ? `${session.findingCount} ${session.findingCount === 1 ? "finding" : "findings"}`
                  : null,
                session.live === true ? "live" : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
              <button
                key={session.id}
                type="button"
                className="designproof-recent__card"
                onClick={() => onOpenRecent(session)}
              >
                <div className="designproof-recent__thumb" aria-hidden>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumb} alt="" className="designproof-recent__thumb-img" />
                </div>
                <span className="designproof-recent__meta">{meta}</span>
                <span className="designproof-recent__name">{session.title}</span>
              </button>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
