import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";

const REPO_URL = process.env.REPO_URL || "https://github.com/ryanwreid/homelab.git";
const REPO_DIR = process.env.REPO_DIR || "/opt/homelab-docs";
const PULL_INTERVAL = parseInt(process.env.PULL_INTERVAL || "300") * 1000; // default 5min

// --- Git helpers ---

function ensureRepo() {
  if (!fs.existsSync(path.join(REPO_DIR, ".git"))) {
    fs.mkdirSync(REPO_DIR, { recursive: true });
    execSync(`git clone ${REPO_URL} ${REPO_DIR}`, { stdio: "pipe" });
  }
}

function pullLatest() {
  try {
    execSync("git pull --ff-only", { cwd: REPO_DIR, stdio: "pipe" });
  } catch {
    // pull failed (no network, auth, etc) — serve from cache
  }
}

function commitAndPush(filePath, message) {
  execSync(`git add ${filePath}`, { cwd: REPO_DIR, stdio: "pipe" });
  execSync(`git commit -m "${message.replace(/"/g, '\\"')}"`, {
    cwd: REPO_DIR,
    stdio: "pipe",
  });
  try {
    execSync("git push", { cwd: REPO_DIR, stdio: "pipe" });
  } catch {
    // push may fail without auth — changes are committed locally
  }
}

// --- Doc helpers ---

function getAllDocs() {
  const docs = [];
  function walk(dir, prefix = "") {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      if (entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (
        entry.name.endsWith(".md") ||
        entry.name.endsWith(".yml") ||
        entry.name.endsWith(".yaml") ||
        entry.name.endsWith(".json") ||
        entry.name.endsWith(".py") ||
        entry.name.endsWith(".sh") ||
        entry.name.endsWith(".service") ||
        entry.name.endsWith(".env.example")
      ) {
        const stat = fs.statSync(full);
        docs.push({
          path: rel,
          size: stat.size,
          modified: stat.mtime.toISOString(),
        });
      }
    }
  }
  walk(REPO_DIR);
  return docs;
}

function searchDocs(query) {
  const results = [];
  const queryLower = query.toLowerCase();
  const docs = getAllDocs();

  for (const doc of docs) {
    const full = path.join(REPO_DIR, doc.path);
    const content = fs.readFileSync(full, "utf-8");
    const lines = content.split("\n");
    const matches = [];

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(queryLower)) {
        matches.push({
          line: i + 1,
          text: lines[i].trim(),
        });
      }
    }

    if (matches.length > 0) {
      results.push({
        path: doc.path,
        matches: matches.slice(0, 10), // cap at 10 per file
        totalMatches: matches.length,
      });
    }
  }

  return results;
}

// --- Init ---

ensureRepo();
pullLatest();

// Auto-pull on interval
setInterval(pullLatest, PULL_INTERVAL);

// --- MCP Server ---

const server = new McpServer({
  name: "homelab-docs",
  version: "1.0.0",
});

// LIST DOCS
server.tool(
  "list_docs",
  "List all documentation files in the homelab repo. Returns file paths, sizes, and last modified dates.",
  {},
  async () => {
    pullLatest();
    const docs = getAllDocs();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(docs, null, 2),
        },
      ],
    };
  }
);

// GET DOC
server.tool(
  "get_doc",
  "Read a specific document from the homelab repo. Use list_docs first to see available files. Pass the relative path (e.g. 'docs/networking.md', 'CLAUDE.md', 'TODO.md').",
  { path: z.string().describe("Relative path to the document (e.g. 'docs/networking.md')") },
  async ({ path: docPath }) => {
    pullLatest();
    const full = path.join(REPO_DIR, docPath);

    if (!full.startsWith(REPO_DIR)) {
      return { content: [{ type: "text", text: "Error: path traversal not allowed" }] };
    }

    if (!fs.existsSync(full)) {
      return { content: [{ type: "text", text: `Error: file not found: ${docPath}` }] };
    }

    const content = fs.readFileSync(full, "utf-8");
    return {
      content: [{ type: "text", text: content }],
    };
  }
);

// SEARCH DOCS
server.tool(
  "search_docs",
  "Search across all homelab documentation for a keyword or phrase. Returns matching files with line numbers and context.",
  { query: z.string().describe("Search term to find across all docs") },
  async ({ query }) => {
    pullLatest();
    const results = searchDocs(query);

    if (results.length === 0) {
      return { content: [{ type: "text", text: `No results found for: ${query}` }] };
    }

    return {
      content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
    };
  }
);

// WRITE DOC
server.tool(
  "write_doc",
  "Create or overwrite a document in the homelab repo. Commits the change to git and pushes if possible. Use for creating new docs or fully replacing existing ones.",
  {
    path: z.string().describe("Relative path for the document (e.g. 'docs/new-topic.md')"),
    content: z.string().describe("Full content to write to the file"),
    message: z.string().describe("Git commit message describing the change"),
  },
  async ({ path: docPath, content, message }) => {
    const full = path.join(REPO_DIR, docPath);

    if (!full.startsWith(REPO_DIR)) {
      return { content: [{ type: "text", text: "Error: path traversal not allowed" }] };
    }

    // ensure parent directory exists
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf-8");

    try {
      commitAndPush(docPath, message);
      return {
        content: [{ type: "text", text: `Written and committed: ${docPath}\nCommit: ${message}` }],
      };
    } catch (e) {
      return {
        content: [{ type: "text", text: `Written to disk but commit failed: ${e.message}` }],
      };
    }
  }
);

// UPDATE DOC
server.tool(
  "update_doc",
  "Update a section of an existing document. Finds and replaces text. Use get_doc first to see current content, then specify what to find and what to replace it with.",
  {
    path: z.string().describe("Relative path to the document"),
    find: z.string().describe("Exact text to find in the document"),
    replace: z.string().describe("Text to replace it with"),
    message: z.string().describe("Git commit message describing the change"),
  },
  async ({ path: docPath, find, replace, message }) => {
    const full = path.join(REPO_DIR, docPath);

    if (!full.startsWith(REPO_DIR)) {
      return { content: [{ type: "text", text: "Error: path traversal not allowed" }] };
    }

    if (!fs.existsSync(full)) {
      return { content: [{ type: "text", text: `Error: file not found: ${docPath}` }] };
    }

    let content = fs.readFileSync(full, "utf-8");

    if (!content.includes(find)) {
      return { content: [{ type: "text", text: `Error: could not find the specified text in ${docPath}` }] };
    }

    content = content.replace(find, replace);
    fs.writeFileSync(full, content, "utf-8");

    try {
      commitAndPush(docPath, message);
      return {
        content: [{ type: "text", text: `Updated and committed: ${docPath}\nCommit: ${message}` }],
      };
    } catch (e) {
      return {
        content: [{ type: "text", text: `Updated on disk but commit failed: ${e.message}` }],
      };
    }
  }
);

// GET TODOS
server.tool(
  "get_todos",
  "Get the current homelab task list (TODO.md). Shows in-progress items, high priority tasks, and backlog.",
  {},
  async () => {
    pullLatest();
    const full = path.join(REPO_DIR, "TODO.md");

    if (!fs.existsSync(full)) {
      return { content: [{ type: "text", text: "TODO.md not found" }] };
    }

    const content = fs.readFileSync(full, "utf-8");
    return { content: [{ type: "text", text: content }] };
  }
);

// GET ARCHITECTURE
server.tool(
  "get_architecture",
  "Get the current homelab architecture overview — hardware, network layout, all containers and VMs, services, and resource budget.",
  {},
  async () => {
    pullLatest();
    const readme = path.join(REPO_DIR, "README.md");
    const arch = path.join(REPO_DIR, "HOMELAB-ARCHITECTURE.md");

    let content = "";
    if (fs.existsSync(readme)) content += fs.readFileSync(readme, "utf-8");
    if (fs.existsSync(arch)) content += "\n\n---\n\n" + fs.readFileSync(arch, "utf-8");

    return { content: [{ type: "text", text: content }] };
  }
);

// COMPLETE TODO
server.tool(
  "complete_todo",
  "Mark a TODO item as completed. Moves it from the active list to the completed section with today's date.",
  {
    task: z.string().describe("The task text to mark as complete (partial match OK)"),
  },
  async ({ task }) => {
    const full = path.join(REPO_DIR, "TODO.md");

    if (!fs.existsSync(full)) {
      return { content: [{ type: "text", text: "TODO.md not found" }] };
    }

    let content = fs.readFileSync(full, "utf-8");
    const taskLower = task.toLowerCase();

    // find the line with this task
    const lines = content.split("\n");
    let found = false;

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(taskLower) && lines[i].includes("- [ ]")) {
        lines[i] = lines[i].replace("- [ ]", "- [x]");
        found = true;
        break;
      }
    }

    if (!found) {
      return { content: [{ type: "text", text: `Could not find uncompleted task matching: ${task}` }] };
    }

    content = lines.join("\n");
    fs.writeFileSync(full, content, "utf-8");

    try {
      commitAndPush("TODO.md", `complete: ${task}`);
      return { content: [{ type: "text", text: `Marked as complete: ${task}` }] };
    } catch (e) {
      return { content: [{ type: "text", text: `Marked locally but commit failed: ${e.message}` }] };
    }
  }
);

// ADD TODO
server.tool(
  "add_todo",
  "Add a new task to the homelab TODO list. Specify priority: high, medium, low, or idea.",
  {
    task: z.string().describe("Task description"),
    priority: z
      .enum(["high", "medium", "low", "idea"])
      .describe("Priority level: high, medium, low, or idea"),
  },
  async ({ task, priority }) => {
    const full = path.join(REPO_DIR, "TODO.md");

    if (!fs.existsSync(full)) {
      return { content: [{ type: "text", text: "TODO.md not found" }] };
    }

    let content = fs.readFileSync(full, "utf-8");

    const sectionMap = {
      high: "## To Do — High Priority",
      medium: "## To Do — Medium Priority",
      low: "## To Do — Low Priority",
      idea: "## Ideas / Someday",
    };

    const section = sectionMap[priority];
    const entry = `- [ ] **${task}**`;
    const idx = content.indexOf(section);

    if (idx === -1) {
      return { content: [{ type: "text", text: `Could not find section: ${section}` }] };
    }

    // insert after the section header line
    const afterHeader = content.indexOf("\n", idx) + 1;
    content = content.slice(0, afterHeader) + "\n" + entry + "\n" + content.slice(afterHeader);

    fs.writeFileSync(full, content, "utf-8");

    try {
      commitAndPush("TODO.md", `add ${priority} todo: ${task}`);
      return { content: [{ type: "text", text: `Added ${priority} priority task: ${task}` }] };
    } catch (e) {
      return { content: [{ type: "text", text: `Added locally but commit failed: ${e.message}` }] };
    }
  }
);

// --- Start ---

const transport = new StdioServerTransport();
await server.connect(transport);
