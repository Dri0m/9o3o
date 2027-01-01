let entryData, gameZipData;
let zipServerOrigin, legacyServerOrigin;
let supportedPlatforms, filePlatforms;
let playerName, emu;

// Query strings
const params = new URL(location).searchParams;

// Version of this script, which also applies to the platforms
const staticVersion = new URL(document.currentScript.src).search;

// Copy of unmodified fetch method
const _fetch = window.fetch;

// Player initialization methods
const players = {
	'Ruffle': async (container) => {
		// Allow script to be overridden by extension if it was compiled within the past 24 hours
		let overrideScript = false;
		if (window.RufflePlayer && window.RufflePlayer.sources.extension) {
			const buildDate = window.RufflePlayer.sources.extension.version.split('+')[1];
			if (Date.now() - new Date(buildDate).getTime() < 86400000)
				overrideScript = true;
		}

		// If script cannot/should not be overridden, load it
		const scriptUrl = 'https://unpkg.com/@ruffle-rs/ruffle';
		if (!overrideScript)
			await loadScript(scriptUrl, container);

		// Intercept fetches and return redirected response
		window.fetch = async (resource, options) => {
			// Get request as URL object
			let resourceUrl = new URL(resource instanceof Request ? resource.url : resource);

			// Fix for some obscure edge case I can't remember the exact details of
			if (resourceUrl.protocol == 'blob:')
				resourceUrl = new URL(resourceUrl.pathname);

			// Don't redirect if the requested URL belongs to the active player or doesn't use HTTP
			if (scriptUrl.startsWith(resourceUrl.origin) || !resourceUrl.protocol.startsWith('http'))
				return await _fetch(resource, options);

			// Get redirected URL and fetch
			const redirectInfo = await redirect(resourceUrl);
			const response = await _fetch(redirectInfo.new, options);

			// Spoof URL to bypass sitelocks
			Object.defineProperty(response, 'url', { value: redirectInfo.old.href });

			return response;
		};

		// Create player instance and add to page
		const player = window.RufflePlayer.newest().createPlayer();
		player.className = 'player';
		container.append(player);

		// Load the SWF
		player.ruffle().load({
			url: entryData.launchCommand,
			// Set base URL to directory of launch command
			base: entryData.launchCommand.substring(0, entryData.launchCommand.lastIndexOf('/') + 1),
			// Allow entries that use ExternalInterface to work
			allowScriptAccess: true,
			// Keep fullscreen constrained to the intended stage instead of exposing offstage content
			scale: 'showAll',
			forceScale: true,
			letterbox: 'on',
			wmode: 'opaque',
			backgroundColor: '#000000'
		});

		// Use custom player width/height if supplied
		let width, height;
		if (params.has('width')) {
			const widthParam = parseInt(params.get('width'), 10);
			if (!isNaN(widthParam))
				width = widthParam;
		}
		if (params.has('height')) {
			const heightParam = parseInt(params.get('height'), 10);
			if (!isNaN(heightParam))
				height = heightParam;
		}

		// Otherwise, set width and height to that of the SWF
		await new Promise(resolve => player.addEventListener('loadedmetadata', () => {
			if (!width) width = player.ruffle().metadata.width;
			if (!height) height = player.ruffle().metadata.height;
			resolve();
		}));

		// Use Flash Player defaults if width or height is invalid
		if (width <= 1) width = 550;
		if (height <= 1) height = 400;

		// Keep Ruffle's own fullscreen mode matched to the same dimensions used by the page sizer
		initFullscreenFit(player, width, height);

		// Build the sizer
		await initSizer(container, width, height);
	},
	'DirPlayer': async (container) => {
		// Observe when the player canvas is created and sized
		const canvasObserver = new MutationObserver((mutationList, observer) => {
			for (const mutation of mutationList) {
				if (mutation.target.nodeName == 'CANVAS') {
					// Stop observing mutations
					observer.disconnect();

					// Use custom player width/height if supplied, otherwise use canvas dimensions
					let [width, height] = [mutation.target.width, mutation.target.height];
					if (params.has('width')) {
						const widthParam = parseInt(params.get('width'), 10);
						if (!isNaN(widthParam) && widthParam > 1)
							width = widthParam;
					}
					if (params.has('height')) {
						const heightParam = parseInt(params.get('height'), 10);
						if (!isNaN(heightParam) && heightParam > 1)
							height = heightParam;
					}

					// Build the sizer and get out of here
					initSizer(container, width, height);
					break;
				}
			}
		});

		// Observe when the player is created
		const playerObserver = new MutationObserver((mutationList, observer) => {
			for (const mutation of mutationList) {
				if (mutation.addedNodes.length > 0 && mutation.addedNodes[0].nodeName == 'DIV') {
					// Stop observing mutations
					observer.disconnect();

					// Add CSS to player
					const player = mutation.addedNodes[0];
					player.classList.add('player', 'shockwave');

					// Start observing when player canvas is created and sized
					canvasObserver.observe(player, { subtree: true, attributes: true, attributeFilter: ['width'] });
				}
			}
		});
		playerObserver.observe(container, { childList: true });

		// Load the polyfill
		await loadScript('https://dirplayer-rs.s3.us-west-2.amazonaws.com/dirplayer-polyfill-latest.js', container);

		// Intercept fetches and return redirected response
		window.fetch = async (resource, options) => {
			// Get request as URL object
			const resourceUrl = new URL(resource instanceof Request ? resource.url : resource);

			// Don't redirect if the requested URL doesn't use HTTP or is a WASM file
			if (!resourceUrl.protocol.startsWith('http') || resourceUrl.pathname.endsWith('.wasm'))
				return await _fetch(resource, options);

			// Get redirected URL and fetch
			const redirectInfo = await redirect(resourceUrl);
			const response = await _fetch(redirectInfo.new, options);

			// Spoof URL to bypass sitelocks
			Object.defineProperty(response, 'url', { value: redirectInfo.old.href });

			return response;
		};

		// Initialize Shockwave embed to be replaced by the polyfill
		const embed = document.createElement('embed');
		embed.width = 480;
		embed.height = 360;

		// Try to parse components of SPR launch command
		const sprExps = [/(?:^|SPR.exe\s+)"(.*?)"/, /(?:^|SPR.exe\s+)([^ ]*)/];
		for (const sprExp of sprExps) {
			const sprMatch = entryData.launchCommand.match(sprExp);
			if (sprMatch) {
				embed.setAttribute('src', sprMatch[1]);
				for (const extParam of entryData.launchCommand.matchAll(/--setExternalParam\s+"(.*?)"\s+"(.*?)"/g))
					embed.setAttribute(extParam[1], extParam[2]);
				break;
			}
		}

		// Otherwise, just use the full launch command
		if (!embed.hasAttribute('src'))
			embed.setAttribute('src', entryData.launchCommand);

		// Add embed to page
		container.append(embed);
	},
	'X_ITE': async (container) => {
		// Load the script
		await loadScript('https://create3000.github.io/code/x_ite/latest/x_ite.min.js', container);

		// Create copy of unmodified createElement method
		const _createElement = document.createElement;
		// Intercept calls to createElement and return <img> elements with redirected src attribute
		document.createElement = function(...args) {
			const observer = new MutationObserver(async mutationList => {
				for (const mutation of mutationList) {
					// Only redirect requests that haven't already been redirected yet
					if (!['blob:', zipServerOrigin, legacyServerOrigin].some(prefix => mutation.target.src.startsWith(prefix)))
						mutation.target.src = (await redirect(new URL(mutation.target.src))).new;
				}
			});

			// Create the element
			const element = _createElement.apply(this, args);
			// If created element is an <img> element, observe changes to src attribute
			if (element.tagName == 'IMG')
				observer.observe(element, { attributes: true, attributeFilter: ['src'] });

			return element;
		};

		// Create player instance and add to page
		const player = X3D.createBrowser();
		player.className = 'player';
		container.append(player);

		// Use custom player width/height if supplied, otherwise use 900x600 since VRML/X3D files do not specify dimensions
		let [width, height] = [900, 600];
		if (params.has('width')) {
			const widthParam = parseInt(params.get('width'), 10);
			if (!isNaN(widthParam) && widthParam > 1)
				width = widthParam;
		}
		if (params.has('height')) {
			const heightParam = parseInt(params.get('height'), 10);
			if (!isNaN(heightParam) && heightParam > 1)
				height = heightParam;
		}

		// Build the sizer
		await initSizer(container, width, height);

		// Set base URL to directory of launch command and load the world
		player.browser.baseURL = entryData.launchCommand.substring(0, entryData.launchCommand.lastIndexOf('/') + 1);
		player.browser.loadURL(new X3D.MFString((await redirect(new URL(entryData.launchCommand))).new));
	}
};

// Initialize a player of the 9o3o-emu family, which all share the same interface
async function initEmu(container) {
	await loadScript(emu.script, container);

	// Use custom player width/height if supplied
	const [width, height] = ['width', 'height'].map(param => {
		const value = parseInt(params.get(param), 10);
		return value > 1 ? value : undefined;
	});

	// Add player to page and use 960x600 until it reports the dimensions of the game, since not all entries specify them
	const element = document.createElement('div');
	element.className = 'player';
	container.append(element);
	initSizer(container, width ?? 960, height ?? 600);

	const fullscreen = document.querySelector('.fullscreen');

	// Collect error reports, but not for files that weren't meant to be launched
	const reports = emu.reports && !params.has('path') ? initReports() : null;

	const player = window.emu9o3o[emu.name].create(element, {
		// The player shows the progress of the download, and any error it ends with
		zip: progress => loadGameZip(event => progress(event.loaded, event.total)),
		launch: entryData.rawLaunchCommand,
		id: entryData.id,
		title: entryData.title,
		width,
		height,
		// Games without dimensions of their own may report zero
		onsize: (width, height) => { if (width > 0 && height > 0) initSizer(container, width, height); },
		onlink: showGameLink,
		onerror: text => {
			console.error(text);

			// The player shows its own errors, unless it could not be loaded completely
			if (!element.hasChildNodes()) {
				container.textContent = `Failed to load ${playerName}.`;
				container.style.maxWidth = '';
				container.classList.add('loading');
				fullscreen.classList.add('hidden');
				document.querySelector('.report').classList.add('hidden');
			}
		},
		onreport: reports?.receive,
	});
	reports?.showButton(player);

	fullscreen.addEventListener('click', () => player.requestFullscreen());
	fullscreen.classList.remove('hidden');
}

// Collect error reports from a player and send them to the server
// The server accepts one automatic report and one from the visitor per entry and day
function initReports() {
	const automatic = initReportSender('automatic');
	const manual = initReportSender('manual');
	const button = document.querySelector('.report');
	const choice = document.querySelector('.report-choice');
	let seen = !document.hidden;

	const showChoice = show => {
		choice.classList.toggle('hidden', !show);
		button.classList.toggle('hidden', show);
	};

	// Automatic reports are sent when the page is left, but never if the visitor hasn't even seen it
	const leave = () => { if (seen) automatic.send(); };
	window.addEventListener('pagehide', leave);
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden) seen = true;
		// Give the player a moment to hand over its latest report
		else setTimeout(() => { if (document.hidden) leave(); }, 1000);
	});

	// Send the report once the visitor has chosen what is wrong
	for (const option of choice.querySelectorAll('.button'))
		option.addEventListener('click', async () => {
			const report = manual.report;
			showChoice(false);
			if (!option.dataset.problem || !report) {
				manual.report = null;
				return;
			}

			button.textContent = '[Reporting...]';
			button.classList.remove('button');
			report.problem = option.dataset.problem;
			await manual.prepare(report);
			button.textContent = `[${await manual.send()}]`;
		});

	return {
		// Called by the player with its latest report, or null if the visitor has turned off reports
		// Returns false if no more are needed
		receive: (report, now) => {
			if (!report) {
				automatic.report = manual.report = null;
				showChoice(false);
			}
			else if (report.reason == 'visitor')
				manual.report = report;
			else if (!automatic.status) {
				automatic.report = report;
				// Anything that isn't urgent can wait, since there may be more to come or the visitor may still turn off reports
				automatic.prepare(report).then(() => { if (now || document.hidden) leave(); });
			}
			return !automatic.status || !manual.status;
		},
		showButton: player => {
			// Older builds of the player don't support reports
			if (!player.report) return;
			button.addEventListener('click', async () => {
				if (manual.status) return;
				const isOn = await player.report() && manual.report;
				button.textContent = isOn ? '[Report broken game]' : '[Reports are turned off]';
				if (isOn) showChoice(true);
			});
			button.classList.remove('hidden');
		},
	};
}

// Prepare and send a report of one kind
function initReportSender(kind) {
	// Browsers refuse to send more than 64 KB while the page is being left
	const maxLeaving = 60 * 1024;
	const maxPacked = kind == 'automatic' ? Math.min(emu.reports.maxSize, maxLeaving) : emu.reports.maxSize;
	const maxUnpacked = maxPacked * 6;
	let packed, token, tokenTime;
	let queue = Promise.resolve();

	const pack = async report => {
		const json = new Blob([JSON.stringify(report)]);
		const gzip = await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob();
		if (!report.input || (gzip.size <= maxPacked && json.size <= maxUnpacked)) return gzip;

		// If the report is too large, leave out mouse movements, then the entire input
		const input = report.input.replace(/(^|;)[\d.]+:move [^;]*/g, '').replace(/^;/, '');
		return await pack({ ...report, input: input.length < report.input.length ? input : '' });
	};
	const getStatus = response => response.ok ? 'Reported' : response.status == 429 ? 'Already reported today' : 'Report failed';

	const sender = {
		// The latest report, or null if the visitor doesn't want to send it
		report: null,
		// What became of it, no more reports are sent once this is set
		status: '',
		// Compress the report and get a token for it, since there is no time for that when the page is left
		prepare: report => queue = queue.then(async () => {
			if (sender.status || !sender.report) return;
			report.game.zip = entryData.gameZip.split('/').pop();
			packed = await pack(report);

			// Tokens are only valid for two hours
			if (token && Date.now() - tokenTime < 3600000) return;
			try {
				const response = await _fetch('/report-token', { method: 'POST', body: JSON.stringify({ emu: playerName, id: entryData.id, kind }) });
				if (!response.ok) {
					sender.status = getStatus(response);
					return;
				}
				({ token } = await response.json());
				tokenTime = Date.now();
			}
			catch { sender.status = 'Report failed'; }
		}),
		send: async () => {
			if (sender.status || !sender.report || !packed || !token) return sender.status;
			sender.status = 'Reported';
			try {
				// The page may be closed while sending
				sender.status = getStatus(await _fetch('/report', { method: 'POST', headers: { 'X-Report-Token': token }, body: packed, keepalive: packed.size <= maxLeaving }));
			}
			catch { sender.status = 'Report failed'; }
			return sender.status;
		},
	};
	return sender;
}

// Show a link that the game wants to open below the player
function showGameLink(url) {
	if (!/^https?:\/\//i.test(url)) return;

	let gameLink = document.querySelector('.game-link');
	if (!gameLink) {
		gameLink = document.createElement('div');
		gameLink.className = 'game-link';
		document.querySelector('.actions').before(gameLink);
	}

	const link = document.createElement('a');
	link.href = url;
	link.target = '_blank';
	link.rel = 'noopener noreferrer';
	link.textContent = url;
	gameLink.replaceChildren('The game wants to open: ', link);
}

// Keep fullscreen players centered at the intended aspect ratio
function initFullscreenFit(player, width, height) {
	const ratio = width / height;
	const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;

	const resize = () => {
		if (fullscreenElement() !== player)
			return;

		let fullscreenWidth = window.innerWidth;
		let fullscreenHeight = window.innerHeight;
		if (fullscreenWidth / fullscreenHeight > ratio)
			fullscreenWidth = Math.round(fullscreenHeight * ratio);
		else
			fullscreenHeight = Math.round(fullscreenWidth / ratio);

		player.style.setProperty('width', `${fullscreenWidth}px`, 'important');
		player.style.setProperty('height', `${fullscreenHeight}px`, 'important');
	};

	const fullscreenChange = () => {
		if (fullscreenElement() === player) {
			player.classList.add('fullscreen-fit');
			resize();
			window.addEventListener('resize', resize);
		}
		else {
			player.classList.remove('fullscreen-fit');
			player.style.removeProperty('width');
			player.style.removeProperty('height');
			window.removeEventListener('resize', resize);
		}
	};

	document.addEventListener('fullscreenchange', fullscreenChange);
	document.addEventListener('webkitfullscreenchange', fullscreenChange);
}

// Take a request and return a redirected URL (and the old one too)
async function redirect(request) {
	// The requested URL, adjusted to use the launch command as the base if necessary
	const oldUrl = (() => {
		const isRelative = [location.origin, zipServerOrigin, legacyServerOrigin].some(origin => origin == request.origin);
		return isRelative ? new URL(request.pathname.substring(1), entryData.launchCommand) : request;
	})();

	// The actual URL from which the requested file will be retrieved
	const newUrl = await (async () => {
		// If the entry is zipped and the requested file exists inside of the zip, return a blob URL of the file
		if (gameZipData) {
			const requestPathLower = decodeURIComponent('content/' + oldUrl.hostname + oldUrl.pathname).toLowerCase();
			for (const path in gameZipData.files) {
				if (path.toLowerCase() != requestPathLower)
					continue;

				const file = gameZipData.files[path];
				if (file && !file.dir)
					return URL.createObjectURL(await file.async('blob'));
			}
		}

		// If entry is not zipped and/or the requested file does not exist inside of the zip, return URL on the legacy file server
		return entryData.legacyServer + '/' + oldUrl.hostname + oldUrl.pathname;
	})();

	return { old: oldUrl, new: newUrl };
};

// Download the zip of the entry and show its files in the panel
async function loadGameZip(onProgress) {
	// Fetch zip and load JSZip script to interpret it
	const [gameZip] = await Promise.all([
		new Promise(resolve => {
			const xhr = new XMLHttpRequest();
			xhr.responseType = emu ? 'arraybuffer' : 'blob';

			xhr.addEventListener('progress', onProgress);
			xhr.addEventListener('load', () => resolve(xhr.response));
			xhr.addEventListener('error', () => resolve(null));

			xhr.open('GET', entryData.gameZip);
			xhr.send();
		}),
		loadScript('/jszip.min.js')
	]);

	if (!gameZip)
		throw new Error('Failed to download game data.');

	// Open zip through JSZip
	try {
		gameZipData = await new JSZip().loadAsync(gameZip);
		initFileViewer();
	}
	catch (error) {
		console.error(error);
		throw new Error('Failed to open game data.');
	}

	// Don't keep a zip that will be handed to the player
	if (emu) gameZipData = null;
	return gameZip;
}

// Check if a launch command or path contains one of the file extensions of a platform
// Exact extensions have to be at the end of a file name, since they are also found elsewhere (e.g. .spl in www.splashworks.com)
function hasExtension(platform, text) {
	text = text.toLowerCase();
	return platform.extensions.some(ext => text.includes(ext))
		|| (platform.exactExtensions ?? []).some(ext => text.split(ext).slice(1).some(rest => !/^[a-z\d]/.test(rest)));
}

// Start the player
async function initPlayer(container) {
	// Retrieve entry/platform information
	entryData = container.dataset;
	supportedPlatforms = await (await fetch('/platforms' + staticVersion)).json();

	// Some platforms are identified by name, and their file extensions only count for their own entries
	const namedPlatform = supportedPlatforms.find(platform => platform.emu && platform.name == entryData.platform);
	const extPlatforms = supportedPlatforms.filter(platform => !platform.emu);
	filePlatforms = [...extPlatforms, namedPlatform ?? []].flat();

	let invalidLaunchCommand = entryData.launchCommand == '';

	// Identify player from platform name or launch command
	if (!invalidLaunchCommand) {
		const extPlatform = extPlatforms.find(platform => hasExtension(platform, entryData.launchCommand));
		// A file chosen from the zip may belong to another platform than the entry itself
		const platform = params.has('path') ? extPlatform ?? namedPlatform : namedPlatform ?? extPlatform;
		if (!platform)
			invalidLaunchCommand = true;
		else
			({ player: playerName, emu } = platform);
	}

	legacyServerOrigin = new URL(entryData.legacyServer).origin;

	const message = document.createElement('div');
	message.className = 'message';
	container.append(message);

	// Display a warning containing the entry's extreme tags if it is NSFW
	if (entryData.extremeTags != '') {
		const extremeTagList = document.createElement('b');
		extremeTagList.textContent = entryData.extremeTags;
		message.append('This entry contains the following extreme tags:\n\n', extremeTagList, '\n\nClick anywhere to continue.');

		// Wait for the container to be clicked before continuing
		await new Promise(resolve => {
			container.addEventListener('click', () => {
				message.textContent = '';
				resolve();
			}, { once: true });
		});
	}

	if (emu) {
		// Legacy entries have nothing to hand to the player
		if (entryData.gameZip == '') {
			message.textContent = `This entry has no game data.\n\n${entryData.platform} entries can only be played if they have been zipped.`;
			return;
		}

		// Otherwise, the player shows its own start screen while the zip is downloaded
	}
	else if (entryData.gameZip != '') {
		zipServerOrigin = new URL(entryData.gameZip).origin;

		const launchCommandText = document.createElement('span');
		const launchCommandBold = document.createElement('b');
		launchCommandText.className = 'message-url';
		launchCommandBold.textContent = entryData.launchCommand || 'undefined';
		launchCommandText.append(launchCommandBold);

		const gameZipText = document.createElement('span');
		const gameZipBold = document.createElement('b');
		gameZipText.className = 'message-url';
		gameZipBold.textContent = entryData.gameZip;
		gameZipText.append(gameZipBold, '...');

		// Display loading text with bold and special wrapping applied to launch command and zip URL
		const percentageText = document.createTextNode('0');
		message.append('Loading ', launchCommandText, ' from ', gameZipText, '\n\n', percentageText, '%');

		try {
			await loadGameZip(event => {
				// Update loading percentage
				percentageText.nodeValue = Math.round(event.loaded / event.total * 100);
			});
		}
		catch (error) {
			message.textContent = error.message;
			return;
		}
	}
	else if (!invalidLaunchCommand) {
		zipServerOrigin = '';

		const launchCommandText = document.createElement('span');
		const launchCommandBold = document.createElement('b');
		launchCommandText.className = 'message-url';
		launchCommandBold.textContent = entryData.launchCommand || 'undefined';
		launchCommandText.append(launchCommandBold, '...');

		// Display static loading message for legacy entry
		message.append('Loading ', launchCommandText);
	}
	else {
		// Abort legacy entry immediately if launch command is invalid
		message.textContent = 'The launch command is invalid.';
		return;
	}

	// Abort zipped entry after loading the zip if launch command is invalid, allowing the zip to be browsed
	if (invalidLaunchCommand) {
		message.textContent = 'The launch command is invalid.\n\nCheck the info panel for supported files.';
		return;
	}

	// Clear loading text
	container.textContent = '';

	// Add player to page and activate redirector
	(emu ? initEmu : players[playerName])(container);
}

// Show entry files in the panel if zip is loaded
function initFileViewer() {
	// Create table header
	const filesHeader = document.createElement('div');
	filesHeader.className = 'header-small';
	filesHeader.textContent = 'Files';

	// Create table
	const filesTable = document.createElement('div');
	filesTable.className = 'table';
	// Loop through files in zip and add them to table
	for (const path in gameZipData.files) {
		const file = gameZipData.files[path];
		if (!path.startsWith('content/') || !file || file.dir) continue;
		const shortPath = path.substring('content/'.length);

		// Create table row
		const tableRow = document.createElement('div');
		tableRow.className = 'row';

		// Create path text
		let tablePath;
		if (filePlatforms.some(platform => hasExtension(platform, shortPath))) {
			// Make path a direct link if file is supported
			tablePath = document.createElement('a');
			const pathUrl = new URL(location.origin);
			pathUrl.searchParams.set('id', entryData.id);
			if (params.has('rev'))
				pathUrl.searchParams.set('rev', params.get('rev'));
			pathUrl.searchParams.set('path', shortPath);
			tablePath.href = pathUrl.href;
		}
		else
			tablePath = document.createElement('div');
		tablePath.className = 'path';
		tablePath.textContent = shortPath;

		// Add path to row and row to table
		tableRow.append(tablePath);
		filesTable.append(tableRow);
	}

	// Add table to panel
	const panel = document.querySelector('.panel');
	panel.append(filesHeader, filesTable);
}

// Build an aspect ratio-maintaining element to properly scale player
async function initSizer(container, width, height) {
	container.style.setProperty('--player-aspect-ratio', `${width} / ${height}`);

	// Create sizer element and add it to page, unless the player is only changing its size
	if (!container.querySelector('.sizer')) {
		const sizer = document.createElement('div');
		sizer.className = 'sizer';
		container.append(sizer);
	}

	// Prevent player from exceeding width of content and activate sizer
	container.style.maxWidth = width + 'px';
	container.classList.remove('loading');
}

// Allow info panel to be toggled and open it automatically if needed
function initPanel(container) {
	const moreInfo = document.querySelector('.more-info');
	moreInfo.addEventListener('click', () => togglePanel(container, moreInfo));

	if (localStorage.getItem('showPanel') == 'true')
		togglePanel(container, moreInfo);
}

// Allow the user to expand/shrink the info panel
function initDraggable(container) {
	const draggable = document.querySelector('.draggable');
	const bodyData = document.body.dataset;
	let initPanelWidth, initMousePos;

	draggable.addEventListener('mousedown', event => {
		bodyData.dragging = 'true';
		initPanelWidth = container.offsetWidth;
		initMousePos = event.clientX;
	});
	document.addEventListener('mouseup', () => {
		delete bodyData.dragging;
	});

	document.addEventListener('mousemove', event => {
		if (bodyData.dragging == 'true')
			container.style.width = `${initPanelWidth + (initMousePos - event.clientX)}px`;
	});
}

// Show/hide info panel
function togglePanel(container, moreInfo) {
	container.classList.toggle('hidden');
	if (container.classList.contains('hidden')) {
		localStorage.setItem('showPanel', 'false');
		moreInfo.textContent = '[More Info]';
	}
	else {
		localStorage.setItem('showPanel', 'true');
		moreInfo.textContent = '[Less Info]';
	}
}

// Fetch a script and return a promise that resolves when it is loaded
function loadScript(url, container = null) {
	// If a container is supplied, assume a player script is being loaded and display a loading message for it
	if (container) container.textContent = `Loading ${playerName}...`;

	const script = document.createElement('script');
	const scriptLoad = new Promise(resolve => script.addEventListener('load', () => {
		// Clear the loading message once the script has been loaded
		if (container) container.textContent = '';
		resolve();
	}));
	script.addEventListener('error', () => {
		if (container) container.textContent = `Failed to load ${playerName}.`;
	});
	script.src = url;
	document.head.append(script);

	return scriptLoad;
}

document.addEventListener('DOMContentLoaded', () => {
	// Prepare the player
	const playerContainer = document.querySelector('.player-container');
	initPlayer(playerContainer);

	// Prepare the info panel
	const panelContainer = document.querySelector('.panel-container');
	initPanel(panelContainer);
	initDraggable(panelContainer);
});
