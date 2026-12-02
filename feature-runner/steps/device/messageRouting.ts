import { randomUUID } from 'node:crypto'
import { sign } from '../../../lambda/messageRouting/verifyRequest.ts'

/**
 * Delivers a message to the Message Routing receiver, the same way the
 * nRF Cloud Message Routing Service does.
 */
export const deliverToMessageRouting =
	({ url, token, secret }: { url: URL; token: string; secret: string }) =>
	async (entry: Record<string, unknown>): Promise<void> => {
		const body = JSON.stringify({
			type: 'device.messages',
			timestamp: new Date().toISOString(),
			messages: [
				{
					messageId: randomUUID(),
					receivedAt: new Date().toISOString(),
					...entry,
				},
			],
		})
		const res = await fetch(url, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-api-key': token,
				'x-nrfcloud-signature': sign(body, secret),
			},
			body,
		})
		if (!res.ok)
			throw new Error(
				`Message routing delivery failed: ${res.status} ${await res.text()}`,
			)
	}
