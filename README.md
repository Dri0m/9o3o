# 9o3o
This is an experimental web frontend for the [Flashpoint Archive](https://flashpointarchive.org/). It utilizes open-source players such as [Ruffle](https://ruffle.rs/) and [X_ITE](https://create3000.github.io/x_ite/), while offering the full extent of Flashpoint's redirection and URL spoofing capabilities in the browser.

[https://ooooooooo.ooo/](https://ooooooooo.ooo/)

## Instructions
1. Install [Deno](https://deno.com/)
2. Clone the repository
3. Run `deno run -A main.js`

The website will be served from `http://127.0.0.1:8995`.

Unity games are played by 9o3o-emu-unity-web-player, which is loaded from the address in `emuServer` (see `data/defaultConfig.json`). To pin a build, replace `latest` with its Git commit in `data/platforms.json`.