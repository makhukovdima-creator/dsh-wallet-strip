# dsh-wallet-strip

> How much money is left on your DeepSeek key — and how fast it is going — on one line under the chat composer.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![DSH Plugin Hub](https://img.shields.io/badge/listed%20on-dsh--plugin.org-0e7490)](https://dsh-plugin.org/)

![The strip under the composer, showing the DeepSeek account balance](https://raw.githubusercontent.com/makhukovdima-creator/dsh-wallet-strip/main/docs/preview.png)

## What changes after installing

One strip below the composer answers *"how much do I have left, and how fast is it going"*:

- **Balance per currency.** Either the API-key balance (`GET /user/balance`) or the signed-in DeepSeek account wallet — whichever this installation has. Bonus money and topped-up money stay apart instead of being summed into one meaningless number.
- **Low-balance warning.** Below a configurable threshold the dot turns yellow and the strip says the money is low. The threshold applies per wallet, so CNY and USD are judged independently.
- **Spend ledger.** Spent since this process started, spent today, spent over the last 7 days, plus a 14-day daily chart derived from balance deltas. A rise in balance counts as a top-up, not as negative spend.
- **Peak / off-peak clock.** The current tariff window, when it switches, the peak hours of the next seven days and the rate card at half-price off-peak rates — all in DeepSeek's reference timezone (Asia/Shanghai), so a cheap window is never a guessing game.
- **A tool for the agent.** `api_balance` lets the model read the remaining money itself instead of assuming it is free.

## Install

```bash
dsh plugin --profile web add dsh-wallet-strip
```

Use your profile name instead of `web` (`desktop` for the desktop application). From source:

```bash
dsh plugin --profile web add github:makhukovdima-creator/dsh-wallet-strip
```

Reload the page or restart the host after the first install.

## Configuration

| What | How |
|---|---|
| API key | the key of the `deepseek-official` route, `DEEPSEEK_API_KEY` by default |
| Key reference | `DSH_BALANCE_API_KEY_REF` |
| Base URL | `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`) |
| Low-balance threshold | the strip's own panel, saved per profile |

## What it reads, writes and sends

- **Reads** the balance from `GET https://api.deepseek.com/user/balance` with your configured key, or from the DeepSeek account service when no API key is set. A balance is cached for 15 seconds, and every open page shares one upstream request.
- **Writes** two files inside `~/.dsh/balance/`: `<profile>.json` for the threshold and `<profile>-history.json` for balance samples (kept 60 days, capped at 8000 samples). A read-only home does not break the strip — the chart is best-effort.
- **Sends** nothing anywhere else: no telemetry, no analytics, no third parties. Your API key never reaches the browser; the client half only sees figures over the local route `/plugin-api/api-balance`, and the threshold travels over `/plugin-api/balance-settings`.
- **Disabling** the plugin removes the strip, the `api_balance` tool and both routes. The two files stay on disk until you delete them.

## Compatibility

DeepSeek Harness 0.2.x, both the Web host and the desktop application; Node 20 or newer. One host half plus one Web client half, no platform-specific code — Windows, macOS and Linux behave the same.

## Category

UI & Experience → Status bar & widgets.

## По-русски

Полоска под полем ввода показывает остаток денег на API-ключе или на кошельке аккаунта DeepSeek: разбивку «бонусы / пополнено», потраченное за сеанс, за сегодня и за 7 дней, дневной график и окна пик/непик-тарифа. Порог «мало» настраивается в панели самой полоски. Ключ не покидает host-процесс — браузер получает только цифры.

---

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.

## License

[MIT](LICENSE)
