# PipLab Bot Dashboard

A separate, mobile-first controller for PipLab's simulated Auto Bot. It communicates
with the local MT5 bridge at `http://127.0.0.1:4174`; it does not place broker orders.

## Local use

1. Keep MetaTrader 5 open and connected.
2. Start the bridge from the PipLab project with `py -3.14 mt5-bridge\server.py`.
3. Keep the PipLab app open on the same computer. PipLab executes the simulated bot.
4. Serve this folder locally or open its Vercel deployment in a browser on that computer.

The bridge is loopback-only. A Vercel page can control the bot only from the same
computer where the bridge and PipLab app are running. The browser may ask permission
to access the local network. Phones and other computers cannot reach this bridge.

## Shared controls

Start/Pause, symbol, lot size, maximum positions, direction, and timed exit duration
are stored by the local bridge and synchronized with PipLab. On bridge restart the bot
starts paused; its last configuration is retained. The dashboard shows an offline
status when PipLab has not reported its heartbeat recently.

The accuracy tile is PipLab bot win rate. Account figures are from the PipLab demo
account. All trades and balances remain simulated.
