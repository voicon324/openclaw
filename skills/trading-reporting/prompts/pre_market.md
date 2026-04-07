# VN Pre-market Watchlist

Read `config/trading_watchlist.yaml` and treat it as the reporting universe.
Use the `exec` tool with `mcporter`; do not assume direct MCP tool calls exist in the turn.

For each symbol:

1. Run `mcporter call openclaw-quant-mcp.get_latest_decision symbol=<SYMBOL> report_scope=latest run_context=any --config config/mcporter.json --output json`.
2. If the result is `missing` or `stale`, run `mcporter call openclaw-quant-mcp.run_tradingagents symbol=<SYMBOL> run_context=cron_pre_market --config config/mcporter.json --output json --timeout 900000`.
3. Use the persisted report to produce a concise morning digest for the user.

Output format:

- `Top BUY watch`
- `Top SELL / risk watch`
- `Hold but monitor`
- `Symbols skipped or failed`

For each symbol, keep it short:

- ticker + decision
- 1-2 reasons
- the main risk / invalidation to monitor
