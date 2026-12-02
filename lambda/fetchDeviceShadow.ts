import { MetricUnit } from '@aws-lambda-powertools/metrics'
import { logMetrics } from '@aws-lambda-powertools/metrics/middleware'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
	GetThingShadowCommand,
	IoTDataPlaneClient,
	UpdateThingShadowCommand,
} from '@aws-sdk/client-iot-data-plane'
import { SSMClient } from '@aws-sdk/client-ssm'
import { fromEnv } from '@bifravst/from-env'
import { logger } from '@hello.nrfcloud.com/lambda-helpers/logger'
import { metricsForComponent } from '@hello.nrfcloud.com/lambda-helpers/metrics'
import { requestLogger } from '@hello.nrfcloud.com/lambda-helpers/requestLogger'
import {
	getDeviceState,
	type DeviceStateType,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import { validate, validators } from '@hello.nrfcloud.com/proto-map/lwm2m'
import {
	objectsToShadow,
	type LwM2MShadow,
} from '@hello.nrfcloud.com/proto-map/lwm2m/aws'
import middy from '@middy/core'
import type { Context } from 'aws-lambda'
import { uniqBy } from 'lodash-es'
import pLimit from 'p-limit'
import { shadowDiff } from '../historicalData/shadowDiff.ts'
import { nrfCloudShadowToObjects } from '../nrfCloud/nrfCloudShadowToObjects.ts'
import { getSettings as getHealthCheckSettings } from '../settings/health-check/device.ts'
import { loggingFetch } from '../util/loggingFetch.ts'
import {
	connectionsRepository,
	type WebsocketDeviceConnectionShadowInfo,
} from '../websocket/connectionsRepository.ts'
import { createDeviceUpdateChecker } from '../websocket/deviceShadowUpdateChecker.ts'
import { createLock } from '../websocket/lock.ts'
import { getNRFCloudAPIConfig } from './nrfcloud/getNRFCloudAPIConfig.ts'

const { track, metrics } = metricsForComponent('shadowFetcher')

const { websocketDeviceConnectionsTableName, lockTableName, stackName } =
	fromEnv({
		stackName: 'STACK_NAME',
		websocketDeviceConnectionsTableName: 'WEBSOCKET_CONNECTIONS_TABLE_NAME',
		lockTableName: 'LOCK_TABLE_NAME',
	})(process.env)

const limit = pLimit(10)
// Do not start fetching a device state when less time than this is left
const minRemainingTimeMs = 10 * 1000
const db = new DynamoDBClient({})
const log = logger('fetchDeviceShadow')

const lockName = 'fetch-shadow'
const lockTTLSeconds = 5
const lock = createLock(db, lockTableName)

const connectionsRepo = connectionsRepository(
	db,
	websocketDeviceConnectionsTableName,
)

const ssm = new SSMClient({})
const iot = new IoTDataPlaneClient({})

const { api } = await getNRFCloudAPIConfig({
	ssm,
	stackName,
})()

const getState = getDeviceState(api, loggingFetch({ track, log }))

const healthCheckClientId = (await getHealthCheckSettings({ ssm, stackName }))
	?.healthCheckClientId

const validateLwM2MObjectInstance = validate(validators)

const processDeviceState = async ({
	deviceId,
	state,
	connections,
	executionTime,
}: {
	deviceId: string
	state: DeviceStateType
	connections: WebsocketDeviceConnectionShadowInfo[]
	executionTime: Date
}): Promise<void> => {
	// In case multiple web sockets per device
	for (const d of connections) {
		log.info(`Checking shadow version`, {
			deviceId: d.deviceId,
			deviceVersion: d.version,
			model: d.model,
			shadowVersion: state.version,
			isChanged: d.version !== state.version,
		})

		track(
			'shadowVersionDelta',
			MetricUnit.Count,
			state.version - (d.version ?? 0),
		)

		const isUpdated = await connectionsRepo.updateDeviceVersion(
			d.connectionId,
			state.version,
			executionTime,
		)

		if (!isUpdated) {
			track('shadowStale', MetricUnit.Count, 1)
			continue
		}

		track('shadowUpdated', MetricUnit.Count, 1)

		log.info(
			`Storing device shadow of ${d.deviceId} (v.${
				d?.version ?? 0
			}) with shadow data version ${state.version}`,
		)

		log.debug('deviceState', { deviceId, state })

		// Convert parts written by the nRF Cloud library in the firmware to LwM2M objects
		const lwm2mObjects = nrfCloudShadowToObjects({
			reported: state.reported,
			metadata: state.metadata,
		})
		log.debug('nrfCloudShadow', lwm2mObjects)
		const nrfCloudShadow = lwm2mObjects.filter((o) => {
			const maybeValid = validateLwM2MObjectInstance(o)
			if ('error' in maybeValid) {
				log.error('Invalid LwM2M object', o)
				log.error('shadow2lwm2m:error', maybeValid.error.message)
				track('shadow2lwm2m:error', MetricUnit.Count, 1)
				return false
			}

			return true
		})

		track('shadow2lwm2m:success', MetricUnit.Count, nrfCloudShadow.length)
		track(
			'shadow2lwm2m:error',
			MetricUnit.Count,
			lwm2mObjects.length - nrfCloudShadow.length,
		)

		// The device configuration is written directly as LwM2M objects to the `lwm2m` subsection of the nRF Cloud device shadow document
		const desiredConfig = state.desired?.lwm2m ?? {}
		const reportedConfig = state.reported?.lwm2m ?? {}

		const update: {
			reported?: LwM2MShadow
			desired?: LwM2MShadow
		} = {
			desired: desiredConfig,
			reported: { ...reportedConfig, ...objectsToShadow(nrfCloudShadow) },
		}

		log.debug('update', update)

		let diff = update

		// Compare with the current device state
		let currentShadow:
			| {
					reported?: LwM2MShadow
					desired?: LwM2MShadow
			  }
			| undefined = undefined
		try {
			const { payload } = await iot.send(
				new GetThingShadowCommand({
					thingName: d.deviceId,
					shadowName: 'lwm2m',
				}),
			)
			const lwm2mShadow =
				payload !== undefined
					? JSON.parse(new TextDecoder('utf-8').decode(payload))
					: { state: { desired: {}, reported: {} } }

			currentShadow = lwm2mShadow.state
		} catch {
			log.debug(`No existing shadow for ${d.deviceId}.`)
		}

		if (currentShadow !== undefined) {
			log.debug('currentShadow', currentShadow)
			diff = shadowDiff(currentShadow, update)
			log.debug('diff', diff)
		}

		if (Object.keys(diff).length === 0) {
			console.debug(`No diff for ${d.deviceId}.`)
		} else {
			await iot.send(
				new UpdateThingShadowCommand({
					thingName: d.deviceId,
					shadowName: 'lwm2m',
					payload: JSON.stringify({
						state: diff,
					}),
				}),
			)
		}
	}
}

const h = async (
	_: unknown,
	context: Pick<Context, 'getRemainingTimeInMillis'>,
): Promise<void> => {
	try {
		const lockAcquired = await lock.acquiredLock(lockName, lockTTLSeconds)
		if (lockAcquired === false) {
			track('locked', MetricUnit.Count, 1)
			log.info(`Other process is still running, then ignore`)
			return
		}

		const executionTime = new Date()

		const connections = await connectionsRepo.getAll()
		log.info(`Found ${connections.length} active connections`)
		track('connections', MetricUnit.Count, connections.length)

		if (connections.length === 0) return

		// Filter based on the configuration
		const deviceShadowUpdateChecker = createDeviceUpdateChecker(executionTime)
		const devicesToCheckShadowUpdate = connections.filter((connection) => {
			// The health check device does not publish a valid shadow, so do not fetch it
			if (connection.deviceId === healthCheckClientId) {
				console.debug(
					`Ignoring shadow request for health check device`,
					connection.deviceId,
				)
				return false
			}

			return deviceShadowUpdateChecker({
				model: connection.model,
				updatedAt: new Date(
					connection.updatedAt ?? executionTime.getTime() - 60 * 60 * 1000,
				),
				count: connection.count ?? 0,
			})
		})
		log.info(`Found ${devicesToCheckShadowUpdate.length} devices to get shadow`)
		log.debug(JSON.stringify(devicesToCheckShadowUpdate))
		if (devicesToCheckShadowUpdate.length === 0) return

		const deviceConnectionsMap = connections.reduce(
			(map, connection) => ({
				...map,
				[connection.deviceId]: [
					...(map[connection.deviceId] ?? []),
					connection,
				],
			}),
			{} as Record<string, WebsocketDeviceConnectionShadowInfo[]>,
		)

		let skipped = 0
		await Promise.all(
			uniqBy(devicesToCheckShadowUpdate, (device) => device.deviceId).map(
				async ({ deviceId }) =>
					limit(async () => {
						// Leave the remaining devices to the next run instead of timing out
						if (context.getRemainingTimeInMillis() < minRemainingTimeMs) {
							skipped++
							return
						}
						try {
							const start = Date.now()
							const res = await getState(deviceId)
							track(
								'apiResponseTime',
								MetricUnit.Milliseconds,
								Date.now() - start,
							)
							if ('error' in res) {
								track('error', MetricUnit.Count, 1)
								log.error(`Fetching shadow error`, {
									deviceId,
									error: res.error.message,
								})
								return
							}
							// Store the state right away, so a timeout does not lose it
							await processDeviceState({
								deviceId,
								state: res.result,
								connections: deviceConnectionsMap[deviceId] ?? [],
								executionTime,
							})
						} catch (error) {
							track('error', MetricUnit.Count, 1)
							log.error(`Processing shadow error`, {
								deviceId,
								error: (error as Error).message,
							})
						}
					}),
			),
		)
		if (skipped > 0) {
			track('skippedTimeBudget', MetricUnit.Count, skipped)
			log.warn(`Skipped ${skipped} devices because the time budget was used up`)
		}
	} catch (error) {
		log.error(`fetch device shadow error`, { error: (error as Error).message })
		track('error', MetricUnit.Count, 1)
	} finally {
		await lock.releaseLock(lockName)
	}
}

export const handler = middy()
	.use(requestLogger())
	.use(logMetrics(metrics))
	.handler(h)
