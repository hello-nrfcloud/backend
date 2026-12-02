import type { SSMClient } from '@aws-sdk/client-ssm'
import {
	createAccountDevice,
	deleteAccountDevice,
	getAccountInfo,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import {
	getAccountDeviceSettings,
	getLegacyAPISettings,
	putAccountDeviceSettings,
	type AccountDeviceSettings,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/settings'
import chalk from 'chalk'
import { NRF_CLOUD_ACCOUNT } from '../../settings/account.ts'
import { putMQTTSettings } from '../../settings/nrfCloud.ts'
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
		// The account device uses the legacy API key, see https://github.com/hello-nrfcloud/backend/issues/1410
		const { apiKey, apiEndpoint: effectiveEndpoint } =
			await getLegacyAPISettings({
				ssm,
				stackName,
				account: NRF_CLOUD_ACCOUNT,
			})()

		let accountDeviceSettings: AccountDeviceSettings | undefined = undefined
		try {
			accountDeviceSettings = await getAccountDeviceSettings({
				ssm,
				stackName,
				account: NRF_CLOUD_ACCOUNT,
			})()
			console.log(chalk.white('Account device'))
			console.log(
				chalk.yellow(`accountDeviceClientId:`),
				chalk.blue(accountDeviceSettings.accountDeviceClientId),
			)
			console.log()
		} catch {
			console.log(chalk.magenta(`Account device not configured.`))
		}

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

		if (accountDeviceSettings === undefined || reset === true) {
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

			await putAccountDeviceSettings({
				ssm,
				stackName,
				account: NRF_CLOUD_ACCOUNT,
			})({
				accountDeviceClientCert: clientCert,
				accountDevicePrivateKey: privateKey,
				accountDeviceClientId: `account-${accountInfo.team.tenantId}`,
			})
		}

		await putMQTTSettings({ ssm, stackName })({
			mqttEndpoint: accountInfo.mqttEndpoint,
			mqttTopicPrefix: accountInfo.mqttTopicPrefix,
		})
	}
