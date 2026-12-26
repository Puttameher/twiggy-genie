"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, ApiError, setStoredToken } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await apiFetch<{ token: string }>("/api/auth/login", {
          method: "POST",
          auth: false,
          body: JSON.stringify({ email, password })
        });
        setStoredToken(res.token);
        router.push("/chat");
      } else {
        const res = await apiFetch<{ token: string }>("/api/auth/signup", {
          method: "POST",
          auth: false,
          body: JSON.stringify({
            email,
            password,
            name: name.trim() || email.split("@")[0],
            city: "Bengaluru",
            address: "12 MG Road, Bengaluru",
            diet: "veg",
            allergens: [],
            defaultBudget: 500
          })
        });
        setStoredToken(res.token);
        router.push("/onboarding");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div
        className="rounded-xl border p-6 shadow-sm"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="mb-6 grid grid-cols-2 gap-1 rounded-lg p-1" style={{ backgroundColor: "var(--surface-alt)" }}>
          {(["login", "signup"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className="rounded-md py-2 text-xs font-semibold transition-colors"
              style={{
                backgroundColor: mode === m ? "var(--surface)" : "transparent",
                color: mode === m ? "var(--ink)" : "var(--ink-muted)"
              }}
            >
              {m === "login" ? "Log in" : "Create account"}
            </button>
          ))}
        </div>

        <h1 className="font-display text-2xl font-bold">
          {mode === "login" ? "Welcome back" : "Set up your Twiggy account"}
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
          {mode === "login"
            ? "Sign in to chat with Genie or manage your MCP token."
            : "Next step: choose your diet, allergens, and delivery address."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {mode === "signup" && (
            <div>
              <label htmlFor="name" className="mb-1 block text-xs font-semibold">
                Full name
              </label>
              <input
                id="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
              />
            </div>
          )}

          <div>
            <label htmlFor="email" className="mb-1 block text-xs font-semibold">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1 block text-xs font-semibold">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={mode === "signup" ? 8 : 1}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border px-3 py-2 text-xs font-medium"
              style={{
                borderColor: "var(--chilli)",
                color: "var(--chilli)",
                backgroundColor: "color-mix(in srgb, var(--chilli) 8%, transparent)"
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
          >
            {busy ? "Please wait…" : mode === "login" ? "Log in" : "Continue to safety profile"}
          </button>
        </form>
      </div>
    </div>
  );
}
