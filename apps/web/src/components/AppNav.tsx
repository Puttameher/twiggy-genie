"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Moon, Sun } from "lucide-react";
import { apiFetch, clearStoredToken, getStoredToken } from "@/lib/api";

const NAV_LINKS = [
  { href: "/chat", label: "Genie" },
  { href: "/browse", label: "Browse" },
  { href: "/orders", label: "Orders" },
  { href: "/profile", label: "Profile" },
  { href: "/connect", label: "MCP" }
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

  // Landing page uses its own full-bleed floating pill nav.
  if (pathname === "/") {
    return null;
  }

  return (
    <>
      <div className="app-ambient" aria-hidden="true" />
      <header className="sticky top-0 z-40 px-4 pt-3 pb-2">
      <div
        className="mx-auto flex h-12 max-w-6xl items-center justify-between rounded-2xl border px-3.5 shadow-lg shadow-black/20 glass-panel"
        style={{ borderColor: "var(--border)" }}
      >
        <Link href="/" className="font-display text-base font-extrabold tracking-tight">
          twiggy.
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {hasToken &&
            NAV_LINKS.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active ? "var(--surface-alt)" : "transparent",
                    color: active ? "var(--ink)" : "var(--ink-muted)"
                  }}
                >
                  {link.label}
                </Link>
              );
            })}
        </nav>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:opacity-100 opacity-80"
            style={{ borderColor: "var(--border)", backgroundColor: "transparent", color: "var(--ink)" }}
          >
            {light ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>

          {hasToken ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors hover:opacity-100 opacity-80"
              style={{ borderColor: "var(--border)", color: "var(--ink)" }}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          ) : (
            <Link
              href="/login"
              className="rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
            >
              Sign in
            </Link>
          )}
        </div>
      </div>

      {hasToken && (
        <nav
          className="mx-auto mt-2 flex max-w-6xl items-center gap-1 overflow-x-auto rounded-xl border px-2 py-1.5 glass-panel md:hidden"
          style={{ borderColor: "var(--border)" }}
          aria-label="Mobile"
        >
          {NAV_LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium"
                style={{
                  backgroundColor: active ? "var(--surface-alt)" : "transparent",
                  color: active ? "var(--ink)" : "var(--ink-muted)"
                }}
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
