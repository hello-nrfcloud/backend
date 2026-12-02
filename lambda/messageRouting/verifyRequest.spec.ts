import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sign, verifyRequest } from './verifyRequest.ts'

void describe('verifyRequest()', () => {
	const token = 'some-token'
	const secret = 'some-secret'
	const body = Buffer.from(
		JSON.stringify({ type: 'test', messages: [], timestamp: '' }),
	)
	const verify = verifyRequest({ token, secret })

	void it('should calculate the signature as the lowercase hex HMAC-SHA256 digest', () =>
		assert.equal(
			sign('hello', 'secret'),
			'88aab3ede8d3adf94d26ab90d3bafd4a2083070c3bcce9c014ee04a443847c0b',
		))

	void it('should accept a valid request', () =>
		assert.deepEqual(
			verify({
				headers: {
					'X-Api-Key': token,
					'x-nrfcloud-signature': sign(body, secret),
				},
				body,
			}),
			{ valid: true },
		))

	void it('should accept an upper-case signature', () =>
		assert.deepEqual(
			verify({
				headers: {
					'x-api-key': token,
					'x-nrfcloud-signature': sign(body, secret).toUpperCase(),
				},
				body,
			}),
			{ valid: true },
		))

	for (const [name, headers, reason] of [
		[
			'no token',
			{ 'x-nrfcloud-signature': sign(body, secret) },
			'Missing token',
		],
		[
			'wrong token',
			{ 'x-api-key': 'wrong', 'x-nrfcloud-signature': sign(body, secret) },
			'Invalid token',
		],
		['no signature', { 'x-api-key': token }, 'Missing signature'],
		[
			'wrong signature',
			{ 'x-api-key': token, 'x-nrfcloud-signature': sign(body, 'wrong') },
			'Invalid signature',
		],
	] as const) {
		void it(`should reject a request with ${name}`, () =>
			assert.deepEqual(verify({ headers, body }), { valid: false, reason }))
	}
})
