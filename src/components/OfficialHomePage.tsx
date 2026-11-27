import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Globe,
  Mail,
  X,
} from 'lucide-react';

export interface OfficialHomePageProps {
  onNavigate?: (path: string) => void;
}

const CAPABILITIES = [
  {
    index: '01.',
    title: 'Anachronism-Free 3D Globe & 2D Map',
    body: 'Rendered with MapLibre GL JS over sanitized vector tiles with modern borders, highways, and contemporary city labels completely stripped—paired with a seamless zoom-out transition into a Three.js 3D Solar System orbital stage.',
  },
  {
    index: '02.',
    title: 'Single-Year 60 FPS Chronometer',
    body: 'Scrub smoothly across multi-millennium timelines (down to single-year precision, skipping astronomical Year 0) with interval loop playback and zero UI stutter.',
  },
  {
    index: '03.',
    title: 'Quantitative Thematic Overlays',
    body: 'Layer historical population density, pre-industrial night lights, coastline-safe Catmull-Rom maritime trade lanes, classical-source biodiversity records, and smooth fade-envelope mortality heatmaps.',
  },
  {
    index: '04.',
    title: 'AI Spatial Dossier & Streaming Analysis',
    body: 'Draw a bounding box, circle, or select any parcel on the globe to compute exact historical sovereignty shares (/api/spatial-dossier) and stream structured historical synthesis powered by Google Gemini (@google/genai), natively localized in English, Chinese, and German.',
  },
];

const AUDIENCES = [
  {
    segment: 'Academia & Digital Humanities',
    title: 'Universities & Spatial Historians',
    body: 'Verify territorial overlaps, compare multi-civilization timelines, and export quantitative spatial dossiers for academic papers and digital humanities labs.',
  },
  {
    segment: 'Broadcast & Visual Cartography',
    title: 'Documentary & Media Production',
    body: 'Generate historically accurate, anachronism-free map sequences and trade-route visualizations without months of manual GIS cartography.',
  },
  {
    segment: 'Curriculum & Interactive Journalism',
    title: 'EdTech & Interactive Publishing',
    body: 'Embed live temporal maps and programmatic historical geography APIs directly into curricula, textbooks, and digital journalism.',
  },
];

const ARCHITECTURE_METRICS = [
  {
    value: '1',
    unit: 'yr / tick',
    label: 'Single-year historical precision skipping astronomical Year 0',
  },
  {
    value: '< 10 KB',
    unit: 'Shard Index',
    label: 'Epoch-sharded lazy data & Two-Tier Z0–Z9 PMTiles v3 over HTTP 206',
  },
  {
    value: '60',
    unit: 'FPS',
    label: 'Decoupled GPU setFeatureState scrubbing with zero React re-renders',
  },
  {
    value: 'D1 SQL',
    unit: 'Edge Index',
    label: 'Composite time + bbox SQLite queries & 3-language Gemini SSE AI',
  },
];

const ARCHITECTURE_PILLARS = [
  {
    index: '01.',
    title: 'Two-Tier PMTiles v3 & Dissolved Polities',
    body: 'Seam-dissolved OpenStreetMap administrative relations—locked by SHA-256 geometry manifests and strict multi-civilization foreign keys—are compiled from configurable & 500-year auto-bucketed epochs into Z0–Z4 macro and Z5–Z9 detail .pmtiles v3 archives streamed via HTTP 206 byte-range requests, with incremental hot-reload overlays that never degrade tile performance.',
  },
  {
    index: '02.',
    title: 'Dual-Rate GPU Rendering Engine',
    body: 'A decoupled DualRateTimelineStore separates 60 Hz imperative GPU setFeatureState transitions (O(log K) temporal manifest lookups) from throttled React 19 UI updates—paired with epoch-sharded lazy JSON loading (index.json + content-hashed epochs/*.json) that keeps zero dataset payload inside the browser JS bundle.',
  },
  {
    index: '03.',
    title: 'Edge Spatial Compute & Google Gemini AI Pipeline',
    body: 'Stateless Cloudflare Workers query composite (valid_from, valid_to) and bounding-box indexes on Cloudflare D1 (Edge SQLite) for millisecond /api/spatial-dossier sovereignty breakdowns, transactional row-level upserts, and streaming Server-Sent Events (SSE) synthesis via the Google Gemini API (@google/genai), with cloud-scale AI indexing expanding onto Google Cloud.',
  },
];

const PRICING_TIERS = [
  {
    id: 'community',
    name: 'Community',
    price: '$0',
    cadence: '/ month',
    contactEmail: null as string | null,
    audience: 'For individual learners & explorers',
    features: [
      'Full access to the 3D Globe & 2D Map',
      'Standard single-year timeline & core overlays',
      'Limited daily Gemini AI Spatial Dossier queries',
    ],
    ctaLabel: 'Launch Free',
    ctaKind: 'atlas' as const,
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '$19',
    cadence: '/ month',
    contactEmail: null as string | null,
    audience: 'For researchers, analysts & creators',
    features: [
      'Unlimited Gemini AI Spatial Dossiers & deep synthesis',
      'High-resolution map & dataset exports (GeoJSON / SVG / PNG)',
      'Custom historical dataset upload & private workspaces',
      'Priority access to new epoch layers',
    ],
    ctaLabel: 'Join Pro Early Access',
    ctaKind: 'pro_modal' as const,
  },
  {
    id: 'institutional',
    name: 'Institutional & API',
    price: 'Custom Pricing',
    cadence: '',
    contactEmail: 'devteamcontact@clioatlas.org' as string | null,
    audience: 'For universities, media studios & EdTech',
    features: [
      'Programmatic access to /api/spatial-dossier & vector tile endpoints',
      'Multi-seat campus / team licensing & SSO',
      'Custom historical boundary & thematic data ingestion',
      'Dedicated SLA & technical support',
    ],
    ctaLabel: 'Contact Sales',
    ctaKind: 'sales_mailto' as const,
  },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const OfficialBrandMark: React.FC = () => (
  <svg
    viewBox="0 0 20 20"
    className="w-4 h-4 shrink-0 text-sky-400"
    fill="none"
    aria-hidden="true"
  >
    <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.4" />
    <ellipse cx="10" cy="10" rx="3.5" ry="8" stroke="currentColor" strokeWidth="1.1" />
    <line x1="2" y1="10" x2="18" y2="10" stroke="currentColor" strokeWidth="1.1" />
  </svg>
);

export const OfficialSiteFooter: React.FC<{ onNavigate?: (path: string) => void }> = ({
  onNavigate,
}) => {
  const handleInternalLink = (e: React.MouseEvent<HTMLAnchorElement>, target: string) => {
    if (!onNavigate) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <footer className="border-t border-white/[0.08] bg-[#04060B]">
      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-8">
          <div className="space-y-2 text-sm text-slate-400">
            <div className="font-display text-[15px] font-semibold text-white tracking-tight">
              Clio Atlas LLC
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              30 N Gould St Ste N, Sheridan, WY 82801, United States
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 pt-1">
              <span>
                Contact:{' '}
                <a
                  href="mailto:devteamcontact@clioatlas.org"
                  className="font-mono text-sky-300 hover:text-sky-200 transition-colors atlas-focus rounded"
                >
                  devteamcontact@clioatlas.org
                </a>
              </span>
              <span className="text-slate-700" aria-hidden="true">
                |
              </span>
              <span>
                GitHub:{' '}
                <a
                  href="https://github.com/shanoa-source"
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-slate-300 hover:text-white transition-colors atlas-focus rounded"
                >
                  github.com/shanoa-source
                </a>
              </span>
            </div>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400"
          >
            <a
              href="/atlas"
              onClick={(e) => handleInternalLink(e, '/atlas')}
              className="text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 atlas-focus rounded"
            >
              3D Atlas
            </a>
            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>
            <a
              href="/#architecture"
              onClick={(e) => {
                if (typeof window !== 'undefined' && window.location.pathname === '/') {
                  return;
                }
                handleInternalLink(e, '/#architecture');
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 atlas-focus rounded"
            >
              Technology
            </a>
            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>
            <a
              href="/#pricing"
              onClick={(e) => {
                if (typeof window !== 'undefined' && window.location.pathname === '/') {
                  return;
                }
                handleInternalLink(e, '/#pricing');
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 atlas-focus rounded"
            >
              Pricing
            </a>
            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>
            <a
              href="/privacy"
              onClick={(e) => handleInternalLink(e, '/privacy')}
              data-testid="footer-privacy-link"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 atlas-focus rounded"
            >
              Privacy Policy
            </a>
            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>
            <a
              href="/terms"
              onClick={(e) => handleInternalLink(e, '/terms')}
              data-testid="footer-terms-link"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 atlas-focus rounded"
            >
              Terms of Service
            </a>
          </nav>
        </div>

        <div className="mt-8 pt-6 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>© 2026 Clio Atlas LLC. All rights reserved.</span>
          <span className="font-mono text-[11px] text-slate-500">
            Wyoming, United States · Programmable Historical GIS
          </span>
        </div>
      </div>
    </footer>
  );
};

export const OfficialHomePage: React.FC<OfficialHomePageProps> = ({ onNavigate }) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [proModalOpen, setProModalOpen] = useState(false);
  const [proEmail, setProEmail] = useState('');
  const [proOrg, setProOrg] = useState('');
  const [proUseCase, setProUseCase] = useState('Research & Academia');
  const [proError, setProError] = useState<string | null>(null);
  const [proSubmitted, setProSubmitted] = useState(false);

  useEffect(() => {
    if (!proModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proModalOpen]);

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!onNavigate) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };

  const handleOpenProModal = () => {
    setProError(null);
    setProSubmitted(false);
    setProModalOpen(true);
  };

  const handleProSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = proEmail.trim();
    if (!cleaned || !EMAIL_PATTERN.test(cleaned)) {
      setProError('Please enter a valid work or academic email address.');
      return;
    }
    setProError(null);
    setProSubmitted(true);
  };

  const proMailtoHref = `mailto:devteamcontact@clioatlas.org?subject=${encodeURIComponent(
    'Clio Atlas Pro Early Access Request',
  )}&body=${encodeURIComponent(
    `Email: ${proEmail.trim()}\nOrganization: ${proOrg.trim() || 'Individual'}\nPrimary Use Case: ${proUseCase}\n`,
  )}`;

  return (
    <div className="min-h-screen bg-[#05070C] text-slate-100 antialiased selection:bg-sky-400/25 selection:text-sky-100">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#05070C]/95">
        <div className="max-w-6xl mx-auto h-16 px-5 sm:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single Clean Brand Wordmark */}
          <a
            href="/"
            onClick={(e) => handleNavClick(e, '/')}
            className="inline-flex items-center gap-2 font-display text-[15px] font-semibold tracking-tight text-white whitespace-nowrap shrink-0 atlas-focus rounded-md"
          >
            <OfficialBrandMark />
            <span>Clio Atlas</span>
          </a>

          {/* Zone 2: 5 Single-Line Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400"
          >
            <a
              href="#capabilities"
              className="hover:text-white transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#use-cases"
              className="hover:text-white transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Use Cases
            </a>
            <a
              href="#architecture"
              className="hover:text-white transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#pricing"
              className="hover:text-white transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <a
              href="#about"
              className="hover:text-white transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              About
            </a>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <a
            href="/app"
            onClick={(e) => handleNavClick(e, '/app')}
            data-testid="topbar-launch-atlas"
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-sky-400 hover:bg-sky-300 text-xs font-semibold text-slate-950 transition-colors duration-150 whitespace-nowrap shrink-0 atlas-focus"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Launch Live 3D Atlas</span>
          </a>
        </div>
      </header>

      <main>
        {/* 1. HERO SECTION */}
        <section className="relative overflow-hidden border-b border-white/[0.08]">
          {/* Subtle Geodesic Coordinate Grid Atmosphere */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                'radial-gradient(ellipse 75% 48% at 50% 0%, rgba(56, 189, 248, 0.085) 0%, rgba(226, 192, 141, 0.025) 45%, rgba(5, 7, 12, 0) 78%), linear-gradient(rgba(226, 232, 240, 0.024) 1px, transparent 1px), linear-gradient(90deg, rgba(226, 232, 240, 0.024) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 72px 72px, 72px 72px',
            }}
          />

          <div className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-14 sm:pt-20 pb-16 sm:pb-24">
            <div className="max-w-4xl">
              <p className="text-xs font-mono text-slate-400 tracking-wide">
                Clio Atlas LLC · Spatiotemporal Historical GIS · 3D Globe &amp; 2D Map
              </p>

              <h1 className="mt-4 font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold tracking-[-0.03em] leading-[1.07] text-white [text-wrap:balance]">
                Programmable Historical GIS &amp; AI Spatial Intelligence
              </h1>

              <p className="mt-6 text-base sm:text-lg text-slate-300 leading-relaxed max-w-3xl">
                Clio Atlas unifies multi-civilization historical datasets onto a single-year
                precision 3D globe and 2D map. Built for researchers, media studios, and educators
                to explore anachronism-free historical borders, compute regional sovereignty, and
                run real-time Gemini AI spatial analysis in the browser.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <a
                  href="/app"
                  onClick={(e) => handleNavClick(e, '/app')}
                  data-testid="hero-launch-atlas-cta"
                  className="inline-flex items-center justify-center gap-2.5 h-12 px-6 rounded-xl bg-sky-400 hover:bg-sky-300 text-sm font-semibold text-slate-950 shadow-[0_0_28px_rgba(56,189,248,0.22)] transition-all duration-150 whitespace-nowrap shrink-0 atlas-focus"
                >
                  <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Launch Live 3D Atlas</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>

                <a
                  href="#pricing"
                  data-testid="hero-pricing-cta"
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl border border-white/[0.14] hover:border-white/[0.26] bg-white/[0.03] hover:bg-white/[0.06] text-sm font-medium text-slate-100 transition-colors duration-150 whitespace-nowrap shrink-0 atlas-focus"
                >
                  <span>View Pricing &amp; API</span>
                </a>
              </div>
            </div>

            {/* Genuine Live Product Capture Viewport */}
            <div className="mt-12 sm:mt-14">
              <div className="rounded-2xl border border-white/[0.11] bg-[#090D16] overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.65)]">
                <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 border-b border-white/[0.08] bg-[#070B12] text-[11px] font-mono tabular-nums text-slate-400">
                  <div className="flex items-center gap-2.5 min-w-0 truncate">
                    <span className="text-slate-200 shrink-0">clioatlas.org/app</span>
                    <span className="hidden sm:inline text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="hidden sm:inline text-[#E2C08D] truncate">
                      454 BCE · Classical Athens &amp; Aegean
                    </span>
                    <span className="hidden lg:inline text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="hidden lg:inline text-slate-400 truncate">
                      3D Globe + Spatial Dossier &amp; Gemini SSE
                    </span>
                  </div>
                  <a
                    href="/app"
                    onClick={(e) => handleNavClick(e, '/app')}
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 atlas-focus rounded"
                  >
                    <span>Open Live Session</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </div>

                {!heroImgFailed ? (
                  <a
                    href="/app"
                    onClick={(e) => handleNavClick(e, '/app')}
                    aria-label="Open interactive Clio Atlas 3D globe"
                    className="block group relative bg-[#05070C] focus-visible:outline-none"
                  >
                    <img
                      src="/images/clio-atlas-live-preview.png"
                      alt="Live capture of Clio Atlas running in the browser: anachronism-free 3D globe showing Classical Athens in 454 BCE with population density heatmap, Catmull-Rom maritime trade lanes, quantitative scale legend, right-hand Spatial Dossier sovereignty readout, and Google Gemini AI analysis panel."
                      width={1440}
                      height={900}
                      loading="eager"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-auto block transition-transform duration-300 group-hover:scale-[1.004]"
                    />
                  </a>
                ) : (
                  <div className="aspect-[16/10] flex flex-col items-center justify-center p-10 bg-gradient-to-br from-[#0A101D] via-[#070B13] to-[#05070C] text-center">
                    <Globe className="w-10 h-10 text-sky-400/80 mb-3" aria-hidden="true" />
                    <div className="font-display text-base font-semibold text-white">
                      Clio Atlas Live 3D Globe &amp; Spatial Dossier
                    </div>
                    <p className="text-xs text-slate-400 mt-1 max-w-md">
                      MapLibre GL JS 3D Globe with single-year chronometer, quantitative overlays,
                      and streaming Gemini AI spatial synthesis.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. CORE PRODUCT CAPABILITIES */}
        <section id="capabilities" className="scroll-mt-16 border-b border-white/[0.08] py-20 sm:py-24">
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono text-[#E2C08D]">Core Product Capabilities</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Built for Precision Historical Mapping
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-px rounded-2xl overflow-hidden border border-white/[0.08] bg-white/[0.08]">
              {CAPABILITIES.map((cap) => (
                <article
                  key={cap.index}
                  className="p-7 sm:p-8 bg-[#0A0E17] hover:bg-[#0D1320] transition-colors duration-200"
                >
                  <div className="text-xs font-mono tabular-nums text-sky-400">{cap.index}</div>
                  <h3 className="mt-3 font-display text-lg font-semibold text-white tracking-tight">
                    {cap.title}
                  </h3>
                  <p className="mt-3 text-sm text-slate-300 leading-relaxed">{cap.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 3. WHO IT'S FOR */}
        <section id="use-cases" className="scroll-mt-16 border-b border-white/[0.08] py-20 sm:py-24">
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono text-[#E2C08D]">Who It’s For</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Designed for Research, Media &amp; Education
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 border-t border-b border-white/[0.08] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
              {AUDIENCES.map((item) => (
                <article key={item.title} className="py-7 lg:py-9 lg:px-7 first:lg:pl-0 last:lg:pr-0">
                  <div className="text-xs font-mono text-slate-400">{item.segment}</div>
                  <h3 className="mt-2.5 font-display text-lg font-semibold text-white tracking-tight">
                    {item.title}
                  </h3>
                  <p className="mt-3 text-sm text-slate-300 leading-relaxed">{item.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 4. TECHNOLOGY & ARCHITECTURE */}
        <section id="architecture" className="scroll-mt-16 border-b border-white/[0.08] py-20 sm:py-24">
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono text-[#E2C08D]">Technology &amp; Cloud Scale</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Engineering Architecture
              </h2>
            </div>

            {/* Adjacent Quantitative Proof Strip */}
            <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 border border-white/[0.08] rounded-2xl overflow-hidden divide-y lg:divide-y-0 divide-x divide-white/[0.08] bg-[#0A0E17]">
              {ARCHITECTURE_METRICS.map((m) => (
                <div key={m.label} className="p-5 sm:p-6">
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-2xl sm:text-[26px] font-semibold text-white">
                      {m.value}
                    </span>
                    <span className="text-xs text-sky-400">{m.unit}</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400 leading-relaxed">{m.label}</p>
                </div>
              ))}
            </div>

            {/* Technical Pillars Ledger */}
            <div className="mt-10 border-t border-white/[0.08] divide-y divide-white/[0.08]">
              {ARCHITECTURE_PILLARS.map((pillar) => (
                <div
                  key={pillar.index}
                  className="py-7 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-8 items-start"
                >
                  <div className="md:col-span-5 flex items-baseline gap-3">
                    <span className="text-xs font-mono tabular-nums text-sky-400 shrink-0">
                      {pillar.index}
                    </span>
                    <h3 className="font-display text-lg font-semibold text-white tracking-tight">
                      {pillar.title}
                    </h3>
                  </div>
                  <p className="md:col-span-7 text-sm text-slate-300 leading-relaxed">
                    {pillar.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. BUSINESS MODEL & PRICING */}
        <section id="pricing" className="scroll-mt-16 border-b border-white/[0.08] py-20 sm:py-24">
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono text-[#E2C08D]">Business Model &amp; Plans</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Simple, Scalable Pricing
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
                Open-core access for individual exploration. Paid tiers for high-throughput AI
                analysis, publication exports, and API integration.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
              {PRICING_TIERS.map((tier) => (
                <article
                  key={tier.id}
                  data-testid={`pricing-tier-${tier.id}`}
                  className="flex flex-col justify-between rounded-2xl p-7 border bg-[#0A0E17] border-white/[0.09] hover:border-white/[0.16] transition-colors duration-200"
                >
                  <div>
                    <h3 className="font-display text-lg font-semibold text-white tracking-tight">
                      {tier.name}
                    </h3>

                    {tier.contactEmail ? (
                      <div className="mt-4">
                        <div className="font-display text-2xl font-semibold text-white tracking-tight">
                          {tier.price}
                        </div>
                        <a
                          href={`mailto:${tier.contactEmail}?subject=Clio%20Atlas%20Institutional%20%26%20API%20Inquiry`}
                          className="mt-1 inline-block text-xs font-mono text-sky-300 hover:text-sky-200 transition-colors atlas-focus rounded"
                        >
                          {tier.contactEmail}
                        </a>
                      </div>
                    ) : (
                      <div className="mt-4 flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-3xl font-semibold text-white tracking-tight">
                          {tier.price}
                        </span>
                        {tier.cadence && (
                          <span className="text-xs text-slate-400">{tier.cadence}</span>
                        )}
                      </div>
                    )}

                    <p className="mt-2 text-xs text-slate-400">{tier.audience}</p>

                    <ul className="mt-6 pt-6 border-t border-white/[0.07] space-y-3 text-sm text-slate-300">
                      {tier.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5 leading-snug">
                          <Check
                            className="w-4 h-4 text-sky-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-8 pt-2">
                    {tier.ctaKind === 'atlas' && (
                      <a
                        href="/app"
                        onClick={(e) => handleNavClick(e, '/app')}
                        className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-white/[0.14] hover:border-white/[0.26] bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white transition-colors duration-150 whitespace-nowrap atlas-focus"
                      >
                        <span>{tier.ctaLabel}</span>
                        <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                      </a>
                    )}

                    {tier.ctaKind === 'pro_modal' && (
                      <button
                        type="button"
                        onClick={handleOpenProModal}
                        data-testid="pricing-pro-cta"
                        className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-sm font-semibold text-slate-950 transition-colors duration-150 cursor-pointer whitespace-nowrap atlas-focus"
                      >
                        <span>{tier.ctaLabel}</span>
                        <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                      </button>
                    )}

                    {tier.ctaKind === 'sales_mailto' && (
                      <a
                        href="mailto:devteamcontact@clioatlas.org?subject=Clio%20Atlas%20Institutional%20%26%20API%20Inquiry"
                        data-testid="pricing-sales-cta"
                        className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-white/[0.14] hover:border-white/[0.26] bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white transition-colors duration-150 whitespace-nowrap atlas-focus"
                      >
                        <Mail className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                        <span>{tier.ctaLabel}</span>
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 6. ABOUT CLIO ATLAS LLC */}
        <section id="about" className="scroll-mt-16 py-20 sm:py-24">
          <div className="max-w-6xl mx-auto px-5 sm:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
              <div className="lg:col-span-5">
                <p className="text-xs font-mono text-[#E2C08D]">Company</p>
                <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
                  About Clio Atlas LLC
                </h2>
                <p className="mt-3 text-xs font-mono text-slate-400">
                  Sheridan, Wyoming · United States
                </p>
              </div>

              <div className="lg:col-span-7 space-y-6">
                <p className="text-base text-slate-300 leading-relaxed">
                  Founded by <strong className="font-semibold text-white">Bo Cheng</strong>{' '}
                  (Founder &amp; Lead Developer), Clio Atlas LLC is a Wyoming-based software
                  company building next-generation spatiotemporal GIS and AI tools for historical
                  geography. Our mission is to turn fragmented historical records into an
                  interactive, queryable, and programmable global atlas.
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <a
                    href="/app"
                    onClick={(e) => handleNavClick(e, '/app')}
                    className="inline-flex items-center gap-2 text-sm font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap atlas-focus rounded"
                  >
                    <span>Launch Live 3D Atlas</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </a>
                  <span className="text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <a
                    href="mailto:devteamcontact@clioatlas.org"
                    className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white transition-colors whitespace-nowrap atlas-focus rounded"
                  >
                    <span>devteamcontact@clioatlas.org</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <OfficialSiteFooter onNavigate={onNavigate} />

      {/* Pro Early Access Dialog (Mounted only on explicit user click) */}
      {proModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pro-early-access-title"
          data-testid="pro-early-access-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setProModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl atlas-popover atlas-surface-rim p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="pro-early-access-title"
                  className="font-display text-lg font-semibold text-white tracking-tight"
                >
                  Join Clio Atlas Pro Early Access
                </h3>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  $19 / month · Unlimited Gemini AI Spatial Dossiers, GeoJSON/SVG/PNG exports, and
                  private historical workspaces.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProModalOpen(false)}
                aria-label="Close Pro Early Access dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer atlas-focus"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!proSubmitted ? (
              <form onSubmit={handleProSubmit} noValidate className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="pro-email-input"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Work or Academic Email
                  </label>
                  <input
                    id="pro-email-input"
                    type="email"
                    required
                    value={proEmail}
                    onChange={(e) => {
                      setProEmail(e.target.value);
                      if (proError) setProError(null);
                    }}
                    placeholder="researcher@university.edu"
                    className="w-full h-10 px-3 rounded-lg atlas-well text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70 transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pro-org-input"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Organization / Studio (Optional)
                  </label>
                  <input
                    id="pro-org-input"
                    type="text"
                    value={proOrg}
                    onChange={(e) => setProOrg(e.target.value)}
                    placeholder="University lab, documentary studio, or independent"
                    className="w-full h-10 px-3 rounded-lg atlas-well text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70 transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pro-usecase-select"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Primary Workflow
                  </label>
                  <select
                    id="pro-usecase-select"
                    value={proUseCase}
                    onChange={(e) => setProUseCase(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg atlas-well text-sm text-white bg-[#060911] focus:outline-none focus:border-sky-400/70 transition-colors"
                  >
                    <option value="Research & Academia">Research &amp; Academia</option>
                    <option value="Documentary & Media Production">
                      Documentary &amp; Media Production
                    </option>
                    <option value="EdTech & Interactive Publishing">
                      EdTech &amp; Interactive Publishing
                    </option>
                    <option value="Independent Historical Analysis">
                      Independent Historical Analysis
                    </option>
                  </select>
                </div>

                {proError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{proError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setProModalOpen(false)}
                    className="h-9 px-3.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer atlas-focus"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="pro-early-access-submit"
                    className="h-9 px-4 rounded-lg bg-sky-400 hover:bg-sky-300 text-xs font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap atlas-focus"
                  >
                    Request Early Access
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-5 space-y-4" data-testid="pro-early-access-confirmed">
                <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-4 text-xs text-emerald-100">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold text-white">Early Access Request Recorded</div>
                    <p className="text-slate-300 leading-relaxed">
                      We prepared your onboarding details for{' '}
                      <span className="font-mono text-sky-300">{proEmail.trim()}</span> (
                      {proUseCase}). Send your request directly to our team to prioritize workspace
                      provisioning.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <a
                    href={proMailtoHref}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-sky-400 hover:bg-sky-300 text-xs font-semibold text-slate-950 transition-colors whitespace-nowrap atlas-focus"
                  >
                    <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Email devteamcontact@clioatlas.org</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setProModalOpen(false)}
                    className="h-9 px-3.5 rounded-lg border border-white/[0.12] text-xs font-medium text-slate-200 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer atlas-focus"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
