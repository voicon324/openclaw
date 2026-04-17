---
summary: "SearXNG web_search setup"
read_when:
  - You want a self-hosted web search provider
  - You want to use SearXNG for web_search
  - You need a privacy-focused or key-free search option
title: "SearXNG Search"
---

# SearXNG Search

OpenClaw can use [SearXNG](https://docs.searxng.org/) as a self-hosted,
key-free `web_search` provider. SearXNG is an open-source meta-search engine
that aggregates results from Google, Bing, DuckDuckGo, and other sources.

## Setup

Run a local SearXNG instance:

```bash
docker run -d --name searxng -p 8888:8080 searxng/searxng
```

Enable JSON output in SearXNG. In `settings.yml`, `search.formats` must include
`json`:

```yaml
search:
  formats:
    - html
    - json
```

Verify the JSON API:

```bash
curl 'http://localhost:8888/search?q=openclaw&format=json'
```

## Configure OpenClaw

Use the configure wizard:

```bash
openclaw configure --section web
# Select "SearXNG" as the provider
```

Or set the environment variable:

```bash
export SEARXNG_BASE_URL="http://localhost:8888"
```

Or configure it directly:

```json5
{
  tools: {
    web: {
      search: {
        provider: "searxng",
        searxng: {
          baseUrl: "http://localhost:8888",
          categories: "general,news", // optional
          language: "en", // optional
        },
      },
    },
  },
}
```

## Notes

- OpenClaw calls SearXNG's native JSON endpoint, not HTML scraping.
- `http://` base URLs are accepted only for loopback or trusted private-network
  hosts. Use `https://` for public SearXNG instances.
- When no explicit provider is set, `SEARXNG_BASE_URL` lets OpenClaw
  auto-detect SearXNG after API-key-backed providers.
- If SearXNG returns `403 Forbidden` for `format=json`, enable `json` under
  `search.formats` in the SearXNG config and restart the container.

## Related

- [Web tools](/tools/web)
- [Brave Search](/brave-search)
- [Perplexity Sonar](/perplexity)
