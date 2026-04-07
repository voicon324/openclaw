---
name: trading_reporting
description: Report-first TradingAgents skill for OpenClaw. Read persisted reports first, explain them to the user, and only rerun TradingAgents when the report is missing or stale.
metadata: { "openclaw": { "requires": { "mcp": ["openclaw-quant-mcp"], "bins": ["mcporter"] } } }
---

# Trading Reporting

Use this skill when the user asks about:

- a VN stock report or recommendation
- the latest TradingAgents decision for a ticker
- why the agent chose `BUY`, `SELL`, or `HOLD`
- whether the recent decision was right or wrong
- refreshing or rerunning a report

## Trigger phrases

Trigger this skill immediately for prompts like:

- `ACB hôm nay thế nào?`
- `Report ACB`
- `Xem report ACB`
- `Xem báo cáo ACB`
- `Lấy report mới nhất của ACB`
- `Lấy báo cáo mới nhất của ACB`
- `Report mới nhất của ACB`
- `Báo cáo gần nhất của ACB`
- `Giải thích quyết định mới nhất cho ACB`
- `Lý do quyết định SELL của ACB là gì?`
- `Backtest quyết định gần nhất của ACB`
- `Hiệu quả quyết định gần nhất của ACB`
- `Refresh report ACB`
- `Chạy lại TradingAgents cho ACB`

Also trigger this skill for generic requests about:

- latest TradingAgents report
- persisted report
- BUY / SELL / HOLD explanation
- whether the agent was right or wrong
- rerunning or refreshing a stock report

## Report-first rule

## MCP access rule

In OpenClaw chat turns, do not assume MCP tools are exposed as direct callable functions.
Always use the `exec` tool to shell out through `mcporter`, and always request JSON output.

Use these commands from the workspace root:

- Latest report:
  `mcporter call openclaw-quant-mcp.get_latest_decision symbol=DGC report_scope=latest --config config/mcporter.json --output json`
- Rerun TradingAgents:
  `mcporter call openclaw-quant-mcp.run_tradingagents symbol=DGC run_context=interactive --config config/mcporter.json --output json --timeout 900000`
- Backtest summary:
  `mcporter call openclaw-quant-mcp.get_backtest_summary symbol=DGC --config config/mcporter.json --output json`

For `run_tradingagents`, set a long `exec` timeout too. Use at least 900000 ms, because a full rerun can take several minutes.

If `mcporter` is unavailable or the config file cannot be found, say that the MCP bridge is not callable in this runtime instead of pretending the report does not exist.

For analysis and explanation questions, always do this order:

1. Run `mcporter call openclaw-quant-mcp.get_latest_decision ... --output json`.
2. If status is `ok`, answer from the persisted report.
3. If status is `stale`, explain that the latest stored report is older than the newest trading session, then run `mcporter call openclaw-quant-mcp.run_tradingagents ... --output json --timeout 900000` only if the user wants fresh analysis or the question depends on "today".
4. If status is `missing`, first say that no persisted report exists yet. Only rerun if the user explicitly wants a fresh report or the question clearly depends on today's decision. When rerunning, use `mcporter call openclaw-quant-mcp.run_tradingagents ... --output json --timeout 900000`, then read the result back as the new report.
5. If the rerun times out, explain that the TradingAgents job is long-running, mention the MCP bridge is reachable, and do not claim MCP is unavailable.

Do not default to rerunning TradingAgents when a usable report already exists.

This skill owns requests about TradingAgents reports, decisions, backtests, and reruns.
If another skill only covers sentiment/news, prefer this one whenever the user asks for the latest report, recommendation, decision rationale, or model performance.

## Backtest / accuracy questions

For questions about correctness, edge, or what the model learned:

1. Run `mcporter call openclaw-quant-mcp.get_backtest_summary ... --output json`.
2. If status is `pending`, say that there are not enough realized sessions yet.
3. If status is `ready`, explain:
   - canonical outcome
   - alpha vs buy-and-hold
   - what worked
   - what the model should watch next

## Explicit rerun questions

If the user says `refresh`, `rerun`, `chạy lại`, or `tạo report mới`, run `mcporter call openclaw-quant-mcp.run_tradingagents ... --output json --timeout 900000` directly.

## Response format

For v1 responses, keep the answer grounded in the persisted report and use these sections:

- `Quyết định hiện tại`
- `Vì sao agent kết luận như vậy`
- `Những điểm người dùng nên chú ý`
- `Hiệu quả đã kiểm chứng` or `Chưa đủ dữ liệu hậu kiểm`

## Watchlist

The reporting watchlist lives at `config/trading_watchlist.yaml`.

The two automation prompt files for OpenClaw cron are:

- `skills/trading-reporting/prompts/pre_market.md`
- `skills/trading-reporting/prompts/post_market.md`
