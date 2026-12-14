# claude-prompt-queue

A Claude Code mod that lets you queue prompts in a card grid above the input box and send each one later with a button, so you don't have to write prompts in another app and paste them in.

## Install

```
/plugin marketplace add PulseRH/claude-prompt-queue
/plugin install prompt-queue@pulserh-plugins
/reload-plugins
```

Then type `/queue` to show or hide it.

## What it does

- **Queue** prompts: type in Claude's normal prompt box (it grows as you type), then press `＋ Add prompt` to move the text into a new card. Cards sit in a 1, 2 or 3 column grid (`▥`), or in a side window (`◨`).
- **Per card:** `⇈` to top, `↑` `↓` reorder (the moved card lights up), `✎` edit (puts the card in the prompt box; `✓ Save card` writes it back), `➤` send now, `✕` delete. Buttons appear on hover (`◉` turns that off).
- **Auto-send** (`⚡`): after each finished reply it counts down (3-30 s, visibly) and sends the first queued prompt. Pick how many to send before it switches itself off (1-10 or no limit). Cancel during the countdown stops it.
- **Header:** band height (`⤢`), columns (`▥`), hover mode (`◉`), card color (`◐`, frosted glass with no border first) and side window (`◨`) are always shown. At band height L and in the side window the Add button gets its own row. Every button has a popup tooltip.
- Card color (`◐`), band height (`⤢`), paging (`‹ ›`), tooltips on every button.
- **One queue per project**, shared by every thread in that project and saved between sessions (keyed by the project root); threads pick up each other's changes within a couple of seconds. Display settings and auto-send reset each session.

Built for the desktop Code tab; it also validates on the terminal surface.

## Develop

```
claude plugin validate plugins/prompt-queue
claude plugin test plugins/prompt-queue
```

## License

MIT
