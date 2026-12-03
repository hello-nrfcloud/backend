import {
	BatchGetItemCommand,
	GetItemCommand,
	type AttributeValue,
	type BatchGetItemCommandOutput,
	type DynamoDBClient,
} from '@aws-sdk/client-dynamodb'
import { unmarshall } from '@aws-sdk/util-dynamodb'
import { chunk } from 'lodash-es'

/**
 * BatchGetItem supports at most 100 keys per request.
 */
const MAX_BATCH_SIZE = 100

export const lastSeenRepo = (
	db: DynamoDBClient,
	TableName: string,
): {
	getLastSeen: (
		deviceId: string,
	) => Promise<{ error: Error } | { lastSeen: Date | null }>
	getLastSeenOrNull: (deviceId: string) => Promise<Date | null>
	getLastSeenBatch: (
		deviceIds: Array<string>,
	) => Promise<Record<string, Date | null>>
} => {
	const getLastSeen = async (
		deviceId: string,
	): Promise<{ error: Error } | { lastSeen: Date | null }> => {
		try {
			const { Item } = await db.send(
				new GetItemCommand({
					TableName,
					Key: {
						deviceId: {
							S: deviceId,
						},
						source: {
							S: 'deviceMessage',
						},
					},
					ProjectionExpression: '#lastSeen',
					ExpressionAttributeNames: {
						'#lastSeen': 'lastSeen',
					},
				}),
			)
			const lastSeen = Item?.lastSeen?.S
			return {
				lastSeen: lastSeen === undefined ? null : new Date(lastSeen),
			}
		} catch (err) {
			return { error: err as Error }
		}
	}

	return {
		getLastSeen,
		getLastSeenOrNull: async (deviceId) => {
			const res = await getLastSeen(deviceId)
			return 'lastSeen' in res ? res.lastSeen : null
		},
		getLastSeenBatch: async (deviceIds) => {
			const items: Array<Record<string, AttributeValue>> = []
			for (const ids of chunk(deviceIds, MAX_BATCH_SIZE)) {
				let Keys: Array<Record<string, AttributeValue>> | undefined = ids.map(
					(deviceId) => ({
						deviceId: { S: deviceId },
						source: { S: 'deviceMessage' },
					}),
				)
				// Retry keys which DynamoDB did not process, e.g. because of throttling
				for (
					let attempt = 0;
					(Keys?.length ?? 0) > 0 && attempt < 5;
					attempt++
				) {
					const res: BatchGetItemCommandOutput = await db.send(
						new BatchGetItemCommand({
							RequestItems: {
								[TableName]: {
									Keys,
									ProjectionExpression: '#deviceId, #lastSeen',
									ExpressionAttributeNames: {
										'#deviceId': 'deviceId',
										'#lastSeen': 'lastSeen',
									},
								},
							},
						}),
					)
					items.push(...(res.Responses?.[TableName] ?? []))
					Keys = res.UnprocessedKeys?.[TableName]?.Keys
				}
				// Do not report devices as never seen when their record was not read
				if ((Keys?.length ?? 0) > 0)
					throw new Error(
						`Failed to read the last seen time of ${Keys?.length} devices.`,
					)
			}
			const results = items.map((Item) => unmarshall(Item))
			return deviceIds.reduce((result, id) => {
				const lastSeen = results.find(
					({ deviceId }) => deviceId === id,
				)?.lastSeen
				return {
					...result,
					[id]: lastSeen === undefined ? null : new Date(lastSeen),
				}
			}, {})
		},
	}
}
