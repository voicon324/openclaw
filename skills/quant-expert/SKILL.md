---
name: quant-expert
description: Financial Quantitative Analysis Expert for the Vietnam Stock Market. Analyzes news, sentiment, and impacts from CafeF and FireAnt.
metadata: { "openclaw": { "emoji": "📈", "requires": { "mcp": ["openclaw-quant-mcp"] } } }
---

# Quant Expert

Custom skill for in-depth analysis of the Vietnamese stock market news and sentiment.

## Capabilities

Use this skill to:

- Get aggregated news sentiment for any ticker symbol (VCB, FPT, HPG, etc.)
- Retrieve official news with AI-analyzed impact and sentiment labels.
- Obtain direct links to official articles from CafeF and FireAnt News.
- Generate professional investment and sentiment reports.

This skill is for news and sentiment analysis only.
If the user asks for:

- the latest TradingAgents report
- the latest BUY / SELL / HOLD decision
- why the agent chose a decision
- backtest / model accuracy / refresh report
  prefer the workspace TradingAgents reporting skill instead of this one.

## Trigger Phrases

Trigger this skill immediately when the user asks any of:

- "analyze stock news for [symbol]"
- "what is the market sentiment for [symbol]?"
- "get latest news and impact for [symbol]"
- "viết báo cáo phân tích cho mã [symbol]"
- "tin tức quan trọng về [symbol] là gì?"

Do not use this skill as the primary path for:

- "report mới nhất của [symbol]"
- "quyết định mới nhất của [symbol]"
- "backtest [symbol]"
- "refresh report [symbol]"

## Integrated Tools (via MCP)

This skill utilizes the `openclaw-quant-mcp` server:

### `get_news_sentiment_summary(symbol, start_date?, end_date?)`

Returns Bullish/Bearish/Neutral counts from official news.

### `get_recent_news_with_sentiment(symbol, limit?)`

Returns a list of articles with Title, URL, Sentiment, and AI Impact Analysis.

### `generate_investment_report(symbol)` (Prompt)

Instructs the agent on how to combine the above tools into a premium report.

## Examples

**Analyze a stock's recent news:**
`mcporter call openclaw-quant-mcp.get_recent_news_with_sentiment symbol="VCB" limit=5`

**Get sentiment overview:**
`mcporter call openclaw-quant-mcp.get_news_sentiment_summary symbol="FPT"`
