import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { EventBridge } from '@aws-sdk/client-eventbridge'
import { IoTDataPlaneClient } from '@aws-sdk/client-iot-data-plane'
import { fromEnv } from '@bifravst/from-env'
import { logger } from '@hello.nrfcloud.com/lambda-helpers/logger'
import { requestLogger } from '@hello.nrfcloud.com/lambda-helpers/requestLogger'
import { Context, type DeviceIdentity } from '@hello.nrfcloud.com/proto/hello'
import middy from '@middy/core'
import type { Static } from '@sinclair/typebox'
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda'
import { UNSUPPORTED_MODEL } from '../devices/registerUnsupportedDevice.ts'
import { lastSeenRepo } from '../lastSeen/lastSeenRepo.ts'
import { getLwM2MShadow } from '../lwm2m/getLwM2MShadow.ts'
import { connectionsRepository } from '../websocket/connectionsRepository.ts'
import type { AuthorizedEvent } from './ws/AuthorizedEvent.ts'
import { sendShadowToConnection } from './ws/sendShadowToConnection.ts'

const { EventBusName, TableName, LastSeenTableName } = fromEnv({
	EventBusName: 'EVENTBUS_NAME',
	TableName: 'WEBSOCKET_CONNECTIONS_TABLE_NAME',
	LastSeenTableName: 'LAST_SEEN_TABLE_NAME',
})(process.env)

const log = logger('connect')
const eventBus = new EventBridge({})
const db = new DynamoDBClient({})
const iotData = new IoTDataPlaneClient({})

const repo = connectionsRepository(db, TableName)
const { getLastSeenOrNull } = lastSeenRepo(db, LastSeenTableName)

const sendShadow = sendShadowToConnection({
	eventBus,
	eventBusName: EventBusName,
	log,
})
const getShadow = getLwM2MShadow(iotData)

export const handler = middy<
	AuthorizedEvent,
	APIGatewayProxyStructuredResultV2
>()
	.use(requestLogger())
	.handler(async (event) => {
		const context = event.requestContext.authorizer
		const { connectionId } = event.requestContext
		log.debug('ws:connect', connectionId)
		const { deviceId, model } = context
		// Unsupported devices have no data in nRF Cloud
		if (model !== UNSUPPORTED_MODEL) {
			await repo.add({
				deviceId,
				model,
				connectionId,
				ttl: Math.round(Date.now() / 1000) + 5 * 60,
			})
		}

		// Mask lastSeen if it is before the hideDataBefore date
		let lastSeen =
			(await getLastSeenOrNull(deviceId))?.toISOString() ?? undefined
		if (
			lastSeen !== undefined &&
			'hideDataBefore' in context &&
			context.hideDataBefore !== undefined
		) {
			const hideDataBefore = new Date(context.hideDataBefore)
			if (hideDataBefore > new Date(lastSeen)) {
				lastSeen = undefined
			}
		}

		const message: Static<typeof DeviceIdentity> = {
			'@context': Context.deviceIdentity.toString(),
			model,
			id: deviceId,
			lastSeen,
		}
		if ('hideDataBefore' in context)
			message.hideDataBefore = context.hideDataBefore

		log.debug('websocket message', { message })
		await eventBus.putEvents({
			Entries: [
				{
					EventBusName,
					Source: 'hello.ws',
					DetailType: Context.deviceIdentity.toString(),
					Detail: JSON.stringify({
						deviceId,
						connectionId,
						message,
					}),
				},
			],
		})

		// Send the LwM2M shadow
		const maybeShadow = await getShadow({
			id: deviceId,
			hideDataBefore:
				'hideDataBefore' in context &&
				typeof context.hideDataBefore === 'string'
					? new Date(context.hideDataBefore)
					: undefined,
		})
		if ('error' in maybeShadow) {
			log.debug('failed to fetch shadow', {
				deviceId,
				error: maybeShadow.error.message,
			})
			// Send empty shadow in case it was hidden
			if ('hideDataBefore' in context) {
				await sendShadow({
					deviceId,
					model,
					shadow: {
						desired: [],
						reported: [],
					},
					connectionId,
				})
			}
		} else {
			log.debug('sending shadow', {
				deviceId,
				connectionId,
			})
			await sendShadow({
				deviceId,
				model,
				shadow: maybeShadow.shadow,
				connectionId,
			})
		}

		return {
			statusCode: 200,
		}
	})
