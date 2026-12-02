import { MetricUnit } from '@aws-lambda-powertools/metrics'
import { logMetrics } from '@aws-lambda-powertools/metrics/middleware'
import {
	IoTDataPlaneClient,
	PayloadFormatIndicator,
	PublishCommand,
} from '@aws-sdk/client-iot-data-plane'
import { SSMClient } from '@aws-sdk/client-ssm'
import { fromEnv } from '@bifravst/from-env'
import { logger } from '@hello.nrfcloud.com/lambda-helpers/logger'
import { metricsForComponent } from '@hello.nrfcloud.com/lambda-helpers/metrics'
import middy from '@middy/core'
import type {
	LambdaFunctionURLEvent,
	LambdaFunctionURLResult,
} from 'aws-lambda'
import { getMessageRoutingSettings } from '../../settings/messageRouting.ts'
import { toIoTMessages, type MessageRoutingEnvelope } from './toIoTMessages.ts'
import { verifyRequest } from './verifyRequest.ts'

const { stackName } = fromEnv({
	stackName: 'STACK_NAME',
})(process.env)

const log = logger('messageRoutingReceiver')
const { track, metrics } = metricsForComponent('messageRouting')
const ssm = new SSMClient({})
const iotData = new IoTDataPlaneClient({})

let verifierPromise: Promise<ReturnType<typeof verifyRequest>> | undefined
const getVerifier = async (): Promise<ReturnType<typeof verifyRequest>> => {
	verifierPromise ??= getMessageRoutingSettings({ ssm, stackName })
		.then(verifyRequest)
		.catch((error: unknown) => {
			verifierPromise = undefined
			throw error
		})
	return verifierPromise
}

const respond = (
	statusCode: number,
	headers?: Record<string, string>,
): LambdaFunctionURLResult => ({ statusCode, headers })

/**
 * Receives messages from the nRF Cloud Message Routing Service and publishes
 * device messages to AWS IoT, where they are processed by the IoT rules.
 *
 * @see https://docs.memfault.com/docs/nrfcloud/message-routing
 */
const h = async (
	event: LambdaFunctionURLEvent,
): Promise<LambdaFunctionURLResult> => {
	if (event.requestContext.http.method !== 'POST') return respond(405)

	let verify: Awaited<ReturnType<typeof getVerifier>>
	try {
		verify = await getVerifier()
	} catch (error) {
		log.error(`Message routing is not configured`, {
			error: (error as Error).message,
		})
		return respond(503)
	}

	const body = Buffer.from(
		event.body ?? '',
		event.isBase64Encoded === true ? 'base64' : 'utf-8',
	)

	const verification = verify({ headers: event.headers, body })
	if (verification.valid === false) {
		log.warn(`Rejected request`, { reason: verification.reason })
		track('rejected', MetricUnit.Count, 1)
		return respond(401)
	}

	let envelope: MessageRoutingEnvelope
	try {
		envelope = JSON.parse(body.toString('utf-8'))
	} catch {
		log.warn(`Failed to parse body`)
		return respond(400)
	}

	switch (envelope.type) {
		case 'system.verification': {
			// nRF Cloud may send the team ID header, which is echoed to verify the
			// destination automatically. Otherwise (observed in December 2026) the
			// request contains a PIN, which has to be entered in the nRF Cloud
			// web app, so it is logged.
			const teamId = event.headers['x-nrfcloud-team-id']
			const verificationToken = envelope.messages?.find(
				(m) => typeof m.verificationToken === 'string',
			)?.verificationToken
			log.info(`Received verification request`, { teamId, verificationToken })
			return respond(
				200,
				teamId !== undefined
					? { 'x-nrfcloud-team-id': teamId, 'x-team-id': teamId }
					: undefined,
			)
		}
		case 'test':
			log.info(`Received test message`, { envelope })
			return respond(200)
		case 'device.messages':
			break
		default:
			log.warn(`Unknown message type`, { type: envelope.type })
			return respond(200)
	}

	const { messages, ignored } = toIoTMessages(envelope)
	track('received', MetricUnit.Count, envelope.messages.length)
	if (ignored.length > 0) {
		track('ignored', MetricUnit.Count, ignored.length)
		log.debug(`Ignored messages`, { ignored })
	}

	// Throwing makes nRF Cloud retry the delivery.
	await Promise.all(
		messages.map(async ({ topic, payload }) =>
			iotData.send(
				new PublishCommand({
					topic,
					contentType: 'application/json',
					payloadFormatIndicator: PayloadFormatIndicator.UTF8_DATA,
					payload: Buffer.from(payload),
				}),
			),
		),
	)
	track('published', MetricUnit.Count, messages.length)

	return respond(200)
}

export const handler = middy<LambdaFunctionURLEvent, LambdaFunctionURLResult>()
	.use(logMetrics(metrics))
	.handler(h)
