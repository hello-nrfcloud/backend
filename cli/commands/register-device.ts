import { type DynamoDBClient } from '@aws-sdk/client-dynamodb'
import chalk from 'chalk'
import { registerDevice } from '../../devices/registerDevice.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

export const registerDeviceCommand = ({
	db,
	devicesTableName,
}: {
	db: DynamoDBClient
	devicesTableName: string
}): CommandDefinition => ({
	command: 'register-device <fingerprint> <deviceId> <model> <hwVersion>',
	action: async (fingerprint, deviceId, model, hwVersion) => {
		const res = await registerDevice({ db, devicesTableName })({
			id: deviceId,
			model,
			fingerprint,
			hwVersion,
		})
		if ('error' in res) {
			throw new Error(`Failed to register device: ${res.error.message}!`)
		}
		console.log(chalk.green('Registered device'), chalk.blue(deviceId))
	},
	help: 'Register a new device',
})
