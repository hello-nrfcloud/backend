import type { SSMClient } from '@aws-sdk/client-ssm'
import { get } from '@bifravst/aws-ssm-settings-helpers'
import {
	createAccountDevice,
	deleteAccountDevice,
	getAccountInfo,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import {
	defaultApiEndpoint,
	getSettings as getNRFCloudSettings,
	NRFCLOUD_ACCOUNT_SCOPE,
	nrfCloudAccount,
	putSettings as putNRFCloudSettings,
	type Settings,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/settings'
import chalk from 'chalk'
import { NRF_CLOUD_ACCOUNT } from '../../settings/account.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

export const initializeNRFCloudAccountCommand = ({
	ssm,
	iotEndpoint,
	stackName,
}: {
	iotEndpoint: string
	ssm: SSMClient
	stackName: string
}): CommandDefinition => ({
	command: 'initialize-nrfcloud-account',
	options: [
		{
			flags: '-r, --reset',
			description: `Regenerate all credentials. This will regenerate your nRF Cloud account device certificates`,
		},
	],
	action: async ({ reset }) => {
		await initializeAccount({
			iotEndpoint,
			ssm,
			stackName,
		})(reset)
	},
	help: 'Initialize certificates used in MQTT bridge',
})

const initializeAccount =
	({
		ssm,
		stackName,
		iotEndpoint,
	}: {
		ssm: SSMClient
		stackName: string
		iotEndpoint: string
	}) =>
	async (reset = false): Promise<void> => {
		const settingsReader = get(ssm)({
			stackName,
			scope: NRFCLOUD_ACCOUNT_SCOPE,
			context: nrfCloudAccount(NRF_CLOUD_ACCOUNT),
		})

		const { apiKey, apiEndpoint } = await settingsReader()
		if (apiKey === undefined)
			throw new Error(`nRF Cloud API key not configured.`)

		let settingsWithAccountDevice: Settings | undefined = undefined
		try {
			settingsWithAccountDevice = await getNRFCloudSettings({
				ssm,
				stackName,
				account: NRF_CLOUD_ACCOUNT,
			})()
			console.log(chalk.white('Stack settings'))
			Object.entries(settingsWithAccountDevice).forEach(([k, v]) =>
				console.log(chalk.yellow(`${k}:`), chalk.blue(v)),
			)
			console.log()
		} catch {
			console.log(chalk.magenta(`Stack not configured.`))
		}

		const effectiveEndpoint =
			apiEndpoint === undefined ? defaultApiEndpoint : new URL(apiEndpoint)

		const maybeAccountInfo = await getAccountInfo({
			endpoint: effectiveEndpoint,
			apiKey,
		})
		if ('error' in maybeAccountInfo) {
			console.error(
				chalk.red('⚠️'),
				'',
				chalk.red(maybeAccountInfo.error.message),
			)
			process.exit(1)
		}

		const accountInfo = maybeAccountInfo.result

		console.log(chalk.yellow('AWS IoT endpoint:'), chalk.blue(iotEndpoint))
		console.log()

		console.log(chalk.white('nRF Cloud account info:'))
		Object.entries(accountInfo).forEach(([k, v]) =>
			console.log(chalk.yellow(`${k}:`), chalk.blue(v)),
		)
		console.log()

		if (reset === true) {
			console.debug(chalk.magenta(`Deleting account device ...`))
			await deleteAccountDevice({ apiKey, endpoint: effectiveEndpoint })
			console.log(chalk.green(`Account device deleted.`))
		}

		if (settingsWithAccountDevice === undefined || reset === true) {
			console.debug(
				chalk.magenta(`Generating new account device credentials ...`),
			)
			const { clientCert, privateKey } = await createAccountDevice({
				apiKey,
				endpoint: effectiveEndpoint,
			})
			if (privateKey === undefined) {
				console.error(chalk.red('⚠️'), chalk.red('Account device exists'))
				throw new Error(
					`Account device exists in account ${accountInfo.team.tenantId}`,
				)
			}
			console.log(chalk.green(`Account device created.`))

			await putNRFCloudSettings({ ssm, stackName, account: NRF_CLOUD_ACCOUNT })(
				{
					accountDeviceClientCert: clientCert,
					accountDevicePrivateKey: privateKey,
					accountDeviceClientId: `account-${accountInfo.team.tenantId}`,
					mqttEndpoint: accountInfo.mqttEndpoint,
					mqttTopicPrefix: accountInfo.mqttTopicPrefix,
				},
			)
		}
	}
