import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// No necesita OBS: apunta a un puerto cerrado para comprobar también el error.
test("las herramientas cargan con esquema y anotaciones completas", async () => {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["src/index.js"],
      env: { ...process.env, OBS_URL: "ws://127.0.0.1:1" },
    })
  );
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 60);
    for (const t of tools) {
      assert.equal(t.inputSchema.type, "object", t.name);
      for (const h of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"])
        assert.equal(typeof t.annotations?.[h], "boolean", `${t.name}.${h}`);
      assert.ok(!(t.annotations.readOnlyHint && t.annotations.destructiveHint), t.name);
    }
    const audio = tools.find((t) => t.name === "obs_audio");
    assert.ok(audio.inputSchema.properties.tracks, "esquema de record");

    const invalida = await client.callTool({ name: "obs_texto", arguments: { inputName: 1 } });
    assert.ok(invalida.isError, "zod rechaza tipos inválidos");
    const sinObs = await client.callTool({
      name: "obs_request",
      arguments: { requestType: "SetInputSettings", requestData: { inputSettings: { text: "x" } } },
    });
    assert.match(sinObs.content[0].text, /No se pudo conectar a OBS/);
  } finally {
    await client.close();
  }
});
