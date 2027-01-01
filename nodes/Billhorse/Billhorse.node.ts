import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { properties } from './descriptions';
import { billhorseRequest } from './transport';

export class Billhorse implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Billhorse',
		name: 'billhorse',
		icon: { light: 'file:../../icons/billhorse.svg', dark: 'file:../../icons/billhorse.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{ $parameter["operation"] }}',
		description: 'Validate, parse, convert and generate e-invoices',
		defaults: { name: 'Billhorse' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'billhorseApi', required: true }],
		usableAsTool: true,
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				returnData.push({ ...(await runItem.call(this, i)), pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Both return an error of their own class unchanged.
				if (error instanceof NodeApiError)
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [returnData];
	}
}

async function runItem(this: IExecuteFunctions, i: number): Promise<INodeExecutionData> {
	const operation = this.getNodeParameter('operation', i) as string;
	const options = this.getNodeParameter('options', i, {}) as IDataObject;

	let content: Buffer;
	let contentType = 'application/octet-stream';
	let fileName = 'invoice';
	if (operation === 'generate') {
		const invoice = readInvoice.call(this, i);
		content = Buffer.from(JSON.stringify(invoice));
		contentType = 'application/json';
		if (typeof invoice.number === 'string' && invoice.number) fileName = invoice.number;
	} else {
		const field = this.getNodeParameter('binaryPropertyName', i) as string;
		const file = this.helpers.assertBinaryData(i, field);
		content = await this.helpers.getBinaryDataBuffer(i, field);
		if (file.fileName) fileName = file.fileName.replace(/\.[^.]*$/, '');
	}

	if (operation === 'validate' || operation === 'parse') {
		const { body } = await billhorseRequest.call(
			this,
			i,
			`/${operation}`,
			content,
			contentType,
			options,
		);
		return { json: JSON.parse(body.toString('utf8')) as IDataObject };
	}

	const format = this.getNodeParameter('format', i) as string;
	const query = { ...options, format };
	const { body, headers } = await billhorseRequest.call(
		this,
		i,
		`/${operation}`,
		content,
		contentType,
		query,
	);
	const outputField = this.getNodeParameter('outputPropertyName', i) as string;
	// Invoice numbers often contain slashes.
	const name = `${fileName.replace(/[\\/:*?"<>|]/g, '-')}-${format}.xml`;
	const binary = await this.helpers.prepareBinaryData(body, name, 'application/xml');
	return {
		json: { format, fileName: name, omitted: parseOmitted(headers['billhorse-omitted']) },
		binary: { [outputField]: binary },
	};
}

/** The field holds text or, with an expression, an object. */
function readInvoice(this: IExecuteFunctions, i: number): IDataObject {
	let invoice = this.getNodeParameter('invoice', i) as unknown;
	if (typeof invoice === 'string') {
		try {
			invoice = JSON.parse(invoice);
		} catch {
			throw new NodeOperationError(this.getNode(), "'Invoice' is not valid JSON", { itemIndex: i });
		}
	}
	if (typeof invoice !== 'object' || invoice === null || Array.isArray(invoice)) {
		throw new NodeOperationError(this.getNode(), "'Invoice' must be a JSON object", {
			itemIndex: i,
		});
	}
	return invoice as IDataObject;
}

/** Content the new format has no field for: `BG-DEX-01=13, BG-DEX-09=2` */
function parseOmitted(header: unknown): IDataObject[] {
	if (typeof header !== 'string' || header === '') return [];
	return header.split(',').map((entry) => {
		const [field, count] = entry.trim().split('=');
		return { field, count: Number(count) };
	});
}
