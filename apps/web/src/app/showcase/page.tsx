import Link from "next/link";
import { listTemplates, motionPackIdsFor, type DesignTemplate, type MotionPackId } from "@designproof/design-skills";
import { ProductShell } from "@/components/shell";
import { ShowcaseAnthologyReel } from "@/components/showcase/ShowcaseAnthologyReel";
import { SpecimenPreview } from "@/components/showcase/SpecimenPreview";
import { specimenHtmlSrc, specimenOpenHref } from "@/components/showcase/specimenSrc";
import "./showcase.css";

export const dynamic = "force-static";
export const metadata = {
  title: "DesignProof specimens — craft reels, not theme packs",
  description:
    "Crease cricket and Baseline tennis matchday plus research-backed site kinds — real pages you can open; the hero tours the strongest moment from each specimen.",
};

type FilmstripCell = {
  key: string;
  label: string;
  marketJob: string;
  siteKind: string;
  index: string;
  href: string;
  src: string;
  motionPacks: MotionPackId[];
};

/** Hand-crafted sport specimens — pinned near the top of the filmstrip (not engine templates). */
const CREASE_CELL: Omit<FilmstripCell, "index"> = {
  key: "crease",
  label: "Crease",
  marketJob:
    "Cricket matchday companion — Core six multipage IA, glance-live score spine, pavilion-evening taste.",
  siteKind: "sport-matchday",
  motionPacks: [],
  href: "/crease",
  src: "/crease",
};

const BASELINE_CELL: Omit<FilmstripCell, "index"> = {
  key: "baseline",
  label: "Baseline",
  marketJob:
    "Tennis court board — nested sets|games|points, server + pressure flags, best-of-3/5 lens, light-airy taste.",
  siteKind: "sport-matchday",
  motionPacks: [],
  href: "/baseline",
  src: "/baseline",
};

function buildFilmstrip(): FilmstripCell[] {
  const templates = listTemplates().map((t: DesignTemplate, i) => ({
    key: t.key,
    label: t.label,
    marketJob: t.marketJob,
    siteKind: t.siteKind,
    index: String(i + 3).padStart(2, "0"),
    href: specimenOpenHref(t.key),
    src: specimenHtmlSrc(t.key),
    motionPacks: motionPackIdsFor({ siteKind: t.siteKind, taste: t.brief.taste }),
  }));
  return [
    {
      ...CREASE_CELL,
      index: "01",
    },
    {
      ...BASELINE_CELL,
      index: "02",
    },
    ...templates,
  ];
}

/**
 * Specimen gallery — hero anthology (slow cross-template tour) + filmstrip (hover-only reels).
 * Metadata only in the page payload; specimen HTML loads lazily via /api/design/html.
 * Crease + Baseline pinned first — sport matchday proof outside the engine template catalog.
 */
export default function ShowcaseGalleryPage() {
  const offerings = buildFilmstrip();
  const anthologySlides = offerings.map((o) => ({
    key: o.key,
    label: o.label,
    marketJob: o.marketJob,
    index: o.index,
    href: o.href,
  }));

  return (
    <ProductShell active="showcase">
    <div className="sx-root" data-testid="showcase-gallery">
      <div className="sx-grain" aria-hidden="true" />
      <div className="sx-shell">
        <section className="sx-stage" aria-labelledby="sx-hero-title">
          <div className="sx-stage-mast">
            <p className="sx-kicker">Craft reels · not theme packs</p>
            <h1 id="sx-hero-title" className="sx-display">
              DesignProof specimens
            </h1>
            <p className="sx-lede">
              Crease and Baseline open the strip — live cricket and tennis matchdays built outside
              the template catalog. Each reel above tours the strongest moment from a specimen;
              hover a cell below to preview it, or tap to open the full page.
            </p>
            <div className="sx-hero-actions">
              <Link className="sx-nav-cta" href="/crease" prefetch={false}>
                Open Crease
              </Link>
              <a className="sx-btn-ghost" href="#reels">
                Browse all specimens
              </a>
            </div>
          </div>

          <article className="sx-stage-reel" aria-label="Featured craft tour across specimens">
            <div className="sx-reel-chrome" aria-hidden="true">
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
            </div>
            <ShowcaseAnthologyReel slides={anthologySlides} totalCount={offerings.length} dwellMs={5200} />
            <div className="sx-reel-chrome sx-reel-chrome-end" aria-hidden="true">
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
              <span className="sx-sprocket" />
            </div>
          </article>
        </section>

        <section className="sx-filmstrip" id="reels" aria-labelledby="sx-reels-title">
          <div className="sx-index-head">
            <h2 id="sx-reels-title">The filmstrip</h2>
            <p>
              {offerings.length} specimens. Hover a cell on desktop to preview its reel; on touch,
              tap to open the page. Nothing autoplays in the strip.
            </p>
          </div>

          <ol className="sx-cells">
            {offerings.map((o) => (
              <li key={o.key} className="sx-cell">
                <Link
                  className="sx-cell-link"
                  href={o.href}
                  prefetch={false}
                  data-testid={`showcase-link-${o.key}`}
                  data-pinned={
                    o.key === "crease" ? "crease" : o.key === "baseline" ? "baseline" : undefined
                  }
                  data-motion-packs={o.motionPacks.join(",")}
                >
                  <div className="sx-cell-frame">
                    <div className="sx-cell-sprockets" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <span />
                    </div>
                    <SpecimenPreview
                      className="sx-thumb sx-thumb-reel"
                      title={`${o.label} craft reel`}
                      src={o.src}
                      designWidth={1440}
                      designHeight={900}
                      mode="cinema"
                      prefer="figure"
                      decorative
                      lazy
                      autoplayInView={false}
                      testId={`showcase-thumb-${o.key}`}
                    />
                    <div className="sx-cell-sprockets sx-cell-sprockets-end" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                  <div className="sx-cell-meta">
                    <span className="sx-num" aria-hidden="true">
                      {o.index}
                    </span>
                    <div className="sx-row-copy">
                      <h3>{o.label}</h3>
                      <p className="sx-kind">{o.siteKind}</p>
                    </div>
                    <p className="sx-row-job">{o.marketJob}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <footer className="sx-foot">
          <p>
            Every specimen above is a real page in this app — open one, or run your own through the
            studio.
          </p>
        </footer>
      </div>
    </div>
    </ProductShell>
  );
}
