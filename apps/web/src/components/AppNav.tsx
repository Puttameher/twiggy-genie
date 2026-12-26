"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Moon, Sparkles, Sun, Zap } from "lucide-react";
import { apiFetch, clearStoredToken, getStoredToken } from "@/lib/api";

const NAV_LINKS = [
  { href: "/chat", label: "Genie", icon: "sparkle" as const },
  { href: "/browse", label: "Browse", icon: null },
  { href: "/orders", label: "Orders", icon: null },
  { href: "/profile", label: "Profile", icon: null },
  { href: "/connect", label: "MCP", icon: "zap" as const }
];

export function AppNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [light, setLight] = useState(false);
  const [hasToken, setHasToken] = useState(false);

  useEffect(() => {
    setHasToken(Boolean(getStoredToken()));
    const saved = window.localStorage.getItem("twiggy_theme");
    const isLight = saved === "light";
    setLight(isLight);
    document.documentElement.classList.toggle("light", isLight);
  }, [pathname]);

  function toggleTheme() {
    const next = !light;
    setLight(next);
    document.documentElement.classList.toggle("light", next);
    window.localStorage.setItem("twiggy_theme", next ? "light" : "dark");
  }

  async function handleLogout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // clear local session regardless
    }
    clearStoredToken();
    setHasToken(false);
    router.push("/login");
  }

  if (pathname === "/") {
    return null;
  }

  return (
    <>
      {/* Global warm obsidian horizon backdrop + silky copper-rimmed wave curves */}
      <div className="app-ambient" aria-hidden="true">
        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="none"
          className="absolute right-0 bottom-0 left-0 h-[44vh] w-full opacity-90"
        >
          <defs>
            <linearGradient id="copperRim" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(226,179,132,0.0)" />
              <stop offset="35%" stopColor="rgba(226,179,132,0.34)" />
              <stop offset="70%" stopColor="rgba(198,144,94,0.22)" />
              <stop offset="100%" stopColor="rgba(226,179,132,0.5)" />
            </linearGradient>
            <linearGradient id="waveFill1" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(46,32,22,0.55)" />
              <stop offset="100%" stopColor="rgba(14,13,13,0.92)" />
            </linearGradient>
            <linearGradient id="waveFill2" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(28,22,19,0.88)" />
              <stop offset="100%" stopColor="rgba(14,13,13,0.98)" />
            </linearGradient>
          </defs>
          <path
            d="M0,210 C220,110 420,250 690,215 C960,180 1160,95 1440,175 L1440,420 L0,420 Z"
            fill="url(#waveFill1)"
            stroke="url(#copperRim)"
            strokeWidth="1.2"
          />
          <path
            d="M0,275 C280,190 520,310 810,255 C1060,208 1240,290 1440,235 L1440,420 L0,420 Z"
            fill="url(#waveFill2)"
            stroke="url(#copperRim)"
            strokeWidth="0.9"
          />
        </svg>
      </div>

      {/* Edge-to-edge ultra-clean warm glass header (matches screenshot!) */}
      <header className="sticky top-0 z-40 px-5 pt-4 pb-2 md:px-8">
        <div className="mx-auto flex h-12 max-w-[1380px] items-center justify-between gap-4">
          {/* Logo with subtle copper smile arc */}
          <Link href="/" className="group flex flex-col items-center leading-none">
            <span className="font-display text-lg font-extrabold tracking-tight">twiggy.</span>
            <svg viewBox="0 0 46 8" className="-mt-0.5 h-2 w-10" aria-hidden="true">
              <path
                d="M4 1.5 Q22 8.5 40 2"
                fill="none"
                stroke="#C6905E"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </Link>

          {/* Center floating pill nav group */}
          {hasToken && (
            <nav
              aria-label="Primary"
              className="glass-panel hidden items-center gap-1 rounded-full border px-1.5 py-1 md:flex"
              style={{ borderColor: "var(--border)" }}
            >
              {NAV_LINKS.map((link) => {
                const active = pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-200 ${
                      active ? "nav-active-pill text-white" : "hover:text-white"
                    }`}
                    style={{ color: active ? "var(--ink)" : "var(--ink-muted)" }}
                  >
                    <span>{link.label}</span>
                    {link.icon === "sparkle" && active && (
                      <Sparkles className="h-3 w-3" style={{ color: "var(--marigold)" }} />
                    )}
                    {link.icon === "zap" && (
                      <Zap className="h-3 w-3" style={{ color: "var(--marigold)" }} />
                    )}
                  </Link>
                );
              })}
            </nav>
          )}

          {/* Right actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
              className="glass-panel inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:border-white/30"
              style={{ borderColor: "var(--border)", color: "var(--ink)" }}
            >
              {light ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>

            <span className="hidden h-5 w-px sm:block" style={{ backgroundColor: "var(--border)" }} />

            {hasToken ? (
              <button
                type="button"
                onClick={handleLogout}
                className="glass-panel inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors hover:border-white/30"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Log out</span>
              </button>
            ) : (
              <Link
                href="/login"
                className="rounded-full px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
                style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
              >
                Sign in
              </Link>
            )}
          </div>
        </div>

        {/* Mobile nav */}
        {hasToken && (
          <nav
            aria-label="Mobile"
            className="glass-panel mt-2 flex items-center gap-1 overflow-x-auto rounded-full border px-2 py-1 md:hidden"
            style={{ borderColor: "var(--border)" }}
          >
            {NAV_LINKS.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                    active ? "nav-active-pill" : ""
                  }`}
                  style={{ color: active ? "var(--ink)" : "var(--ink-muted)" }}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        )}
      </header>
    </>
  );
}
