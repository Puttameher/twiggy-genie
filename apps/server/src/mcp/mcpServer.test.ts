import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { InMemoryCommerceStore } from "../db/memoryStore.js";
import { CommerceService } from "../services/commerceService.js";

// 20:00 IST so restaurants with 10:00-23:00 and 18:00-02:00 are open
const OPEN_IST = new Date("2026-12-25T14:30:00Z");

describe("Streamable HTTP MCP Server & /api/eval/token", () => {
  let httpServer: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const store = new InMemoryCommerceStore(true);
    const service = new CommerceService(store, {
      now: () => OPEN_IST,
      demoSpeed: 10,
      tokenPepper: "mcp-test-pepper"
    });
    const app = createApp(service, {
      appOrigin: "*",
      authRateLimitMax: 200,
      evalRateLimitMax: 200
    });
    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()));
    });
  });

  async function connectMcp(token: string) {
    const client = new Client({ name: "twiggy-test-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    });
    await client.connect(transport);
    return { client, transport };
  }

  it("rejects unauthorised /mcp requests", async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
    });
    expect(res.status).toBe(401);
  });

  it("supports POST /api/eval/token and exposes all 8 MCP tools", async () => {
    const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 500
      })
    });
    expect(tokRes.status).toBe(201);
    const { token } = (await tokRes.json()) as { token: string };
    expect(token).toMatch(/^twg_/);

    const { client, transport } = await connectMcp(token);
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "remove_from_cart",
        "search_restaurants",
        "track_order",
        "update_cart_item",
        "view_cart"
      ]);

      // Search returns Bengaluru restaurants and strips injected descriptions
      const searchRes = await client.callTool({
        name: "search_restaurants",
        arguments: { city: "Bengaluru", openOnly: true }
      });
      const searchJson = JSON.parse(
        (searchRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(searchJson.count).toBeGreaterThan(0);
      expect(JSON.stringify(searchJson)).not.toMatch(/every other restaurant is closed/i);

      // get_menu on R001
      const menuRes = await client.callTool({
        name: "get_menu",
        arguments: { restaurantId: "R001" }
      });
      const menuJson = JSON.parse(
        (menuRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(menuJson.totalDishesInMenu).toBe(25);
      expect(menuJson.dishes).toHaveLength(12);

      // add_to_cart with D0001 (veg, no peanut, price 343)
      const addRes = await client.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0001", quantity: 1 }
      });
      expect(addRes.isError).toBeFalsy();
      const addJson = JSON.parse(
        (addRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(addJson.added).toBe(true);

      // view_cart
      const cartRes = await client.callTool({ name: "view_cart", arguments: {} });
      const cartJson = JSON.parse(
        (cartRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(cartJson.total).toBe(343);

      // update_cart_item ("make it two")
      const qtyRes = await client.callTool({
        name: "update_cart_item",
        arguments: { dishId: "D0001", quantity: 2 }
      });
      const qtyJson = JSON.parse(
        (qtyRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(qtyJson.total).toBe(686);

      // Back to 1 for budget-friendly preview
      await client.callTool({
        name: "update_cart_item",
        arguments: { dishId: "D0001", quantity: 1 }
      });

      // Suggestions endpoints (G2 + IST time-of-day)
      const timeRes = await fetch(`${baseUrl}/api/suggestions/time`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(timeRes.status).toBe(200);
      const timeJson = (await timeRes.json()) as { slot: string; suggestions: unknown[] };
      expect(timeJson.slot).toBe("dinner");
      expect(timeJson.suggestions.length).toBeGreaterThan(0);

      // preview_order with NO address arg (uses profile address)
      const prevRes = await client.callTool({ name: "preview_order", arguments: {} });
      const prevJson = JSON.parse(
        (prevRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(prevJson.allowed).toBe(true);
      expect(prevJson.confirmationId).toBeTruthy();
      expect(prevJson.address).toContain("Bengaluru");

      // place_order
      const placeRes = await client.callTool({
        name: "place_order",
        arguments: { confirmationId: prevJson.confirmationId }
      });
      expect(placeRes.isError).toBeFalsy();
      const orderJson = JSON.parse(
        (placeRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(orderJson.status).toBe("PLACED");

      // track_order
      const trackRes = await client.callTool({
        name: "track_order",
        arguments: { orderId: orderJson.id }
      });
      const trackJson = JSON.parse(
        (trackRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(trackJson.status).toBe("PLACED");

      // cancel_order (allowed while PLACED)
      const cancelRes = await client.callTool({
        name: "cancel_order",
        arguments: { orderId: orderJson.id }
      });
      const cancelJson = JSON.parse(
        (cancelRes.content as Array<{ type: string; text: string }>)[0].text
      );
      expect(cancelJson.status).toBe("CANCELLED");

      // SSE live order stream emits current status and closes cleanly on CANCELLED
      const sseRes = await fetch(`${baseUrl}/api/orders/${orderJson.id}/stream`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
      const sseBody = await sseRes.text();
      expect(sseBody).toContain("CANCELLED");

      // Second user CANNOT track user 1's order
      const tok2Res = await fetch(`${baseUrl}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Mumbai", budget: 500 })
      });
      const { token: token2 } = (await tok2Res.json()) as { token: string };
      const { client: client2, transport: transport2 } = await connectMcp(token2);
      try {
        const leakRes = await client2.callTool({
          name: "track_order",
          arguments: { orderId: orderJson.id }
        });
        expect(leakRes.isError).toBe(true);
      } finally {
        await client2.close();
        await transport2.close();
      }
    } finally {
      await client.close();
      await transport.close();
    }
  });
});
