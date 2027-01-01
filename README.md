# n8n-nodes-billhorse

This n8n community node validates, reads, converts and generates e-invoices with the [Billhorse API](https://billhorse.com/docs/).

**Formats:** XRechnung, ZUGFeRD / Factur-X, Peppol BIS Billing 3.0, EN 16931 in UBL and CII, NLCIUS (Netherlands), FatturaPA (Italy), FA(3) for KSeF (Poland) and Facturae (Spain)

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Example workflows](#example-workflows) · [Cost and privacy](#cost-and-privacy) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) for community nodes and enter `n8n-nodes-billhorse`.

## Credentials

1. Create a free account at [console.billhorse.com](https://console.billhorse.com). No credit card required.
2. Create an API key there. A test key (`bh_test_…`) has 100 free invoices per month and does not use up your plan.
3. In n8n, create a credential of the type **Billhorse API** and paste the key.

Only change the **Base URL** if you host Billhorse yourself.

## Operations

| Operation | Input | Output | Counts as |
|---|---|---|---|
| **Validate** | File | Report: `valid` and `findings` with rule, severity and message | free |
| **Parse** | File | `invoice` as JSON, with the same shape for every format, and `report` | 1 invoice |
| **Convert** | File | File in the new format. `omitted` lists content the format has no field for | 1 invoice |
| **Generate** | JSON | File in the chosen format | 1 invoice |

Files are XML or ZUGFeRD / Factur-X PDFs up to 10 MB and come from a binary field, `data` by default. This is where nodes such as Gmail, HTTP Request or Read/Write Files from Disk put them.

- **An invalid invoice does not stop the workflow.** Use an IF node on `{{ $json.valid }}`. Every rule is explained at `https://billhorse.com/en/rules/<id>/`, for example [BR-DE-15](https://billhorse.com/en/rules/br-de-15/).
- **Generate and Convert do not check the result.** Add a Validate step before you send the invoice, it is free.
- **Generate** expects the fields of `InvoiceModel` in the [API reference](https://billhorse.com/docs/api/). [invoice.json](test/invoice.json) is a complete example.
- **Options** contain the language of the messages, what the recipient expects, and the values national formats need, such as the Regime Fiscale for FatturaPA.
- **Retry on Fail:** set the option **Idempotency Key** to a value such as `{{ $execution.id }}-{{ $itemIndex }}`, and a repeated call is not counted again. If the node runs several times in a loop, add `{{ $runIndex }}`.
- **AI agents** can use the node as a tool, but n8n does not hand files to tools. It is meant for normal workflows.

## Example workflows

**Check incoming invoices:** Gmail Trigger (download attachments) → Billhorse: Validate (Input Binary Field `attachment_0`) → IF `{{ $json.valid }}` → file it, or answer the sender with the findings.

**Book invoices automatically:** file → Billhorse: Parse → `{{ $json.invoice.number }}`, `{{ $json.invoice.seller.name }}` and `{{ $json.invoice.totals.grandTotal }}` into your accounting or a spreadsheet.

**Send e-invoices:** data from your shop or CRM → Edit Fields → Billhorse: Generate (XRechnung 3.0) → Billhorse: Validate → e-mail with the file.

[example-workflow.json](example-workflow.json) generates an invoice and validates it. Copy its content and paste it into the n8n editor.

## Cost and privacy

Validating is free. See the [plans](https://billhorse.com/en/pricing/) for how many invoices are included in the others.

Billhorse processes invoices in memory only and neither stores nor logs them. See [privacy and hosting](https://billhorse.com/en/trust/). n8n itself may keep the data of executions, depending on your settings.

## Compatibility

Tested with n8n 2.50.

## Resources

- [Billhorse documentation](https://billhorse.com/docs/)
- [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/installation/)
- [Billhorse for JavaScript and TypeScript](https://github.com/Billhorse/billhorse-js) and the [GitHub Action](https://github.com/Billhorse/validate-e-invoices)

Questions or problems? Open an [issue](https://github.com/Billhorse/n8n-nodes-billhorse/issues) or write to [hello@billhorse.com](mailto:hello@billhorse.com). Please do not attach real invoices.

## Development

```bash
npm install
npm run lint
npm test       # build and tests, without network access
npm run dev    # n8n with this node at http://localhost:5678
```

A release: `npm version minor -m "chore: Release %s"`, then `git push --follow-tags`. GitHub Actions publishes the tag to npm.

## License

[MIT](LICENSE.md). It covers this node. The API is a separate service with its own [terms](https://billhorse.com/en/terms/).
