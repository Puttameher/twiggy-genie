"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { API_URL, apiFetch, ApiError, getStoredToken } from "@/lib/api";
import type { ApiTokenMeta } from "@/lib/types";

export default function ConnectPage() {
  const router = useRouter();
  const [tokens, setTokens] = useState<ApiTokenMeta[]>([]);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [label, setLabel] = useState("cursor-mcp");
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadTokens() {
    try {
      const res = await apiFetch<{ tokens: ApiTokenMeta[] }>("/api/tokens");
      setTokens(res.tokens);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace("/login");
    }
  }

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    void loadTokens();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function createToken() {
    setError(null);
    try {
      const res = await apiFetch<{ token: string }>("/api/tokens", {
        method: "POST",
        body: JSON.stringify({ label: label.trim() || "mcp-client" })
      });
      setNewToken(res.token);
      await loadTokens();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create token.");
    }
  }

  async function revokeToken(id: string) {
    try {
      await apiFetch(`/api/tokens/${id}`, { method: "DELETE" });
      await loadTokens();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not revoke token.");
    }
  }

  const mcpUrl = `${API_URL}/mcp`;
  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${newToken ?? "YOUR_TWIGGY_TOKEN"}`
          }
        }
      }
    },
    null,
    2
  );

  function copyText(id: string, value: string) {
    void navigator.clipboard.writeText(value);
    setCopied(id);
    window.setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Connect Your Assistant</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--ink-muted)" }}>
          Use Twiggy Genie&rsquo;s Streamable HTTP MCP server from Cursor, Claude Desktop, or MCP Inspector.
        </p>
      </div>

      {/* Create Token */}
      <section className="rounded-xl border p-5 space-y-3" style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}>
        <h2 className="font-display text-lg font-bold">1. Issue a bearer token</h2>
        <div className="flex flex-wrap gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Token label (e.g. cursor)"
            className="flex-1 min-w-[180px] rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
          />
          <button
            type="button"
            onClick={() => void createToken()}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--ink)", color: "var(--canvas)" }}
          >
            <KeyRound className="h-3.5 w-3.5" /> Generate token
          </button>
        </div>

        {newToken && (
          <div className="rounded-lg border p-3" style={{ borderColor: "var(--chutney)", backgroundColor: "color-mix(in srgb, var(--chutney) 8%, transparent)" }}>
            <p className="text-xs font-semibold" style={{ color: "var(--chutney)" }}>
              Copy now — tokens are stored only as hashes and shown once:
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 truncate rounded px-2 py-1 text-xs" style={{ backgroundColor: "var(--canvas)" }}>
                {newToken}
              </code>
              <button
                type="button"
                onClick={() => copyText("tok", newToken)}
                className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold"
                style={{ borderColor: "var(--border)" }}
              >
                {copied === "tok" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                Copy
              </button>
            </div>
          </div>
        )}

        {error && <p className="text-xs font-medium" style={{ color: "var(--chilli)" }}>{error}</p>}
      </section>

      {/* Config */}
      <section className="rounded-xl border p-5 space-y-3" style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">2. Paste MCP configuration</h2>
          <button
            type="button"
            onClick={() => copyText("cfg", cursorConfig)}
            className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold"
            style={{ borderColor: "var(--border)" }}
          >
            {copied === "cfg" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            Copy JSON
          </button>
        </div>
        <pre
          className="overflow-x-auto rounded-lg border p-3 text-xs font-mono"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--canvas)" }}
        >
          {cursorConfig}
        </pre>
      </section>

      {/* Active tokens */}
      <section className="rounded-xl border p-5 space-y-3" style={{ borderColor: "var(--border)", backgroundColor: "var(--surface)" }}>
        <h2 className="font-display text-lg font-bold">Active tokens</h2>
        {tokens.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--ink-muted)" }}>No tokens yet.</p>
        ) : (
          <ul className="divide-y text-xs" style={{ borderColor: "var(--border)" }}>
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center justify-between py-2.5">
                <div>
                  <span className="font-semibold">{t.label}</span>
                  <span className="ml-2" style={{ color: "var(--ink-muted)" }}>
                    {t.revokedAt ? "Revoked" : "Active"}
                  </span>
                </div>
                {!t.revokedAt && (
                  <button
                    type="button"
                    onClick={() => void revokeToken(t.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold"
                    style={{ color: "var(--chilli)" }}
                  >
                    <Trash2 className="h-3 w-3" /> Revoke
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
