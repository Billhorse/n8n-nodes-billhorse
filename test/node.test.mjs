// Runs the built node against a stand-in for the API, without n8n and network access.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { beforeEach, test } from 'node:test';

const require = createRequire(import.meta.url);
const { Billhorse } = require('../dist/nodes/Billhorse/Billhorse.node.js');
const { NodeApiError, NodeOperationError } = require('n8n-workflow');

let requests;
let responses;
beforeEach(() => {
	requests = [];
	responses = [];
});

function respond(statusCode, body, headers = {}) {
	responses.push({
		statusCode,
		headers,
		body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
	});
}

/** Runs the node once for every set of parameters. */
async function run(
	items,
	{ continueOnFail = false, baseUrl = 'https://api.example.com/v1/' } = {},
) {
	const context = {
		getInputData: () => items,
		getNode: () => ({ name: 'Billhorse', type: 'billhorse', typeVersion: 1, parameters: {} }),
		getNodeParameter: (name, i, fallback) =>
			({ binaryPropertyName: 'data', outputPropertyName: 'data', ...items[i] })[name] ?? fallback,
		getCredentials: async () => ({ apiKey: 'key', baseUrl }),
		continueOnFail: () => continueOnFail,
		helpers: {
			assertBinaryData: () => ({ fileName: 'my.invoice.xml' }),
			getBinaryDataBuffer: async () => Buffer.from('<Invoice/>'),
			prepareBinaryData: async (content, fileName, mimeType) => ({
				content: content.toString(),
				fileName,
				mimeType,
			}),
			async httpRequestWithAuthentication(credential, request) {
				assert.equal(credential, 'billhorseApi');
				requests.push(request);
				return responses.shift();
			},
		},
	};
	return (await new Billhorse().execute.call(context))[0];
}

test('validate returns the report', async () => {
	respond(200, { valid: false, findings: [{ id: 'BR-DE-15' }] });
	const [item] = await run([{ operation: 'validate', options: { lang: 'de', target: '' } }]);
	assert.deepEqual(item, {
		json: { valid: false, findings: [{ id: 'BR-DE-15' }] },
		pairedItem: { item: 0 },
	});
	assert.equal(requests[0].url, 'https://api.example.com/v1/validate');
	assert.deepEqual(requests[0].qs, { lang: 'de' });
	assert.equal(requests[0].body.toString(), '<Invoice/>');
});

test('convert returns a file and what was left out', async () => {
	respond(200, '<Ä/>', { 'billhorse-omitted': 'BG-DEX-01=13, BG-DEX-09=2' });
	const options = { idempotencyKey: 'abc' };
	const [item] = await run([{ operation: 'convert', format: 'peppol', options }]);
	assert.deepEqual(item.binary.data, {
		content: '<Ä/>',
		fileName: 'my.invoice-peppol.xml',
		mimeType: 'application/xml',
	});
	assert.deepEqual(item.json.omitted, [
		{ field: 'BG-DEX-01', count: 13 },
		{ field: 'BG-DEX-09', count: 2 },
	]);
	assert.deepEqual(requests[0].qs, { format: 'peppol' });
	assert.equal(requests[0].headers['Idempotency-Key'], 'abc');
});

test('generate takes an object or text', async () => {
	const invoice = JSON.parse(await readFile(new URL('invoice.json', import.meta.url), 'utf8'));
	respond(200, '<a/>');
	respond(200, '<b/>');
	const operation = { operation: 'generate', format: 'xrechnung' };
	const items = await run([
		{ ...operation, invoice },
		{ ...operation, invoice: JSON.stringify({ ...invoice, number: '2027/1' }) },
	]);
	assert.deepEqual(
		items.map(({ json }) => json.fileName),
		['RE-2026-001-xrechnung.xml', '2027-1-xrechnung.xml'],
	);
	assert.deepEqual(JSON.parse(requests[0].body.toString()), invoice);
	await assert.rejects(run([{ ...operation, invoice: '{' }]), (error) => {
		assert.ok(error instanceof NodeOperationError);
		return /'Invoice' is not valid JSON/.test(error.message);
	});
});

test('explains why the API refused a request', async () => {
	respond(422, { title: 'missing_values', detail: 'regimeFiscale is missing.' });
	await assert.rejects(run([{ operation: 'convert', format: 'fatturapa' }]), (error) => {
		assert.ok(error instanceof NodeApiError);
		assert.equal(error.message, 'regimeFiscale is missing.');
		assert.equal(error.description, 'missing_values');
		assert.equal(error.httpCode, '422');
		assert.equal(error.context.itemIndex, 0);
		return true;
	});
	respond(422, { report: { findings: [{ message: 'The file is not well-formed XML.' }] } });
	await assert.rejects(run([{ operation: 'parse' }]), {
		message: 'The file is not well-formed XML.',
	});
});

test('continues after a refused item if asked to', async () => {
	respond(413, { title: 'too_large', detail: 'Over 10 MB.' });
	respond(200, { valid: true });
	const items = await run([{ operation: 'validate' }, { operation: 'validate' }], {
		continueOnFail: true,
	});
	assert.deepEqual(
		items.map(({ json }) => json),
		[{ error: 'Over 10 MB.' }, { valid: true }],
	);
});

test('waits when the rate limit is reached, but not forever', async () => {
	respond(429, {}, { 'retry-after': '0' });
	respond(200, { valid: true });
	await run([{ operation: 'validate' }]);
	assert.equal(requests.length, 2);
	respond(429, { detail: 'Rate limit exceeded.' }, { 'retry-after': '3600' });
	await assert.rejects(run([{ operation: 'validate' }]), { message: 'Rate limit exceeded.' });
	assert.equal(requests.length, 3);
});
