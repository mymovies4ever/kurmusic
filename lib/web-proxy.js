const { Readable } = require('node:stream');

const SAAVN_API_BASE = 'https://www.jiosaavn.com/api.php';
const DEFAULT_USER_AGENT =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';

const ALLOWED_STREAM_HOST_SUFFIXES = ['saavncdn.com', 'jiosaavn.com'];

function setCorsHeaders(res) {
	res.setHeader('Access-Control-Allow-Origin', '*');
	res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
	res.setHeader('Access-Control-Allow-Headers', 'Range, Accept, Content-Type');
	res.setHeader(
		'Access-Control-Expose-Headers',
		'Content-Range, Accept-Ranges, Content-Length, Content-Type'
	);
}

function isAllowedMediaHost(hostname) {
	const normalized = String(hostname || '').toLowerCase();
	return ALLOWED_STREAM_HOST_SUFFIXES.some(
		(suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`)
	);
}

async function handleSaavnProxy(req, res) {
	setCorsHeaders(res);
	if (req.method === 'OPTIONS') {
		res.statusCode = 204;
		res.end();
		return;
	}

	try {
		const incomingUrl = new URL(req.url || '/', 'http://localhost');
		const upstreamUrl = new URL(SAAVN_API_BASE);
		upstreamUrl.searchParams.set('_format', 'json');
		upstreamUrl.searchParams.set('_marker', '0');
		upstreamUrl.searchParams.set('api_version', '4');
		upstreamUrl.searchParams.set('ctx', 'web6dot0');

		let language = '';
		for (const [key, value] of incomingUrl.searchParams.entries()) {
			if (key === 'lang') {
				language = value;
				continue;
			}
			upstreamUrl.searchParams.set(key, value);
		}

		const headers = {
			Accept: 'application/json, text/plain, */*',
			'User-Agent': DEFAULT_USER_AGENT,
			Origin: 'https://www.jiosaavn.com',
			Referer: 'https://www.jiosaavn.com/',
		};
		if (language) {
			headers.cookie = `L=${encodeURIComponent(language)}`;
		}

		const upstream = await fetch(upstreamUrl.toString(), {
			method: 'GET',
			headers,
		});

		const bodyText = await upstream.text();
		const call = incomingUrl.searchParams.get('__call') || '';
		res.statusCode = upstream.status;
		res.setHeader('Content-Type', 'application/json; charset=utf-8');
		res.setHeader(
			'Cache-Control',
			call.includes('AuthToken') ? 'no-store' : 'public, max-age=60, s-maxage=180'
		);
		res.end(bodyText);
	} catch (error) {
		res.statusCode = 502;
		res.setHeader('Content-Type', 'application/json; charset=utf-8');
		res.end(
			JSON.stringify({
				error: error instanceof Error ? error.message : 'Upstream JioSaavn request failed',
			})
		);
	}
}

async function handleStreamProxy(req, res) {
	setCorsHeaders(res);
	if (req.method === 'OPTIONS') {
		res.statusCode = 204;
		res.end();
		return;
	}

	try {
		const incomingUrl = new URL(req.url || '/', 'http://localhost');
		const rawTarget = incomingUrl.searchParams.get('url');
		if (!rawTarget) {
			res.statusCode = 400;
			res.end('Missing url parameter');
			return;
		}

		const targetUrl = new URL(rawTarget);
		if (
			(targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') ||
			!isAllowedMediaHost(targetUrl.hostname)
		) {
			res.statusCode = 403;
			res.end('Forbidden target host');
			return;
		}

		const headers = {
			Accept: '*/*',
			Origin: 'https://www.jiosaavn.com',
			Referer: 'https://www.jiosaavn.com/',
			'User-Agent': DEFAULT_USER_AGENT,
		};
		if (req.headers && req.headers.range) {
			headers.Range = String(req.headers.range);
		}

		const upstream = await fetch(targetUrl.toString(), {
			method: req.method === 'HEAD' ? 'HEAD' : 'GET',
			headers,
		});

		res.statusCode = upstream.status;
		const passthroughHeaders = [
			'content-type',
			'content-length',
			'content-range',
			'accept-ranges',
			'cache-control',
		];
		for (const headerName of passthroughHeaders) {
			const headerVal = upstream.headers.get(headerName);
			if (headerVal) {
				res.setHeader(headerName, headerVal);
			}
		}

		if (req.method === 'HEAD' || !upstream.body) {
			res.end();
			return;
		}

		Readable.fromWeb(upstream.body).pipe(res);
	} catch (error) {
		res.statusCode = 502;
		res.end(error instanceof Error ? error.message : 'Stream proxy failed');
	}
}

module.exports = {
	handleSaavnProxy,
	handleStreamProxy,
	isAllowedMediaHost,
};
