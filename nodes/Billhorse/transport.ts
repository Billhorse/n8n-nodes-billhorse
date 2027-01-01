import type {
	IDataObject,
	IExecuteFunctions,
	IN8nHttpFullResponse,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

const MAX_ATTEMPTS = 3;
const MAX_DELAY_SECONDS = 60;

export interface ApiResponse {
	body: Buffer;
	headers: IDataObject;
}

/** Calls the API. Waits and repeats when the rate limit is reached, such answers are not counted. */
export async function billhorseRequest(
	this: IExecuteFunctions,
	itemIndex: number,
	path: string,
	body: Buffer,
	contentType: string,
	{ idempotencyKey, ...options }: IDataObject,
): Promise<ApiResponse> {
	const { baseUrl } = await this.getCredentials<{ baseUrl: string }>('billhorseApi', itemIndex);
	const headers: IDataObject = { 'Content-Type': contentType };
	if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
	const qs: IDataObject = {};
	for (const [name, value] of Object.entries(options)) {
		if (value !== '' && value !== undefined) qs[name] = value;
	}

	for (let attempt = 1; ; attempt++) {
		const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'billhorseApi', {
			method: 'POST',
			url: `${baseUrl.replace(/\/+$/, '')}${path}`,
			qs,
			headers,
			body,
			encoding: 'arraybuffer',
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
			timeout: 60_000,
		})) as IN8nHttpFullResponse;
		const content = Buffer.from(response.body as unknown as ArrayBuffer);
		if (response.statusCode < 300) return { body: content, headers: response.headers };

		const retryAfter = Number(response.headers['retry-after'] ?? NaN);
		const delay = retryAfter >= 0 ? retryAfter : 2 ** (attempt - 1);
		// 409 names a pause only while the first request with the same key is still running.
		const retryable =
			[429, 503].includes(response.statusCode) || (response.statusCode === 409 && retryAfter >= 0);
		if (retryable && attempt < MAX_ATTEMPTS && delay <= MAX_DELAY_SECONDS) {
			await sleep(delay * 1000);
			continue;
		}

		const problem = parseJson(content);
		// /parse answers unreadable files with the report instead of a problem.
		const reason = problem.detail ?? problem.report?.findings?.[0]?.message;
		throw new NodeApiError(this.getNode(), problem as unknown as JsonObject, {
			itemIndex,
			httpCode: String(response.statusCode),
			message:
				reason ?? problem.title ?? `The Billhorse API answered with HTTP ${response.statusCode}`,
			description: problem.title,
		});
	}
}

interface Problem {
	title?: string;
	detail?: string;
	report?: { findings?: Array<{ message: string }> };
}

function parseJson(content: Buffer): Problem {
	try {
		return JSON.parse(content.toString('utf8')) as Problem;
	} catch {
		return {};
	}
}
