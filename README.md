# homelab-docs-mcp

MCP server that serves homelab documentation from a git repo. Any AI agent connected via MetaMCP gets structured access to read, search, and write docs.

## Tools

| Tool | Description |
|------|-------------|
| `list_docs` | List all documentation files with paths, sizes, and dates |
| `get_doc` | Read a specific document by path |
| `search_docs` | Full-text search across all docs |
| `write_doc` | Create or overwrite a document (commits + pushes to git) |
| `update_doc` | Find and replace text in a document (commits + pushes to git) |
| `get_todos` | Get the current task list (TODO.md) |
| `add_todo` | Add a new task with priority level |
| `complete_todo` | Mark a task as completed |
| `get_architecture` | Get full homelab architecture overview |

## Setup

```bash
npm install
REPO_DIR=/path/to/homelab-repo node index.js
```

## Deploy to CT 103

See [DEPLOY.md](DEPLOY.md) for full instructions.

## Environment Variables

| Var | Default | Description |
|-----|---------|-------------|
| `REPO_URL` | `https://github.com/ryanwreid/homelab.git` | Git repo to clone if `REPO_DIR` doesn't exist |
| `REPO_DIR` | `/opt/homelab-docs` | Local path for the repo |
| `PULL_INTERVAL` | `300` | Seconds between auto-pulls |

## Architecture

Runs as a stdio MCP server. On CT 103, exposed via `mcp-proxy` on port 8016 and registered in MetaMCP. Auto-pulls from GitHub every 5 minutes so docs are always fresh.
