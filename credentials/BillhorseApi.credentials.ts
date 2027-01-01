import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class BillhorseApi implements ICredentialType {
	name = 'billhorseApi';

	displayName = 'Billhorse API';

	icon: Icon = { light: 'file:../icons/billhorse.svg', dark: 'file:../icons/billhorse.dark.svg' };

	documentationUrl = 'https://github.com/Billhorse/n8n-nodes-billhorse#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Free at <a href="https://console.billhorse.com" target="_blank">console.billhorse.com</a>',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.billhorse.com/v1',
			description: 'Only change this if you host Billhorse yourself',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// Validating is free and, unlike /usage, also works in self-hosted installations.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/validate',
			method: 'POST',
			headers: { 'Content-Type': 'application/xml' },
			body: '<test/>',
		},
	};
}
