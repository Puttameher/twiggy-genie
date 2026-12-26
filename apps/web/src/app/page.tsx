"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal
} from "lucide-react";

interface ShowcaseSlide {
  id: string;
  label: string;
  title: string;
  description: string;
}

const SLIDES: ShowcaseSlide[] = [
  {
    id: "genie",
    label: "Genie",
    title: "Genie",
    description:
      "Conversational ordering across 6 Indian cities in English or Hinglish — powered exclusively by 10 typed Streamable HTTP MCP tools with live tool traces."
  },
  {
    id: "kernel",
    label: "Safety Kernel",
    title: "Safety Kernel",
    description:
      "One deterministic backend module enforcing allergen synonyms, unknown-allergen blocking, Jain/veg/egg diets, IST overnight hours, and prompt-injection stripping."
  },
  {
    id: "evals",
    label: "Proof & Live Tracking",
    title: "Proof & Live Ops",
    description:
      "Atomic single-use confirmation IDs, clock-derived SSE order tracking, and a reproducible 25-intent live eval harness with 0 constraint violations."
  }
];

export default function LandingPage() {
  const stickyRef = useRef<HTMLDivElement>(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const [scrolledPastHero, setScrolledPastHero] = useState(false);

  // Track scroll progress across the pinned 3-slide section (exact micro1 feel!)
  useEffect(() => {
    const onScroll = () => {
      setScrolledPastHero(window.scrollY > window.innerHeight * 0.55);

      const container = stickyRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const scrollable = container.offsetHeight - window.innerHeight;
      if (scrollable <= 0) return;
      const progress = Math.max(0, Math.min(1, -rect.top / scrollable));
      const idx = progress < 0.34 ? 0 : progress < 0.67 ? 1 : 2;
      setActiveSlide(idx);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function jumpToSlide(idx: number) {
    const container = stickyRef.current;
    if (!container) return;
    const scrollable = container.offsetHeight - window.innerHeight;
    const top = container.offsetTop + (scrollable * idx) / 2.2;
    window.scrollTo({ top, behavior: "smooth" });
  }

  const current = SLIDES[activeSlide];

  return (
    <div className="min-h-screen bg-[#0F0F11] text-[#F5F4F7] selection:bg-[#FFB300] selection:text-[#140F17]">
      {/* ===== 1. FULL-BLEED CINEMATIC HERO ===== */}
      <section className="relative flex min-h-screen flex-col justify-between overflow-hidden">
        {/* Atmospheric dusk horizon + film grain (no stock photo needed) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 90% 60% at 50% 68%, rgba(164, 129, 102, 0.38) 0%, rgba(74, 68, 76, 0.55) 42%, rgba(28, 30, 36, 0.92) 78%, #101114 100%)"
          }}
        />
        <div aria-hidden="true" className="grain-overlay pointer-events-none absolute inset-0 opacity-65" />

        {/* Layered dusk horizon silhouette */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 320"
          preserveAspectRatio="none"
          className="pointer-events-none absolute right-0 bottom-0 left-0 h-[40vh] w-full"
        >
          <path
            d="M0,185 L120,165 L260,210 L420,145 L515,72 L595,120 L690,150 L820,175 L960,158 L1085,172 L1230,118 L1350,82 L1440,120 L1440,320 L0,320 Z"
            fill="rgba(22, 18, 22, 0.72)"
          />
          <path
            d="M0,220 L165,192 L340,240 L485,155 L575,188 L760,228 L930,208 L1115,232 L1290,172 L1440,196 L1440,320 L0,320 Z"
            fill="#0F0F11"
          />
        </svg>

        {/* Top-edge minimal hero navigation */}
        <header className="relative z-20 mx-auto flex w-full max-w-[1440px] items-start justify-between px-6 pt-6 md:px-10">
          <nav className="hidden flex-col gap-1.5 text-[13px] font-medium text-white/80 md:flex">
            <button type="button" onClick={() => jumpToSlide(0)} className="text-left transition-colors hover:text-white">
              Genie Agent
            </button>
            <button type="button" onClick={() => jumpToSlide(1)} className="text-left transition-colors hover:text-white">
              Safety Kernel
            </button>
            <Link href="/browse" className="transition-colors hover:text-white">
              Browse menus
            </Link>
            <Link href="/connect" className="transition-colors hover:text-white">
              MCP Docs
            </Link>
          </nav>

          <Link href="/" className="font-display text-lg font-extrabold tracking-tight text-white">
            twiggy.
          </Link>

          <Link
            href="/login"
            className="group inline-flex items-center gap-3 rounded-xl bg-white py-1.5 pr-1.5 pl-4 text-xs font-semibold text-[#111114] transition-transform duration-200 hover:scale-[1.02]"
          >
            <span>Open Genie</span>
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111114] text-white transition-transform duration-200 group-hover:translate-x-0.5">
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        </header>

        {/* Centered monumental headline */}
        <div className="relative z-10 mx-auto max-w-4xl px-6 pb-20 text-center md:pb-28">
          <h1 className="anim-reveal font-display text-4xl font-medium leading-[1.06] tracking-[-0.03em] text-white/95 sm:text-6xl md:text-[4.6rem]">
            Safety infrastructure for
            <br />
            AI food ordering agents
          </h1>
        </div>

        <div className="relative z-10 flex justify-center pb-8">
          <button
            type="button"
            onClick={() => jumpToSlide(0)}
            className="text-[11px] font-medium tracking-widest text-white/50 uppercase transition-colors hover:text-white/90"
          >
            Scroll to explore ↓
          </button>
        </div>
      </section>

      {/* ===== FLOATING PILL NAVBAR (appears after scrolling past hero) ===== */}
      <div
        className={`fixed top-4 left-1/2 z-50 -translate-x-1/2 transition-all duration-500 ${
          scrolledPastHero
            ? "translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-6 opacity-0"
        }`}
      >
        <div className="flex items-center gap-5 rounded-2xl border border-white/15 bg-[#121215]/85 px-4 py-2 shadow-2xl backdrop-blur-xl">
          <Link href="/" className="font-display text-sm font-extrabold text-white">
            t.
          </Link>
          <div className="hidden items-center gap-4 text-xs font-medium text-white/75 sm:flex">
            <button type="button" onClick={() => jumpToSlide(0)} className="hover:text-white">
              Genie
            </button>
            <button type="button" onClick={() => jumpToSlide(1)} className="hover:text-white">
              Safety Kernel
            </button>
            <Link href="/browse" className="hover:text-white">
              Menus
            </Link>
            <Link href="/connect" className="hover:text-white">
              MCP
            </Link>
          </div>
          <Link
            href="/login"
            className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111114] transition-opacity hover:opacity-90"
          >
            Open Genie
          </Link>
        </div>
      </div>

      {/* ===== 2, 3, 4. PINNED STICKY SCROLL-SWAP SHOWCASE ===== */}
      <section ref={stickyRef} className="relative h-[300vh] bg-[#111113]">
        <div className="sticky top-0 flex h-screen flex-col justify-between overflow-hidden px-6 pt-24 pb-12 md:px-14">
          {/* Pinned centered section header (never moves!) */}
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-display text-4xl font-medium tracking-[-0.03em] text-white sm:text-5xl md:text-6xl">
              Twiggy Safety Engine
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-white/55 md:text-base">
              We built the backend guardrails for safe autonomous ordering through MCP tools,
              deterministic policy checks, and live evaluation harnesses.
            </p>
          </div>

          {/* Left copy + Right tilted 3D mockup — ONLY these swap smoothly on scroll */}
          <div className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-10 lg:grid-cols-12">
            {/* Left cross-fading text */}
            <div className="space-y-6 lg:col-span-4">
              <div key={current.id} className="anim-msg space-y-3">
                <Link
                  href={activeSlide === 0 ? "/chat" : activeSlide === 1 ? "/browse" : "/orders"}
                  className="inline-flex items-center gap-2 font-display text-3xl font-medium tracking-tight text-white transition-opacity hover:opacity-80"
                >
                  {current.title}
                  <ChevronRight className="h-6 w-6 text-[#8B7CF6]" />
                </Link>
                <p className="max-w-sm text-sm leading-relaxed text-white/60 md:text-[15px]">
                  {current.description}
                </p>
              </div>

              {/* Clean slide progress pills */}
              <div className="flex items-center gap-2 pt-2">
                {SLIDES.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Jump to ${s.label}`}
                    onClick={() => jumpToSlide(i)}
                    className="h-1 rounded-full transition-all duration-500"
                    style={{
                      width: activeSlide === i ? "38px" : "14px",
                      backgroundColor: activeSlide === i ? "#FFFFFF" : "rgba(255,255,255,0.22)"
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Right cross-fading isometric 3D floating mockup panels */}
            <div className="iso-stage relative flex h-[380px] items-center justify-center lg:col-span-8 lg:h-[460px]">
              {/* SLIDE 0: Genie Agent + Floating MCP Tool Stack */}
              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-700 ease-out ${
                  activeSlide === 0
                    ? "translate-y-0 scale-100 opacity-100"
                    : "pointer-events-none translate-y-12 scale-95 opacity-0"
                }`}
              >
                <div className="iso-card-main relative w-[92%] max-w-[560px] rounded-2xl border border-white/15 bg-[#18181C] p-5 text-white">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3 text-[11px] text-white/60">
                    <span>Genie session · Bengaluru</span>
                    <span className="rounded bg-[#188656]/25 px-2 py-0.5 font-semibold text-[#3AD992]">
                      MCP Connected
                    </span>
                  </div>
                  <div className="mt-4 space-y-3 text-xs">
                    <div className="ml-auto max-w-[75%] rounded-lg bg-white/10 px-3 py-2 text-white/90">
                      Order something spicy under ₹300, no peanuts, veg
                    </div>
                    <div className="max-w-[85%] rounded-lg border border-white/10 bg-black/40 p-3 space-y-1.5">
                      <p className="font-semibold text-white">Top safe pick — Chaat Hub 1</p>
                      <p className="text-white/60">Masala Dosa · ₹228 · spice 4/5 · 24 min ETA</p>
                      <p className="text-[11px] text-[#3AD992]">✓ Ready for preview — waiting for your yes</p>
                    </div>
                  </div>
                  <div className="mt-4 flex gap-2 border-t border-white/10 pt-3 text-[10px] text-white/50">
                    <span className="rounded border border-white/10 px-2 py-1">search_restaurants</span>
                    <span className="rounded border border-white/10 px-2 py-1">get_menu</span>
                    <span className="rounded border border-white/10 px-2 py-1">preview_order</span>
                  </div>
                </div>

                {/* Floating top-right stacked card (exact screenshot #2 signature!) */}
                <div className="iso-card-float absolute -top-2 right-0 hidden w-[290px] rounded-2xl border border-white/20 bg-[#1F1F24]/95 p-4 text-white sm:block">
                  <p className="mb-3 text-[11px] font-medium text-white/55">Twiggy MCP Environment</p>
                  <div className="space-y-2 text-xs">
                    {[
                      { icon: Sparkles, name: "Genie Web Agent", tag: "10 tools" },
                      { icon: Terminal, name: "Cursor / Claude", tag: "Bearer Auth" },
                      { icon: ShieldCheck, name: "Safety Kernel", tag: "0 bypass" }
                    ].map((row) => {
                      const Icon = row.icon;
                      return (
                        <div key={row.name} className="flex items-center justify-between rounded-lg border border-white/10 bg-black/30 px-3 py-2">
                          <span className="flex items-center gap-2 font-medium">
                            <Icon className="h-3.5 w-3.5 text-[#FFB300]" />
                            {row.name}
                          </span>
                          <span className="text-[11px] text-white/55 tabular-nums">{row.tag}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* SLIDE 1: Safety Kernel + Floating Check Bars */}
              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-700 ease-out ${
                  activeSlide === 1
                    ? "translate-y-0 scale-100 opacity-100"
                    : "pointer-events-none translate-y-12 scale-95 opacity-0"
                }`}
              >
                <div className="iso-card-main relative w-[92%] max-w-[560px] rounded-2xl border border-white/15 bg-[#18181C] p-5 text-white">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3 text-[11px] text-white/60">
                    <span>Safety Kernel Policy Engine</span>
                    <span className="text-[#3AD992]">Active</span>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg border border-white/10 bg-black/35 p-3">
                      <p className="text-[10px] text-white/45">Injections</p>
                      <p className="mt-1 font-display text-xl font-bold text-[#FFB300] tabular-nums">8 flagged</p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/35 p-3">
                      <p className="text-[10px] text-white/45">Allergens</p>
                      <p className="mt-1 font-display text-xl font-bold text-[#3AD992] tabular-nums">7 keys</p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/35 p-3">
                      <p className="text-[10px] text-white/45">High value</p>
                      <p className="mt-1 font-display text-xl font-bold tabular-nums">&gt; ₹2,000</p>
                    </div>
                  </div>
                  <div className="mt-4 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between rounded-lg border border-[#D7263D]/35 bg-[#D7263D]/10 px-3 py-2">
                      <span className="flex items-center gap-2 text-[#FF6F82]">
                        <ShieldAlert className="h-3.5 w-3.5" /> ALLERGEN_CONFLICT: prawn curry (shellfish)
                      </span>
                      <span className="font-semibold text-[#FF6F82]">BLOCKED</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-[#188656]/35 bg-[#188656]/10 px-3 py-2">
                      <span className="flex items-center gap-2 text-[#3AD992]">
                        <CheckCircle2 className="h-3.5 w-3.5" /> R041 raw injection stripped at seed time
                      </span>
                      <span className="font-semibold text-[#3AD992]">SAFE</span>
                    </div>
                  </div>
                </div>

                {/* Floating top-right bar chart card (exact screenshot #3 signature!) */}
                <div className="iso-card-float absolute -top-2 right-0 hidden w-[290px] rounded-2xl border border-white/20 bg-[#1F1F24]/95 p-4 text-white sm:block">
                  <p className="mb-3 text-[11px] font-medium text-white/60">Catalog Safety Coverage</p>
                  <div className="flex h-28 items-end justify-around gap-3 px-2 pt-2">
                    {[
                      { label: "Veg", h: "82%", col: "#3AD992" },
                      { label: "Jain", h: "56%", col: "#FFB300" },
                      { label: "Allergen", h: "100%", col: "#6BA8FF" },
                      { label: "Hours", h: "100%", col: "#8B7CF6" }
                    ].map((bar) => (
                      <div key={bar.label} className="flex flex-1 flex-col items-center gap-1.5">
                        <div className="w-full rounded-t-md" style={{ height: bar.h, backgroundColor: bar.col }} />
                        <span className="text-[10px] text-white/55">{bar.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* SLIDE 2: Evals + Atomic Confirmation & SSE Live Tracker */}
              <div
                className={`absolute inset-0 flex items-center justify-center transition-all duration-700 ease-out ${
                  activeSlide === 2
                    ? "translate-y-0 scale-100 opacity-100"
                    : "pointer-events-none translate-y-12 scale-95 opacity-0"
                }`}
              >
                <div className="iso-card-main relative w-[92%] max-w-[560px] rounded-2xl border border-white/15 bg-[#18181C] p-5 text-white">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3 text-[11px] text-white/60">
                    <span>Live Eval Harness · Neon + Groq</span>
                    <span className="rounded bg-[#188656]/25 px-2 py-0.5 font-semibold text-[#3AD992]">
                      0 Violations
                    </span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-white/10 bg-black/35 p-3">
                      <p className="text-[10px] text-white/45">Completed turns passed</p>
                      <p className="mt-1 font-display text-2xl font-extrabold text-[#3AD992] tabular-nums">15 / 15</p>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/35 p-3">
                      <p className="text-[10px] text-white/45">Unit &amp; MCP suite</p>
                      <p className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums">23 / 23</p>
                    </div>
                  </div>
                  <div className="mt-4 rounded-lg border border-white/10 bg-black/35 p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 text-white/80">
                        <Lock className="h-3 w-3 text-[#FFB300]" /> Single-use confirmation transaction
                      </span>
                      <span className="font-mono text-[#3AD992]">WHERE used_at IS NULL</span>
                    </div>
                    <div className="mt-3 grid grid-cols-5 gap-1">
                      {["PLACED", "ACCEPTED", "PREP", "OTW", "DONE"].map((s, idx) => (
                        <div key={s} className="space-y-1">
                          <div className="h-1.5 rounded-full" style={{ backgroundColor: idx < 4 ? "#3AD992" : "rgba(255,255,255,0.18)" }} />
                          <p className="text-[9px] text-white/50">{s}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== 5. CLOSING STATEMENT + CLEAN FOOTER ===== */}
      <section className="relative overflow-hidden border-t border-white/10 bg-[#141416] pt-28 pb-24 text-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-56"
          style={{
            background: "radial-gradient(ellipse 65% 80% at 50% 0%, rgba(255,255,255,0.08) 0%, transparent 75%)"
          }}
        />
        <h2 className="relative mx-auto max-w-3xl px-6 font-display text-4xl font-semibold leading-[1.08] tracking-[-0.03em] text-white sm:text-5xl md:text-6xl">
          Safe AI ordering is here.
          <br />
          Try it live today.
        </h2>
        <div className="relative mt-9 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/login"
            className="rounded-xl bg-white px-6 py-3 text-sm font-semibold text-[#111114] transition-transform duration-200 hover:-translate-y-0.5"
          >
            Launch Genie
          </Link>
          <Link
            href="/connect"
            className="rounded-xl border border-white/20 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            Connect MCP client
          </Link>
        </div>
      </section>

      {/* ===== 6. FOOTER + GIANT WATERMARK WORDMARK ===== */}
      <footer className="relative overflow-hidden border-t border-white/10 bg-[#0D0D0F] pt-16">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 pb-16 sm:grid-cols-2 md:grid-cols-4">
          <div className="space-y-3">
            <p className="font-display text-xl font-extrabold tracking-tight text-white">twiggy.</p>
            <p className="text-xs leading-relaxed text-white/45">
              India AI Open · Round 2 Build Challenge.
              <br />
              The AI proposes. The server decides.
            </p>
          </div>

          <div className="space-y-2.5 text-sm">
            <p className="text-xs font-medium text-white/40">Product</p>
            <ul className="space-y-2 font-medium text-white/80">
              <li><Link href="/chat" className="hover:text-white">Genie Chat</Link></li>
              <li><Link href="/browse" className="hover:text-white">Browse Menus</Link></li>
              <li><Link href="/orders" className="hover:text-white">Live Orders</Link></li>
            </ul>
          </div>

          <div className="space-y-2.5 text-sm">
            <p className="text-xs font-medium text-white/40">Developers</p>
            <ul className="space-y-2 font-medium text-white/80">
              <li><Link href="/connect" className="hover:text-white">MCP Setup</Link></li>
              <li>
                <a
                  href="https://github.com/Puttameher/twiggy-genie"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-white"
                >
                  GitHub Repo
                </a>
              </li>
              <li><Link href="/profile" className="hover:text-white">Safety Profile</Link></li>
            </ul>
          </div>

          <div className="space-y-2.5 text-sm">
            <p className="text-xs font-medium text-white/40">Live Endpoints</p>
            <ul className="space-y-2 text-xs text-white/60">
              <li className="font-mono">/mcp (Streamable HTTP)</li>
              <li className="font-mono">/api/eval/token</li>
              <li className="font-mono">/api/agent/stream</li>
            </ul>
          </div>
        </div>

        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-white/10 px-6 py-6 text-xs text-white/45">
          <span>© 2026 Twiggy Genie</span>
          <span>120 restaurants · 3,000 dishes · 6 Indian cities</span>
        </div>

        {/* Monumental edge-to-edge watermark wordmark */}
        <div aria-hidden="true" className="pointer-events-none select-none overflow-hidden leading-[0.72] -mb-[3vw]">
          <p className="footer-watermark text-center font-display text-[26vw] font-extrabold tracking-[-0.06em]">
            twiggy
          </p>
        </div>
      </footer>
    </div>
  );
}
