import type { BatchGetItemCommand } from '@aws-sdk/client-dynamodb'
import { marshall } from '@aws-sdk/util-dynamodb'
import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { lastSeenRepo } from './lastSeenRepo.ts'

const TableName = 'lastSeen'
const lastSeen = '2026-12-02T12:00:00.000Z'

const keysOf = (command: BatchGetItemCommand) =>
	command.input.RequestItems?.[TableName]?.Keys ?? []

void describe('lastSeenRepo()', () => {
	void describe('getLastSeenBatch()', () => {
		void it('should not send a request for an empty list', async () => {
			const send = mock.fn(async () => ({}))
			const res = await lastSeenRepo(
				{ send } as any,
				TableName,
			).getLastSeenBatch([])
			assert.deepEqual(res, {})
			assert.equal(send.mock.callCount(), 0)
		})

		void it('should send at most 100 keys per request', async () => {
			const deviceIds = Array.from({ length: 250 }, (_, i) => `device-${i}`)
			const send = mock.fn(async (command: BatchGetItemCommand) => ({
				Responses: {
					[TableName]: keysOf(command).map((key) =>
						marshall({ deviceId: key.deviceId?.S, lastSeen }),
					),
				},
			}))
			const res = await lastSeenRepo(
				{ send } as any,
				TableName,
			).getLastSeenBatch(deviceIds)
			assert.deepEqual(
				send.mock.calls.map(
					({ arguments: [command] }) => keysOf(command).length,
				),
				[100, 100, 50],
			)
			assert.equal(Object.keys(res).length, 250)
			assert.deepEqual(res['device-249'], new Date(lastSeen))
		})

		void it('should return null for devices without a record', async () => {
			const send = mock.fn(async () => ({
				Responses: { [TableName]: [marshall({ deviceId: 'a', lastSeen })] },
			}))
			const res = await lastSeenRepo(
				{ send } as any,
				TableName,
			).getLastSeenBatch(['a', 'b'])
			assert.deepEqual(res, { a: new Date(lastSeen), b: null })
		})

		void it('should retry unprocessed keys', async () => {
			const send = mock.fn(async (command: BatchGetItemCommand) => {
				const [first, ...rest] = keysOf(command)
				return {
					Responses: {
						[TableName]: [marshall({ deviceId: first?.deviceId?.S, lastSeen })],
					},
					UnprocessedKeys:
						rest.length > 0 ? { [TableName]: { Keys: rest } } : undefined,
				}
			})
			const res = await lastSeenRepo(
				{ send } as any,
				TableName,
			).getLastSeenBatch(['a', 'b', 'c'])
			assert.equal(send.mock.callCount(), 3)
			assert.deepEqual(res, {
				a: new Date(lastSeen),
				b: new Date(lastSeen),
				c: new Date(lastSeen),
			})
		})

		void it('should throw if keys remain unprocessed after the retries', async () => {
			const send = mock.fn(async (command: BatchGetItemCommand) => ({
				Responses: { [TableName]: [] },
				UnprocessedKeys: { [TableName]: { Keys: keysOf(command) } },
			}))
			await assert.rejects(
				lastSeenRepo({ send } as any, TableName).getLastSeenBatch(['a', 'b']),
				/Failed to read the last seen time of 2 devices/,
			)
			assert.equal(send.mock.callCount(), 5)
		})
	})
})
