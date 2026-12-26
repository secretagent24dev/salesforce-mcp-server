# Salesforce MCP Server

[![secretagent24dev/salesforce-mcp-server MCP server](https://glama.ai/mcp/servers/secretagent24dev/salesforce-mcp-server/badges/score.svg)](https://glama.ai/mcp/servers/secretagent24dev/salesforce-mcp-server)

Let **Claude** answer questions from your Salesforce data, with limits you control. A small [Model Context Protocol](https://modelcontextprotocol.io) server in TypeScript.

**📖 Step-by-step guide:** [A Safe Salesforce MCP Server for Claude: Allowlists, No Raw SOQL](https://secretagent24.com/salesforce-mcp-server-claude)

> *"Which open opportunities over 50,000 close this quarter, and who owns the account?"*

## Why another one?

Most examples give the AI a "run any SOQL" tool. This one does not:

- **Object allowlist.** Claude sees only the objects you list. Fields of a parent record, such as `Account.Name`, work only if the parent is on the list too.
- **No raw SOQL.** Claude sends an object, fields and filters. The server checks each field against the org, quotes each value by type and builds the query.
- **Read-only by default.** The update tool does not exist until you list the exact fields it may change.
- **Row limit** that the model cannot raise.
- **Salesforce permissions still apply.** The integration user sees only what its profile and sharing allow.

For development work, such as deploying metadata or running Apex tests, use Salesforce's own DX MCP Server. This project is about business data.

## Tools

| Tool | What it does |
| --- | --- |
| `list_objects` | Shows what is available |
| `describe_object` | Fields, types, parents and picklist values |
| `query_records` | Finds records with filters and sorting, and says if there are more |
| `count_records` | Counts without loading records |
| `update_record` | Only when `SF_WRITE_FIELDS` is set, and only for those fields |

## Setup

### 1. Build

```bash
git clone https://github.com/secretagent24dev/salesforce-mcp-server.git
cd salesforce-mcp-server
npm install
npm run build
```

### 2. Sign in

**To try it out**, use your own session. It expires after a few hours:

```bash
sf org display --target-org my-org --verbose
```

Copy the instance URL and access token into `SF_INSTANCE_URL` and `SF_ACCESS_TOKEN`.

**For daily use**, create an External Client App in Setup with the **client credentials flow** and the `api` scope. As *Run As*, choose an integration user with read access to the allowed objects only. Set `SF_LOGIN_URL` (your My Domain URL), `SF_CLIENT_ID` and `SF_CLIENT_SECRET`.

### 3. Connect Claude Desktop

Add this to `claude_desktop_config.json` and restart the app:

```json
{
  "mcpServers": {
    "salesforce": {
      "command": "node",
      "args": ["/full/path/to/salesforce-mcp-server/dist/index.js"],
      "env": {
        "SF_LOGIN_URL": "https://your-domain.my.salesforce.com",
        "SF_CLIENT_ID": "...",
        "SF_CLIENT_SECRET": "...",
        "SF_READ_OBJECTS": "Account,Contact,Opportunity,Case"
      }
    }
  }
}
```

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `SF_READ_OBJECTS` | `Account,Contact,Opportunity,Case` | Objects Claude may read |
| `SF_WRITE_FIELDS` | empty | Fields Claude may update, for example `Opportunity.StageName,Case.Priority` |
| `SF_MAX_ROWS` | `50` | Most rows per query, up to 200 |
| `SF_API_VERSION` | `62.0` | Salesforce API version |

## Tests

```bash
npm test
```

The tests connect a real MCP client to the server and replace only Salesforce. They cover SOQL injection, blocked objects and fields, the write list and expired sessions.

## Good to know

- **Prompt injection.** Emails and Cases can contain text written to trick an AI. The server tells Claude to treat records as data, but the real protection is the allowlist and the permissions of the integration user. Keep both small, and keep approval on for `update_record`.
- **Your data goes to the AI provider.** Whatever a query returns becomes part of the conversation. Leave objects with sensitive data off the list.
- Updates are written to stderr as JSON lines (object, Id and field names, no values).

## License

MIT. See [LICENSE](LICENSE).

---

Built by **[Secret Agent 24](https://secretagent24.com)**: Salesforce consulting, Agentforce and AI integrations.

- 📖 Guide: [A Safe Salesforce MCP Server for Claude: Allowlists, No Raw SOQL](https://secretagent24.com/salesforce-mcp-server-claude)
- 🛠️ Need this built for your org? [Salesforce Claude & OpenAI integration](https://secretagent24.com/salesforce-ai-integration)
- 📚 More: [all Salesforce guides](https://secretagent24.com/guides)

*Salesforce is a trademark of Salesforce, Inc. Claude is a trademark of Anthropic. This project is independent and not affiliated with these companies.*
