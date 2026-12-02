import { type DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { SSMClient } from '@aws-sdk/client-ssm'
import { getDeviceState } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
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

		const maybeState = await getDeviceState(api)(device.id)

		console.log(
			table([
				[
					'Fingerprint',
					'Device ID',
					'Model',
					'nRF Cloud',
					'Connected',
					'Project',
				],
				[
					chalk.green(device.fingerprint),
					chalk.blue(device.id),
					chalk.magenta(device.model),
					'result' in maybeState ? chalk.green('✅') : chalk.red('⚠️'),
					'result' in maybeState &&
					maybeState.result.reported?.connection?.status === 'connected'
						? chalk.green('Yes')
						: chalk.red('No'),
					`${chalk.cyanBright(api.projectSlug)} ${chalk.cyan.dim(
						api.organizationSlug,
					)}`,
				],
			]),
		)
	},
	help: 'Show a device',
})
