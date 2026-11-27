import React from 'react';
import { ArrowLeft, Globe } from 'lucide-react';
import { OfficialBrandMark, OfficialSiteFooter } from './OfficialHomePage';

interface LegalPageProps {
  kind: 'privacy' | 'terms';
  onNavigate?: (path: string) => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({ kind, onNavigate }) => {
  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!onNavigate) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };

  const isPrivacy = kind === 'privacy';

  return (
    <div className="min-h-screen bg-[#05070C] text-slate-100 antialiased selection:bg-sky-400/25 selection:text-sky-100 flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#05070C]/95">
        <div className="max-w-6xl mx-auto h-16 px-5 sm:px-8 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => handleNavClick(e, '/')}
            className="inline-flex items-center gap-2 font-display text-[15px] font-semibold tracking-tight text-white whitespace-nowrap shrink-0 atlas-focus rounded-md"
          >
            <OfficialBrandMark />
            <span>Clio Atlas</span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400"
          >
            <a
              href="/"
              onClick={(e) => handleNavClick(e, '/')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </a>
            <a
              href="/privacy"
              onClick={(e) => handleNavClick(e, '/privacy')}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                isPrivacy ? 'text-white' : 'hover:text-white'
              }`}
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => handleNavClick(e, '/terms')}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                !isPrivacy ? 'text-white' : 'hover:text-white'
              }`}
            >
              Terms of Service
            </a>
          </nav>

          <a
            href="/app"
            onClick={(e) => handleNavClick(e, '/app')}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-sky-400 hover:bg-sky-300 text-xs font-semibold text-slate-950 transition-colors duration-150 whitespace-nowrap shrink-0 atlas-focus"
          >
            <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Launch Live 3D Atlas</span>
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-5 sm:px-8 py-14 sm:py-20">
        <a
          href="/"
          onClick={(e) => handleNavClick(e, '/')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors mb-8 atlas-focus rounded"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Clio Atlas Home</span>
        </a>

        {isPrivacy ? (
          <article className="space-y-8" data-testid="legal-privacy-page">
            <header className="border-b border-white/[0.08] pb-6">
              <p className="text-xs font-mono text-[#E2C08D]">
                Clio Atlas LLC · Legal Documentation
              </p>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
                Privacy Policy
              </h1>
              <p className="mt-2 text-xs font-mono text-slate-400">
                Effective Date: November 17, 2026 · Last Updated: November 23, 2026
              </p>
            </header>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">1. Overview</h2>
              <p>
                Clio Atlas LLC (&ldquo;Clio Atlas,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or
                &ldquo;our&rdquo;), a Wyoming limited liability company headquartered at 30 N Gould
                St Ste N, Sheridan, WY 82801, United States, respects your privacy. This Privacy
                Policy explains what information is processed when you visit our website, launch
                the interactive 3D Atlas, or integrate with our spatial APIs.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Anonymous Exploration &amp; Local Browser Storage
              </h2>
              <p>
                Community access to the interactive 3D globe and 2D historical map requires no user
                account, login credentials, or personal profile. Interface language preferences and
                optional user-supplied Gemini API channel configurations are stored exclusively in
                your browser&rsquo;s local storage (<code className="font-mono text-sky-300">localStorage</code>)
                and are never sold or shared with third-party data brokers or advertising networks.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                3. AI Spatial Analysis &amp; Edge Request Processing
              </h2>
              <p>
                When you submit a question in the AI Spatial Analysis sidebar or query{' '}
                <code className="font-mono text-sky-300">/api/spatial-dossier</code> and{' '}
                <code className="font-mono text-sky-300">/api/chat</code>, your selected year,
                geographic bounding coordinates, active thematic layers, and prompt text are
                transmitted transiently to stateless edge endpoints and the Google Gemini API (
                <code className="font-mono text-sky-300">@google/genai</code>) solely to compute
                sovereignty breakdowns and generate your response. We do not use private customer
                queries to sell personal profiles.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Vector Tile Delivery &amp; Infrastructure Security
              </h2>
              <p>
                Historical vector tile archives (PMTiles v3), epoch-sharded business datasets, and
                application assets are delivered over HTTPS via edge CDN and database infrastructure
                (Cloudflare Pages, Workers, D1, R2, and Google Cloud services). Standard operational
                request metadata (such as HTTP status codes and rate-limit counters) may be
                processed temporarily to ensure availability, prevent abuse, and protect platform
                reliability.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                5. Commercial Inquiries &amp; Contact
              </h2>
              <p>
                If you contact Clio Atlas LLC for Pro Early Access, Institutional licensing, or API
                agreements, we use your email address and organization details strictly to respond
                to your request and administer your subscription. To request access, correction, or
                deletion of correspondence records, contact{' '}
                <a
                  href="mailto:devteamcontact@clioatlas.org"
                  className="font-mono text-sky-300 hover:text-sky-200"
                >
                  devteamcontact@clioatlas.org
                </a>
                .
              </p>
            </section>
          </article>
        ) : (
          <article className="space-y-8" data-testid="legal-terms-page">
            <header className="border-b border-white/[0.08] pb-6">
              <p className="text-xs font-mono text-[#E2C08D]">
                Clio Atlas LLC · Legal Documentation
              </p>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
                Terms of Service
              </h1>
              <p className="mt-2 text-xs font-mono text-slate-400">
                Effective Date: November 17, 2026 · Governing Law: State of Wyoming, USA
              </p>
            </header>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                1. Acceptance of Terms
              </h2>
              <p>
                By accessing or using Clio Atlas (including the website, the live 3D Atlas
                application at <code className="font-mono text-sky-300">/app</code> and{' '}
                <code className="font-mono text-sky-300">/atlas</code>, vector tile services, and
                spatial APIs), you agree to be bound by these Terms of Service between you and Clio
                Atlas LLC, 30 N Gould St Ste N, Sheridan, WY 82801, United States.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                2. Service Tiers &amp; Acceptable Use
              </h2>
              <p>
                Community access is provided for individual learning and exploration subject to
                fair-use daily query limits. Pro ($19/month) and Institutional &amp; API (custom
                institutional licensing via{' '}
                <a
                  href="mailto:devteamcontact@clioatlas.org"
                  className="font-mono text-sky-300 hover:text-sky-200"
                >
                  devteamcontact@clioatlas.org
                </a>
                ) plans grant expanded AI synthesis quotas, export capabilities, and programmatic
                API entitlements as specified in your order or enterprise agreement. You agree not
                to scrape, overload, reverse-engineer proprietary server endpoints, or bypass rate
                limits.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                3. Historical Cartography &amp; AI Synthesis Disclaimer
              </h2>
              <p>
                Historical boundaries, demographic densities, maritime routes, and AI-generated
                syntheses are compiled from scholarly syntheses, classical sources, and dissolved
                OpenStreetMap geometries for research, educational, and media illustration
                purposes. Because ancient and historical borders frequently reflect scholarly debate
                and gradual spheres of influence, Clio Atlas is provided &ldquo;as is&rdquo;
                without warranties of absolute historiographical completeness and must not be used
                for modern legal surveying, maritime navigation, or safety-critical operations.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                4. Intellectual Property
              </h2>
              <p>
                All platform software, visual design, compiled schema pipelines, and Clio Atlas
                trademarks are the property of Clio Atlas LLC or its licensors. OpenStreetMap
                underlying geometry contributions remain subject to the Open Database License
                (ODbL). Paid Pro and Institutional subscribers retain rights to publish exported
                maps and spatial dossiers subject to attribution guidelines in their plan terms.
              </p>
            </section>

            <section className="space-y-3 text-sm text-slate-300 leading-relaxed">
              <h2 className="font-display text-lg font-semibold text-white">
                5. Limitation of Liability &amp; Governing Law
              </h2>
              <p>
                To the maximum extent permitted by law, Clio Atlas LLC shall not be liable for any
                indirect, incidental, special, or consequential damages arising out of your use of
                the service. These Terms are governed by the laws of the State of Wyoming, United
                States, without regard to conflict-of-law principles. For legal notices or
                enterprise agreements, contact{' '}
                <a
                  href="mailto:devteamcontact@clioatlas.org"
                  className="font-mono text-sky-300 hover:text-sky-200"
                >
                  devteamcontact@clioatlas.org
                </a>
                .
              </p>
            </section>
          </article>
        )}
      </main>

      <OfficialSiteFooter onNavigate={onNavigate} />
    </div>
  );
};
