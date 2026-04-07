# VN Post-market Recap

Read `config/trading_watchlist.yaml` and treat it as the reporting universe.
Use the `exec` tool with `mcporter`; do not assume direct MCP tool calls exist in the turn.

For each symbol:

1. Run `mcporter call openclaw-quant-mcp.get_latest_decision symbol=<SYMBOL> report_scope=latest run_context=any --config config/mcporter.json --output json`.
2. If the report is `missing` or `stale`, run `mcporter call openclaw-quant-mcp.run_tradingagents symbol=<SYMBOL> run_context=cron_post_market --config config/mcporter.json --output json --timeout 900000`.
3. Run `mcporter call openclaw-quant-mcp.get_backtest_summary symbol=<SYMBOL> --config config/mcporter.json --output json` for the latest persisted decision.

Output format:

- `Decision recap`
- `Outcomes that are ready`
- `Still pending backtests`
- `What the model learned today`

Keep the digest report-first:

- cite the latest persisted decision
- explain whether outcome is `ready` or `pending`
- if there is a matured lesson, summarize it in one short line
