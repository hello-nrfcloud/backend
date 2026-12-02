import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { toIoTMessages } from './toIoTMessages.ts'

const deviceId = 'oob-352656108602296'
const teamId = 'bbfe6b73-a46a-43ad-94bd-8e4b4a7847ce'

void describe('toIoTMessages()', () => {
	void it('should convert a JSON device message', () =>
		assert.deepEqual(
			toIoTMessages({
				type: 'device.messages',
				messages: [
					{
						deviceId,
						messageId: '1',
						receivedAt: '2026-12-02T10:00:00.000Z',
						topic: `prod/${teamId}/m/d/${deviceId}/d2c`,
						message: {
							messageType: 'DATA',
							appId: 'GNSS',
							data: { lat: 63.4, lng: 10.4 },
							ts: 1785427067372,
						},
					},
				],
			}).messages,
			[
				{
					topic: `data/m/d/${deviceId}/d2c`,
					payload: JSON.stringify({
						messageType: 'DATA',
						appId: 'GNSS',
						data: { lat: 63.4, lng: 10.4 },
						ts: 1785427067372,
					}),
					messageId: '1',
				},
			],
		))

	void it('should convert a SenML message', () =>
		assert.deepEqual(
			toIoTMessages({
				type: 'device.messages',
				messages: [
					{
						deviceId,
						messageId: '2',
						topic: `prod/${teamId}/m/d/${deviceId}/d2c/senml`,
						message: [{ bn: '14202/0/', n: '1', v: 3.4 }],
					},
				],
			}).messages,
			[
				{
					topic: `data/m/d/${deviceId}/d2c/senml`,
					payload: JSON.stringify([{ bn: '14202/0/', n: '1', v: 3.4 }]),
					messageId: '2',
				},
			],
		))

	void it('should convert a raw message published via MQTT', () => {
		for (const message of ['oQBhMQ==', { data: 'oQBhMQ==' }]) {
			assert.deepEqual(
				toIoTMessages({
					type: 'device.messages',
					messages: [
						{
							deviceId,
							topic: `prod/${teamId}/m/d/${deviceId}/d2c/raw`,
							message,
						},
					],
				}).messages,
				[
					{
						topic: `data/m/d/${deviceId}/d2c/raw`,
						payload: JSON.stringify({ data: 'oQBhMQ==' }),
					},
				],
			)
		}
	})

	// Captured from a real delivery: a CoAP device that sent SenML/CBOR to
	// `POST /msg/d2c/raw` is delivered in the topic form, not as a CoAP exchange.
	void it('should convert a raw message sent via CoAP (as delivered)', () =>
		assert.deepEqual(
			toIoTMessages({
				type: 'device.messages',
				timestamp: '2026-12-02T10:41:38.552Z',
				messages: [
					{
						teamId,
						deviceId: 'map-6ba03279-2d08-4a3c-bb05-1a88889465af',
						messageId: '800c5fa9-d17c-425e-963d-a74185e7063e',
						topic: `prod/${teamId}/m/d/map-6ba03279-2d08-4a3c-bb05-1a88889465af/d2c/raw`,
						message: {
							data: 'hKQhaDE0MjAxLzAvIvtCeiNlRP3AAABhMAL7QE+2ANG3F1miAGExAvtAJN/Lkjopx6IAYTMC+z/wAAAAAAAAogBhNgNlRml4ZWQ=',
						},
						receivedAt: '2026-12-02T10:41:38.043Z',
					},
				],
			}).messages,
			[
				{
					topic: `data/m/d/map-6ba03279-2d08-4a3c-bb05-1a88889465af/d2c/raw`,
					payload: JSON.stringify({
						data: 'hKQhaDE0MjAxLzAvIvtCeiNlRP3AAABhMAL7QE+2ANG3F1miAGExAvtAJN/Lkjopx6IAYTMC+z/wAAAAAAAAogBhNgNlRml4ZWQ=',
					}),
					messageId: '800c5fa9-d17c-425e-963d-a74185e7063e',
				},
			],
		))

	void it('should convert a raw message sent via CoAP', () =>
		assert.deepEqual(
			toIoTMessages({
				type: 'device.messages',
				messages: [
					{
						deviceId,
						messageId: '3',
						coapRequestUrl: 'POST /msg/d2c/raw',
						message: { request: { body: 'oQBhMQ==' }, response: {} },
					},
				],
			}).messages,
			[
				{
					topic: `data/m/d/${deviceId}/d2c/raw`,
					payload: JSON.stringify({ data: 'oQBhMQ==' }),
					messageId: '3',
				},
			],
		))

	void it('should convert a JSON message sent via CoAP', () =>
		assert.deepEqual(
			toIoTMessages({
				type: 'device.messages',
				messages: [
					{
						deviceId,
						coapRequestUrl: '/msg/d2c?foo=bar',
						message: {
							request: {
								body: Buffer.from(
									JSON.stringify({ appId: 'GNSS', messageType: 'DATA' }),
								).toString('base64'),
							},
						},
					},
				],
			}).messages,
			[
				{
					topic: `data/m/d/${deviceId}/d2c`,
					payload: JSON.stringify({ appId: 'GNSS', messageType: 'DATA' }),
				},
			],
		))

	void it('should ignore messages which are not device-to-cloud messages', () => {
		const ignoredEntries = [
			{
				deviceId,
				topic: `prod/${teamId}/m/d/${deviceId}/shadow/update/delta`,
				message: { state: {} },
			},
			{
				deviceId,
				coapRequestUrl: 'FETCH /loc/ground-fix',
				message: { request: { body: 'oQBhMQ==' } },
			},
			{
				deviceId,
				coapRequestUrl: 'PATCH /state/reported',
				message: { request: { body: 'e30=' } },
			},
		]
		const { messages, ignored } = toIoTMessages({
			type: 'device.messages',
			messages: ignoredEntries,
		})
		assert.deepEqual(messages, [])
		assert.deepEqual(ignored, ignoredEntries)
	})

	void it('should ignore other envelope types', () =>
		assert.deepEqual(
			toIoTMessages({
				type: 'test',
				messages: [{ event: 'Test Message from nRF Cloud' }],
			}),
			{ messages: [], ignored: [] },
		))
})
