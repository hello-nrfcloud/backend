import { type DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { SSMClient } from '@aws-sdk/client-ssm'
import { getDevice } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import chalk from 'chalk'
import { table } from 'table'
import { getDeviceByFingerprint } from '../../devices/getDeviceByFingerprint.ts'
import { UNSUPPORTED_MODEL } from '../../devices/registerUnsupportedDevice.ts'
import { getNRFCloudAPIConfig } from '../../lambda/nrfcloud/getNRFCloudAPIConfig.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

export const showDeviceCommand = ({
	ssm,
	db,
	devicesTableName,
	devicesIndexName,
	stackName,
}: {
	ssm: SSMClient
	db: DynamoDBClient
	devicesTableName: string
	devicesIndexName: string
	stackName: string
}): CommandDefinition => ({
	command: 'show-device <fingerprint>',
	action: async (fingerprint) => {
		const maybeDevice = await getDeviceByFingerprint({
			db,
			DevicesTableName: devicesTableName,
			DevicesIndexName: devicesIndexName,
		})(fingerprint)

		if ('error' in maybeDevice) {
			console.error(chalk.red('⚠️'), '', chalk.red(maybeDevice.error.message))
			process.exit(1)
		}

		const { device } = maybeDevice

		if (device.model === UNSUPPORTED_MODEL) {
			console.log(
				table([
					['Fingerprint', 'Device ID', 'Model'],
					[
						chalk.green(device.fingerprint),
						chalk.blue(device.id),
						chalk.magenta(device.model),
					],
				]),
			)
			return
		}

		const { api } = await getNRFCloudAPIConfig({ ssm, stackName })()

		// The device state no longer contains the connection status, use last_seen instead
		const maybeNRFCloudDevice = await getDevice(api)(device.id)
		const lastSeen =
			'result' in maybeNRFCloudDevice &&
			typeof maybeNRFCloudDevice.result.last_seen === 'string'
				? new Date(maybeNRFCloudDevice.result.last_seen)
				: undefined

		console.log(
			table([
				[
					'Fingerprint',
					'Device ID',
					'Model',
					'nRF Cloud',
					'Last seen',
					'Project',
				],
				[
					chalk.green(device.fingerprint),
					chalk.blue(device.id),
					chalk.magenta(device.model),
					'result' in maybeNRFCloudDevice ? chalk.green('✅') : chalk.red('⚠️'),
					lastSeen !== undefined
						? chalk.green(lastSeen.toISOString())
						: chalk.red('-'),
					`${chalk.cyanBright(api.projectSlug)} ${chalk.cyan.dim(
						api.organizationSlug,
					)}`,
				],
			]),
		)
	},
	help: 'Show a device',
})
