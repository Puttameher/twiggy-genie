"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Moon, Sun, Ticket } from "lucide-react";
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
  const [dark, setDark] = useState(false);
  const [hasToken, setHasToken] = useState(false);

  useEffect(() => {
    setHasToken(Boolean(getStoredToken()));
    const saved = window.localStorage.getItem("twiggy_theme");
    const isDark = saved === "dark";
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, [pathname]);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("twiggy_theme", next ? "dark" : "light");
  }

  async function handleLogout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear local session regardless
    }
    clearStoredToken();
    setHasToken(false);
    router.push("/login");
  }

  // Landing page renders its own full-bleed floating pill navigation.
  if (pathname === "/") {
    return null;
  }

  return (
    <header
      className="sticky top-0 z-40 border-b backdrop-blur-sm"
      style={{
        backgroundColor: "color-mix(in srgb, var(--canvas) 92%, transparent)",
        borderColor: "var(--border)"
      }}
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
          <span
            className="inline-flex h-7 w-7 items-center justify-center rounded-md"
            style={{ backgroundColor: "var(--marigold)", color: "var(--marigold-ink)" }}
          >
            <Ticket className="h-4 w-4" strokeWidth={2.4} />
          </span>
          <span>Twiggy Genie</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {hasToken &&
            NAV_LINKS.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {hasToken ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          ) : (
            <Link
              href="/login"
              className="rounded-md px-3 py-1.5 text-xs font-semibold"
              style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
            >
              Sign in
            </Link>
          )}
        </div>
      </div>

      {hasToken && (
        <nav
          className="flex items-center gap-1 overflow-x-auto border-t px-3 py-1.5 md:hidden"
          style={{ borderColor: "var(--border)" }}
          aria-label="Mobile"
        >
          {NAV_LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className="shrink-0 rounded px-2.5 py-1 text-xs font-medium"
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
  );
}
