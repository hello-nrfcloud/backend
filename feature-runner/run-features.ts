import { CloudFormationClient } from '@aws-sdk/client-cloudformation'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { IoTDataPlaneClient } from '@aws-sdk/client-iot-data-plane'
import { SSMClient } from '@aws-sdk/client-ssm'
import { runFolder } from '@bifravst/bdd-markdown'
import { stackOutput } from '@bifravst/cloudformation-helpers'
import { fromEnv } from '@bifravst/from-env'
import { randomWords } from '@bifravst/random-words'
import { steps as httpApiMockSteps } from '@hello.nrfcloud.com/bdd-markdown-steps/httpApiMock'
import { steps as mocknRFCloudSteps } from '@hello.nrfcloud.com/bdd-markdown-steps/mocknRFCloud'
import {
	email,
	IMEI,
	steps as randomSteps,
	UUIDv4,
} from '@hello.nrfcloud.com/bdd-markdown-steps/random'
import { steps as RESTSteps } from '@hello.nrfcloud.com/bdd-markdown-steps/REST'
import { steps as storageSteps } from '@hello.nrfcloud.com/bdd-markdown-steps/storage'
import {
	getAccountDeviceSettings,
	getProjectAPISettings,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/settings'
import chalk from 'chalk'
import path from 'node:path'
import type { StackOutputs as BackendStackOutputs } from '../cdk/BackendStack.ts'
import { STACK_NAME } from '../cdk/stackConfig.ts'
import { NRF_CLOUD_ACCOUNT } from '../settings/account.ts'
import { getDeviceConnectionSettings } from '../settings/nrfCloud.ts'
import { steps as CoAPDeviceSteps } from './steps/device/CoAP.ts'
import { steps as MQTTDeviceSteps } from './steps/device/MQTT.ts'
import { steps as deviceRegistrySteps } from './steps/device/registry.ts'
import { steps as jwtSteps } from './steps/jwt.ts'
import { steps as userSteps } from './steps/user.ts'
import { websocketStepRunners } from './steps/websocket.ts'

const { responsesTableName, requestsTableName, httpApiMockURL } = fromEnv({
	responsesTableName: 'HTTP_API_MOCK_RESPONSES_TABLE_NAME',
	requestsTableName: 'HTTP_API_MOCK_REQUESTS_TABLE_NAME',
	httpApiMockURL: 'HTTP_API_MOCK_API_URL',
})(process.env)

const ssm = new SSMClient({})
const iotData = new IoTDataPlaneClient({})
const db = new DynamoDBClient({})

/**
 * This file configures the BDD Feature runner
 * by loading the configuration for the test resources
 * (like AWS services) and providing the required
 * step runners and reporters.
 */

const backendConfig = await stackOutput(
	new CloudFormationClient({}),
)<BackendStackOutputs>(STACK_NAME)

const { organizationSlug, projectSlug } = await getProjectAPISettings({
	ssm,
	stackName: STACK_NAME,
	account: NRF_CLOUD_ACCOUNT,
})()

const nRFCloudSettings = {
	...(await getDeviceConnectionSettings({
		ssm,
		stackName: STACK_NAME,
	})),
	...(await getAccountDeviceSettings({
		ssm,
		stackName: STACK_NAME,
		account: NRF_CLOUD_ACCOUNT,
	})()),
}

const print = (arg: unknown) =>
	typeof arg === 'object' ? JSON.stringify(arg) : arg
const start = Date.now()
const ts = () => {
	const diff = Date.now() - start
	return chalk.gray(`[${(diff / 1000).toFixed(3).padStart(8, ' ')}]`)
}

const runner = await runFolder({
	folder: path.join(process.cwd(), 'features'),
	name: 'hello.nrfcloud.com backend',
	logObserver: {
		onDebug: (info, ...args) =>
			console.error(
				ts(),
				chalk.magenta.dim(info.step.keyword),
				chalk.magenta(info.step.title),
				...args.map((arg) => chalk.cyan(print(arg))),
			),
		onError: (info, ...args) =>
			console.error(
				ts(),
				chalk.magenta.dim(info.step.keyword),
				chalk.magenta(info.step.title),
				...args.map((arg) => chalk.cyan(print(arg))),
			),
		onInfo: (info, ...args) =>
			console.error(
				ts(),
				chalk.magenta.dim(info.step.keyword),
				chalk.magenta(info.step.title),
				...args.map((arg) => chalk.cyan(print(arg))),
			),
		onProgress: (info, ...args) =>
			console.error(
				ts(),
				chalk.magenta.dim(info.step.keyword),
				chalk.magenta(info.step.title),
				...args.map((arg) => chalk.cyan(print(arg))),
			),
	},
})

const cleaners: (() => Promise<void>)[] = []

const { steps: webSocketSteps, cleanup: websocketCleanup } =
	websocketStepRunners({
		websocketUri: backendConfig.webSocketURI,
	})
cleaners.push(websocketCleanup)

runner
	.addStepRunners(...webSocketSteps)
	.addStepRunners(
		...deviceRegistrySteps(db, {
			devicesTableFingerprintIndexName:
				backendConfig.devicesTableFingerprintIndexName,
			devicesTable: backendConfig.devicesTableName,
		}),
	)
	.addStepRunners(...CoAPDeviceSteps({ iotData }))
	.addStepRunners(...MQTTDeviceSteps({ nRFCloudSettings }))
	.addStepRunners(
		...mocknRFCloudSteps({
			db,
			ssm,
			stackName: STACK_NAME,
			responsesTableName,
			requestsTableName,
			prefix: 'api.nrfcloud.com',
		}),
	)
	.addStepRunners(...storageSteps)
	.addStepRunners(...userSteps)
	.addStepRunners(...RESTSteps)
	.addStepRunners(
		...httpApiMockSteps({
			db,
			requestsTableName,
			responsesTableName,
			httpMockApiURL: new URL(httpApiMockURL),
		}),
	)
	.addStepRunners(
		...randomSteps({
			UUIDv4,
			email,
			IMEI,
			cellId: () =>
				(10000000 + Math.floor(Math.random() * 100000000)).toString(),
			[`map public device id`]: () => randomWords({ numWords: 3 }).join('-'),
		}),
	)
	.addStepRunners(...jwtSteps)

const res = await runner.run({
	APIURL: backendConfig.APIURL.toString().replace(/\/+$/, ''),
	feedbackWebhookURL: new URL(
		'./webhook.office.com/',
		httpApiMockURL,
	).toString(),
	memfaultApiEndpoint: new URL('./api.memfault.com/', httpApiMockURL)
		.toString()
		.replace(/\/+$/, ''),
	mapAPIURL: new URL('./api.nordicsemi.world/', httpApiMockURL)
		.toString()
		.replace(/\/+$/, ''),
	VERSION: process.env.VERSION ?? '0.0.0-development',
	// Path of the project-scoped nRF Cloud API, below `/v1/`
	nRFCloudProject: `organizations/${organizationSlug}/projects/${projectSlug}`,
})

await Promise.all(cleaners.map(async (fn) => fn()))

console.error(`Writing to stdout ...`)
process.stdout.write(JSON.stringify(res, null, 2), () => {
	console.error(`Done`, res.ok ? chalk.green('OK') : chalk.red('ERROR'))
})
