import type { SSMClient } from '@aws-sdk/client-ssm'
import { getBulkOpsRequest } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import chalk from 'chalk'
import { getNRFCloudAPIConfig } from '../../lambda/nrfcloud/getNRFCloudAPIConfig.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

export const getNRFCloudBulkOpsStatus = ({
	ssm,
	stackName,
}: {
	ssm: SSMClient
	stackName: string
}): CommandDefinition => ({
	command: 'get-nrfcloud-bulkops-status <bulkOpsId>',
	action: async (bulkOpsId) => {
		const { api } = await getNRFCloudAPIConfig({ ssm, stackName })()

		const maybeRequest = await getBulkOpsRequest(api)(bulkOpsId)

		if ('error' in maybeRequest) {
			console.error(maybeRequest.error)
			process.exit(1)
		}

		const { result: request } = maybeRequest

		console.log(chalk.blue(bulkOpsId), chalk.blueBright(request.status))
		console.log(JSON.stringify(request, null, 2))
	},
	help: 'Check the status of a bulk operation',
})
