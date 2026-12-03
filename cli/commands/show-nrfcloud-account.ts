import type { SSMClient } from '@aws-sdk/client-ssm'
import { listDevices } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import chalk from 'chalk'
import { table } from 'table'
import {
	getNRFCloudAPIConfig,
	getNRFCloudLegacyAPIConfig,
} from '../../lambda/nrfcloud/getNRFCloudAPIConfig.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

const mask = (s: string) => `${s.slice(0, 8)}***`

export const showNRFCloudAccount = ({
	ssm,
	stackName,
}: {
	ssm: SSMClient
	stackName: string
}): CommandDefinition => ({
	command: 'show-nrfcloud-account',
	action: async () => {
		const { api, location } = await getNRFCloudAPIConfig({ ssm, stackName })()

		// Verify the Organization Auth Token
		const maybeDevices = await listDevices(api)({ perPage: 1 })
		if ('error' in maybeDevices) {
			console.error(chalk.red('⚠️'), '', chalk.red(maybeDevices.error.message))
			process.exit(1)
		}

		const rows = [
			[
				'Organization',
				'Project',
				'API endpoint',
				'Location API endpoint',
				'Organization Auth Token',
			],
			[
				chalk.cyan(api.organizationSlug),
				chalk.cyan(api.projectSlug),
				chalk.magenta(api.endpoint.toString()),
				chalk.magenta(location.endpoint.toString()),
				chalk.magenta(mask(api.organizationAuthToken)),
			],
		]
		console.log(table(rows))

		// Legacy API key, used for FOTA only (see https://github.com/hello-nrfcloud/backend/issues/1914)
		try {
			const { apiKey, apiEndpoint } = await getNRFCloudLegacyAPIConfig({
				ssm,
				stackName,
			})()
			console.log(
				table([
					['Legacy API endpoint (FOTA)', 'API key'],
					[chalk.magenta(apiEndpoint.toString()), chalk.magenta(mask(apiKey))],
				]),
			)
		} catch {
			console.warn(
				chalk.yellow('⚠️'),
				chalk.yellow('No legacy API key configured, FOTA will not work.'),
			)
		}
	},
	help: 'Show information about the associated nRF Cloud project',
})
