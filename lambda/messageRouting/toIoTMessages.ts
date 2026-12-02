/**
 * Converts the messages delivered by the nRF Cloud Message Routing Service
 * into the MQTT messages which were previously published to AWS IoT by the
 * MQTT bridge (`m/# in 1 data/ <stage>/<teamId>/`), so that the existing
 * IoT rules continue to work.
 *
 * Only device-to-cloud messages are converted (`m/d/<deviceId>/d2c...`),
 * everything else (e.g. shadow updates, location requests) is ignored.
 *
 * @see https://docs.memfault.com/docs/nrfcloud/message-routing
 * @see https://docs.memfault.com/docs/best-practices/mrs-quickstart
 */

export type MessageRoutingEnvelope = {
	// e.g. 'device.messages', 'system.verification', 'test'
	type: string
	timestamp?: string
	messages: Array<Record<string, unknown>>
}

export type IoTMessage = {
	topic: string
	payload: string
	messageId?: string
}

const d2cPath = /^m\/d\/(?<deviceId>[^/]+)\/(?<subTopic>d2c(?:\/[^/]+){0,2})$/

const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Raw (binary) messages are forwarded as `{"data": "<base64>"}`,
 * which is the format the message bridge used.
 */
const toRawPayload = (message: unknown): string | undefined => {
	if (typeof message === 'string') return JSON.stringify({ data: message })
	if (isRecord(message) && typeof message.data === 'string')
		return JSON.stringify(message)
	return undefined
}

/**
 * Handles entries which have a `topic`, e.g. `prod/<teamId>/m/d/<deviceId>/d2c`.
 * The `message` is already decoded JSON.
 */
const fromTopicEntry = (
	topic: string,
	message: unknown,
): IoTMessage | undefined => {
	// Strip <stage>/<teamId>/
	const localTopic = topic.split('/').slice(2).join('/')
	const match = d2cPath.exec(localTopic)
	if (match === null) return undefined
	if (match.groups?.subTopic === 'd2c/raw') {
		const payload = toRawPayload(message)
		if (payload === undefined) return undefined
		return { topic: `data/${localTopic}`, payload }
	}
	if (message === undefined) return undefined
	return {
		topic: `data/${localTopic}`,
		payload: JSON.stringify(message),
	}
}

/**
 * Handles entries which have a `coapRequestUrl`, e.g. `POST /msg/d2c/raw`.
 * The `message` is the raw CoAP exchange with base64-encoded bodies.
 */
const fromCoAPEntry = (
	deviceId: string,
	coapRequestUrl: string,
	message: unknown,
): IoTMessage | undefined => {
	const [path] = (coapRequestUrl.split(' ').pop() ?? '').split('?')
	const match = /^\/msg\/(?<subTopic>d2c(?:\/[^/]+){0,2})$/.exec(path ?? '')
	const subTopic = match?.groups?.subTopic
	if (subTopic === undefined) return undefined
	if (!isRecord(message) || !isRecord(message.request)) return undefined
	const body = message.request.body
	if (typeof body !== 'string') return undefined
	const topic = `data/m/d/${deviceId}/${subTopic}`
	if (subTopic === 'd2c/raw') return { topic, payload: toRawPayload(body)! }
	const decoded = Buffer.from(body, 'base64')
	// JSON bodies start with `{`, everything else is CBOR, which is not supported.
	if (decoded[0] !== 0x7b) return undefined
	try {
		return { topic, payload: JSON.stringify(JSON.parse(decoded.toString())) }
	} catch {
		return undefined
	}
}

export const toIoTMessages = (
	envelope: MessageRoutingEnvelope,
): {
	messages: Array<IoTMessage>
	ignored: Array<Record<string, unknown>>
} => {
	const messages: Array<IoTMessage> = []
	const ignored: Array<Record<string, unknown>> = []
	if (envelope.type !== 'device.messages') return { messages, ignored }
	for (const entry of envelope.messages) {
		const { deviceId, topic, coapRequestUrl, message, messageId } = entry
		let converted: IoTMessage | undefined = undefined
		if (typeof topic === 'string') {
			converted = fromTopicEntry(topic, message)
		} else if (
			typeof coapRequestUrl === 'string' &&
			typeof deviceId === 'string'
		) {
			converted = fromCoAPEntry(deviceId, coapRequestUrl, message)
		}
		if (converted === undefined) {
			ignored.push(entry)
			continue
		}
		if (typeof messageId === 'string') converted.messageId = messageId
		messages.push(converted)
	}
	return { messages, ignored }
}
