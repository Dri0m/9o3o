# 9o3o
This is an experimental web frontend for the [Flashpoint Archive](https://flashpointarchive.org/). It utilizes open-source players such as [Ruffle](https://ruffle.rs/) and [X_ITE](https://create3000.github.io/x_ite/), while offering the full extent of Flashpoint's redirection and URL spoofing capabilities in the browser.

[https://ooooooooo.ooo/](https://ooooooooo.ooo/)

## Instructions
1. Install [Deno](https://deno.com/)
2. Clone the repository
3. Run `deno run -A main.js`

The website will be served from `http://127.0.0.1:8995`.

Unity games are played by 9o3o-emu-unity-web-player, which is loaded from the address in `emuServer` (see `data/defaultConfig.json`). To pin a build, replace `latest` with its Git commit in `data/platforms.json`.

### Error reports
Players of the 9o3o-emu family can send an anonymous report when a game doesn't work. Visitors can also send one themselves with the [Report broken game] button, after choosing what is wrong. There is at most one automatic and one manual report per game, day and address, and each one is stored as `<reportFolder>/<player>/<day>/<hour>/<report ID>/report.json.gz` (in UTC). 9o3o only writes these files and doesn't offer a way to read them. They contain whatever strangers choose to send, so treat them as data. These settings can be changed in `config.json`:

| Setting | Default | |
|---|---|---|
| `reportFolder` | `error-reports` | Where reports are stored. `null` disables them. |
| `reportMaxKilobytes` | 48 | Maximum size of a report, compressed. |
| `reportsPerAddress` | 1000 | Reports per address and day, 0 for no limit. |
| `reportsPerDay` | 0 | Reports per day in total, 0 for no limit. |
| `reportMaxDays` | 365 | Reports are deleted after this many days, 0 to keep them. |
| `reportMaxGigabytes` | 100 | The oldest reports are deleted earlier if all of them together are larger than this, 0 for no limit. Checked every hour. |
| `reportSecret` | random | Signs the tokens that are needed to send a report. |
| `trustedProxies` | 0 | How many proxies in front of 9o3o add to `X-Forwarded-For`. |

- Nothing else should be kept in `reportFolder`. In Docker, the default folder is `/app/error-reports`, which is lost along with the container, so mount a volume there or set this to the path of one.
- Browsers can't send more than 64 KB while a page is being left, so automatic reports stay below that even if `reportMaxKilobytes` is higher.
- `reportSecret` changes with every start by default. Set it to a long random string if there is more than one instance, which also have to share the folder.
- With `trustedProxies` at 0, the address of the connection is used, which behind a proxy is that of the proxy, so all visitors together would count as one. With 1, the last address in `X-Forwarded-For` is used, with 2 the one before it, and so on. If the number is too high, visitors can make up their address.

Addresses are not stored with reports. To recognize a second report, the folder `.limits` contains salted hashes of address, game and kind, which are deleted together with the salt after the day is over.