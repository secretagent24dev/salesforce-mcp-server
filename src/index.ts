#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { Salesforce } from "./salesforce.js";
import { createServer } from "./server.js";

// stdout belongs to the MCP protocol, so messages for people go to stderr.
try {
  const config = loadConfig(process.env);
  await createServer(config, new Salesforce(config)).connect(new StdioServerTransport());
  console.error(`Salesforce MCP server is running (${config.writeFields.length ? "limited writes" : "read-only"}).`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
