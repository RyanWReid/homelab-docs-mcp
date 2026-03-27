# Deploy Homelab Docs MCP to CT 103

## 1. Copy files to CT 103

```bash
# From Proxmox host or any machine with access
scp -r /root/homelab-docs-mcp root@192.168.8.103:/opt/homelab-docs-mcp/
```

## 2. Install dependencies on CT 103

```bash
ssh root@192.168.8.103
cd /opt/homelab-docs-mcp
npm install
```

## 3. Set up git auth (for push support)

```bash
# Option A: GitHub PAT (recommended)
git config --global credential.helper store
echo "https://<USERNAME>:<GITHUB_PAT>@github.com" > ~/.git-credentials

# Option B: SSH key
# Update REPO_URL in the service file to use git@github.com:ryanwreid/homelab.git
```

## 4. Clone the homelab repo

```bash
git clone https://github.com/ryanwreid/homelab.git /opt/homelab-docs
```

## 5. Install the systemd service

```bash
cp /opt/homelab-docs-mcp/homelab-docs-mcp.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable homelab-docs-mcp
systemctl start homelab-docs-mcp
systemctl status homelab-docs-mcp
```

## 6. Verify it's listening

```bash
curl http://localhost:8016/sse
# Should see SSE connection open
```

## 7. Register in MetaMCP

1. Open MetaMCP UI: http://192.168.8.103:12008
2. Add new MCP server:
   - Name: `homelab-docs`
   - Type: SSE
   - URL: `http://localhost:8016/sse`
3. Assign to `homelab` namespace
4. Save and reload

## 8. Test from Claude Code

Any Claude Code session connected to MetaMCP should now see these tools:
- `list_docs` — list all docs
- `get_doc` — read a specific doc
- `search_docs` — search across all docs
- `write_doc` — create/overwrite a doc
- `update_doc` — find/replace in a doc
- `get_todos` — read TODO.md
- `add_todo` — add a task
- `complete_todo` — mark a task done
- `get_architecture` — get full architecture overview

## Environment Variables

| Var | Default | Description |
|-----|---------|-------------|
| `REPO_URL` | `https://github.com/ryanwreid/homelab.git` | Git repo to clone |
| `REPO_DIR` | `/opt/homelab-docs` | Local path for the repo |
| `PULL_INTERVAL` | `300` | Seconds between auto-pulls |
