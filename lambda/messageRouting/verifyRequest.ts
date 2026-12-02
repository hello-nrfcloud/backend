import { createHmac, timingSafeEqual } from 'node:crypto'

const safeEqual = (a: string, b: string): boolean => {
	const bufA = Buffer.from(a)
	const bufB = Buffer.from(b)
	if (bufA.length !== bufB.length) return false
	return timingSafeEqual(bufA, bufB)
}

/**
 * Calculates the signature nRF Cloud sends in the `x-nrfcloud-signature` header:
 * the lowercase hex HMAC-SHA256 digest of the raw request body.
 */
export const sign = (body: Buffer | string, secret: string): string =>
	createHmac('sha256', secret).update(body).digest('hex')

/**
 * Verifies that a request was sent by the nRF Cloud Message Routing Service.
 *
 * @see https://docs.memfault.com/docs/nrfcloud/message-routing
 */
export const verifyRequest =
	({ token, secret }: { token: string; secret: string }) =>
	({
		headers,
		body,
	}: {
		headers: Record<string, string | undefined>
		body: Buffer
	}): { valid: true } | { valid: false; reason: string } => {
		const normalizedHeaders = Object.fromEntries(
			Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
		)
		const apiKey = normalizedHeaders['x-api-key']
		if (apiKey === undefined) return { valid: false, reason: 'Missing token' }
		if (!safeEqual(apiKey, token))
			return { valid: false, reason: 'Invalid token' }
		const signature = normalizedHeaders['x-nrfcloud-signature']
		if (signature === undefined)
			return { valid: false, reason: 'Missing signature' }
		if (!safeEqual(signature.toLowerCase(), sign(body, secret)))
			return { valid: false, reason: 'Invalid signature' }
		return { valid: true }
	}
