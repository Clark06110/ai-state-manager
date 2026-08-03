# Available CLI Tools

You have access to these CLI tools installed on the system. Use whichever tool best fits the task — no prescription needed.

## 1. Email Management

| Tool | What it does | Example usage |
|------|-------------|---|
| **himalaya** | CLI email client with JSON output; read/send/manage emails programmatically | `himalaya list --output json \| jq '.[] \| select(.seen == false)'` |

## 2. Web Search & Scraping

| Tool | What it does | Example usage |
|------|-------------|---|
| **curl** | Fetch URLs, call APIs, inspect headers | `curl -s https://api.example.com/data \| jq` |
| **jq** | Query and transform JSON | `jq '.[] \| select(.status == "active") \| {name, id}'` |
| **htmlq** | Extract HTML with CSS selectors | `curl -s https://example.com \| htmlq 'article h2'` |

## 3. Social Media & Video

| Tool | What it does | Example usage |
|------|-------------|---|
| **yt-dlp** | Download videos from YouTube and 1000+ sites | `yt-dlp https://youtu.be/dQw4w9WgXcQ -o 'video.mp4'` |
| **toot** | Post to Mastodon/Fediverse | `toot post "Automated post from Claude"` |

## 4. APIs & Data Processing

| Tool | What it does | Example usage |
|------|-------------|---|
| **xh** | User-friendly HTTP client (Rust implementation, faster than HTTPie) | `xh GET api.example.com/users page==1` |
| **pgcli** | Enhanced PostgreSQL CLI with autocomplete | `pgcli postgresql://user:pass@host/db` |
| **mycli** | Enhanced MySQL/MariaDB CLI with autocomplete | `mycli mysql://user:pass@host/db` |
| **sqlite3** | Query SQLite databases | `sqlite3 data.db "SELECT * FROM users WHERE status='active';"` |

## 5. File Operations & Search

| Tool | What it does | Example usage |
|------|-------------|---|
| **fd** | User-friendly find replacement | `fd '\.js$' src/ --type f` |
| **ripgrep (rg)** | Fast grep replacement, respects .gitignore | `rg 'TODO' src/ --type ts` |
| **fzf** | Fuzzy finder for any list | `fd '\.md$' \| fzf --preview 'bat {}'` |
| **bat** | Syntax-highlighted cat | `bat src/main.ts --line-range 1:50` |
| **eza** | Modern ls replacement with colors | `eza -la --tree src/` |
| **zoxide** | Smart directory jumper (tracks frecency) | `z projectname` → cd to frequently used dir |

## 6. Productivity & Task Management

| Tool | What it does | Example usage |
|------|-------------|---|
| **taskwarrior** | Complex task management with recurring tasks, reporting | `task add "Review PR #123" due:tomorrow project:work` |
| **joplin** | Note-taking app with CLI, markdown, searchable | `joplin notebook list; joplin note list` |

## 7. Chat & Messaging

| Tool | What it does | Example usage |
|------|-------------|---|
| **@slack/cli** | Official Slack CLI for apps, messages, channels | `slack workspace auth create; slack message send '#alerts' 'Deploy complete'` |

## 8. Git & Repository

| Tool | What it does | Example usage |
|------|-------------|---|
| **gh** | Official GitHub CLI for issues, PRs, actions | `gh issue create -t "Bug: timeout" -b "Reproduce with..."` |
| **glab** | Official GitLab CLI for merge requests, pipelines, issues | `glab mr create -t "Fix #42" --push` |

## 9. Document Conversion

| Tool | What it does | Example usage |
|------|-------------|---|
| **pandoc** | Universal document converter (40+ formats) | `pandoc README.md -o README.docx; pandoc input.md --template template.html -o output.html` |

## 10. Feeds & RSS

| Tool | What it does | Example usage |
|------|-------------|---|
| **newsboat** | RSS/ATOM feed reader for terminal | `newsboat -C ~/.newsboat/config` |

---

## Integration Patterns

### Piping & Chaining

Tools compose naturally:

```bash
# Find → Filter → Preview
fd '\.ts$' src/ | ripgrep 'TODO' | fzf --preview 'bat {}'

# API → Transform → Insert
curl -s api.example.com/posts | jq '.[] | {title, author}' | sqlite3 posts.db

# Email → Parse → Export
himalaya list --output json | jq '.[] | select(.from | contains("urgent"))' | toot post
```

### Conditional Actions

```bash
# If task completed, post to Slack
task list status:completed project:deploy | jq -R . | \
  xargs -I {} slack message send '#alerts' "Task done: {}"
```

### Batch Processing

```bash
# Process multiple files in parallel
fd '\.md$' docs/ | parallel pandoc {} -o {.}.html
```

---

## When to use each

| Task | Tool | Why |
|------|------|-----|
| Search code for pattern | **rg** | 10x faster than grep, respects .gitignore |
| Find files by name | **fd** | Intuitive syntax, git-aware by default |
| Extract from JSON response | **jq** | Precise filtering, transformation chains |
| Quick preview with syntax | **bat** | Better than `cat`, shows line numbers + colors |
| Navigate directories | **zoxide** | Faster than `cd`, learns frecency |
| Post to social/chat | **toot** or **@slack/cli** | Direct integration, no manual web UI |
| Query database | **pgcli/mycli** | Autocomplete, formatted output |
| Download video content | **yt-dlp** | Supports 1000+ platforms, quality selection |
| Convert between formats | **pandoc** | Universal, templatable output |
| Manage tasks | **taskwarrior** | Complex queries, recurring, time tracking |

---

## Notes

- **No authentication needed** for most tools (curl, jq, fd, rg, pandoc, fzf, bat)
- **Requires configuration** before first use: `himalaya account new`, `gh auth login`, `glab auth login`, `slack workspace auth create`, `newsboat` (add feeds to config)
- **All tools are piped together** — combine them freely to build custom workflows
- **Pick the right tool for the job** — you're not constrained to a single approach; use whichever tool solves the problem most elegantly
