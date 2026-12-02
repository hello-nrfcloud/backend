import type { SSMClient } from '@aws-sdk/client-ssm'
import chalk from 'chalk'
import { randomBytes } from 'node:crypto'
import {
	deleteMessageRoutingSetting,
	setMessageRoutingSetting,
	type Settings,
} from '../../settings/messageRouting.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

export const configureMessageRoutingCommand = ({
	ssm,
	stackName,
}: {
	ssm: SSMClient
	stackName: string
}): CommandDefinition => ({
	command: 'configure-message-routing <property> [value]',
	options: [
		{
			flags: '-X, --deleteParameter',
			description: 'Deletes the parameter.',
		},
	],
	action: async (
		property: string,
		value: string | undefined,
		{ deleteParameter },
	) => {
		if (!['token', 'secret'].includes(property)) {
			throw new Error(`Unknown property ${property}! Use token or secret.`)
		}
		if (deleteParameter !== undefined) {
			const { name } = await deleteMessageRoutingSetting({
				ssm,
				stackName,
			})(property as keyof Settings)
			console.log()
			console.log(
				chalk.green('Deleted the parameters from'),
				chalk.blueBright(name),
			)
			return
		}

		const v = value ?? randomBytes(32).toString('hex')

		const { name } = await setMessageRoutingSetting({
			ssm,
			stackName,
		})(property as keyof Settings, v)

		console.log()
		console.log(
			chalk.green('Updated the configuration'),
			chalk.blueBright(name),
			chalk.green('to'),
			chalk.yellow(v),
		)
	},
	help: 'Configure the token and secret of the nRF Cloud Message Routing destination. If value is not provided, a random value is generated.',
})
