import { CloudFormationClient } from '@aws-sdk/client-cloudformation'
import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { IoTClient } from '@aws-sdk/client-iot'
import { LambdaClient } from '@aws-sdk/client-lambda'
import { SSMClient } from '@aws-sdk/client-ssm'
import { STSClient } from '@aws-sdk/client-sts'
import { stackOutput } from '@bifravst/cloudformation-helpers'
import chalk from 'chalk'
import { program } from 'commander'
import { env } from '../aws/env.ts'
import type { StackOutputs } from '../cdk/BackendStack.ts'
import { STACK_NAME } from '../cdk/stackConfig.ts'
import psjon from '../package.json' with { type: 'json' }
import type { CommandDefinition } from './commands/CommandDefinition.ts'
import { configureFeedbackCommand } from './commands/configure-feedback.ts'
import { configureMapCommand } from './commands/configure-map.ts'
import { configureMemfaultCommand } from './commands/configure-memfault.ts'
import { configureMessageRoutingCommand } from './commands/configure-message-routing.ts'
import { configureRFCloudAccountCommand } from './commands/configure-nrfcloud-account.ts'
import { createFakeNrfCloudAccount } from './commands/create-fake-nrfcloud-account.ts'
import { createFakeNrfCloudHealthCheckDevice } from './commands/create-fake-nrfcloud-health-check-device.ts'
import { createHealthCheckDevice } from './commands/create-health-check-device.ts'
import { getNRFCloudBulkOpsStatus } from './commands/get-nrfcloud-bulkops-status.ts'
import { importDeviceCommand } from './commands/import-device.ts'
import { importDevicesCommand } from './commands/import-devices.ts'
import { importUnsupportedDevice } from './commands/import-unsupported-device.ts'
import { listDevicesCommand } from './commands/list-devices.ts'
import { logsCommand } from './commands/logs.ts'
import { registerDeviceCommand } from './commands/register-device.ts'
import { showDeviceCommand } from './commands/show-device.ts'
import { showFingerprintCommand } from './commands/show-fingerprint.ts'
import { showNRFCloudAccount } from './commands/show-nrfcloud-account.ts'
import { updateLambda } from './commands/update-lambda.ts'

const ssm = new SSMClient({})
const iot = new IoTClient({})
const db = new DynamoDBClient({})
const cf = new CloudFormationClient({})
const lambda = new LambdaClient({})
const logs = new CloudWatchLogsClient({})
const sts = new STSClient({})

const accountEnv = await env({ sts })

const die = (err: Error, origin: any) => {
	console.error(`An unhandled exception occurred!`)
	console.error(`Exception origin: ${JSON.stringify(origin)}`)
	console.error(err)
	process.exit(1)
}

process.on('uncaughtException', die)
process.on('unhandledRejection', die)

console.error('')

const CLI = async ({ isCI }: { isCI: boolean }) => {
	program.name('./cli.sh')
	program.description(
		`hello.nrfcloud.com backend ${psjon.version} Command Line Interface`,
	)
	program.version(psjon.version)

	const commands: CommandDefinition[] = [
		configureRFCloudAccountCommand({ ssm }),
		logsCommand({ stackName: STACK_NAME, cf, logs }),
		configureFeedbackCommand({ ssm, stackName: STACK_NAME }),
		configureMemfaultCommand({ ssm, stackName: STACK_NAME }),
		configureMessageRoutingCommand({ ssm, stackName: STACK_NAME }),
		configureMapCommand({ ssm, stackName: STACK_NAME }),
		updateLambda({
			stackName: STACK_NAME,
			cf,
			lambda,
		}),
	]

	if (isCI) {
		console.error('Running on CI...')
		commands.push(
			createFakeNrfCloudAccount({
				iot,
				ssm,
			}),
			createFakeNrfCloudHealthCheckDevice({
				iot,
				ssm,
			}),
		)
	} else {
		commands.push(
			createHealthCheckDevice({
				ssm,
				stackName: STACK_NAME,
				env: accountEnv,
			}),
		)
		try {
			const outputs = await stackOutput(cf)<StackOutputs>(STACK_NAME)
			commands.push(
				showDeviceCommand({
					ssm,
					stackName: STACK_NAME,
					db,
					devicesTableName: outputs.devicesTableName,
					devicesIndexName: outputs.devicesTableFingerprintIndexName,
				}),
				registerDeviceCommand({
					db,
					devicesTableName: outputs.devicesTableName,
				}),
				importDevicesCommand({
					db,
					devicesTableName: outputs.devicesTableName,
					ssm,
					stackName: STACK_NAME,
				}),
				importDeviceCommand({
					db,
					devicesTableName: outputs.devicesTableName,
					devicesTableFingerprintIndexName:
						outputs.devicesTableFingerprintIndexName,
					ssm,
					stackName: STACK_NAME,
				}),
				showFingerprintCommand({
					db,
					devicesTableName: outputs.devicesTableName,
				}),
				showNRFCloudAccount({
					ssm,
					stackName: STACK_NAME,
				}),
				getNRFCloudBulkOpsStatus({
					ssm,
					stackName: STACK_NAME,
				}),
				importUnsupportedDevice({
					db,
					devicesTableName: outputs.devicesTableName,
				}),
				listDevicesCommand({
					ssm,
					stackName: STACK_NAME,
					db,
					lastSeenTableName: outputs.lastSeenTableName,
				}),
			)
		} catch (error) {
			console.warn(chalk.yellow('⚠️'), chalk.yellow((error as Error).message))
		}
	}

	let ran = false
	commands.forEach(({ command, action, help, options }) => {
		const cmd = program.command(command)
		cmd
			.action(async (...args) => {
				try {
					ran = true
					await action(...args)
				} catch (error) {
					console.error(
						chalk.red.inverse(' ERROR '),
						chalk.red(`${command} failed!`),
					)
					console.error(chalk.red.inverse(' ERROR '), chalk.red(error))
					process.exit(1)
				}
			})
			.on('--help', () => {
				console.log('')
				console.log(chalk.yellow(help))
				console.log('')
			})
		if (options) {
			options.forEach(({ flags, description, defaultValue }) =>
				cmd.option(flags, description, defaultValue),
			)
		}
	})

	program.parse(process.argv)

	if (!ran) {
		program.outputHelp()
		throw new Error('No command selected!')
	}
}

CLI({
	isCI: process.env.CI === '1',
}).catch((err) => {
	console.error(chalk.red(err))
	process.exit(1)
})
