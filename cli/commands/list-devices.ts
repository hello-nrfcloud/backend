import type { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { SSMClient } from '@aws-sdk/client-ssm'
import { listDevices } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import { table } from 'table'
import { getNRFCloudAPIConfig } from '../../lambda/nrfcloud/getNRFCloudAPIConfig.ts'
import { lastSeenRepo } from '../../lastSeen/lastSeenRepo.ts'
import { isNullOrUndefined } from '../../util/isNullOrUndefined.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

const ago = (d: Date) =>
	Math.floor((Date.now() - d.getTime()) / 1000 / 60 / 60 / 24)

export const listDevicesCommand = ({
	ssm,
	stackName,
	db,
	lastSeenTableName,
}: {
	ssm: SSMClient
	stackName: string
	db: DynamoDBClient
	lastSeenTableName: string
}): CommandDefinition => {
	const getLastSeen = lastSeenRepo(db, lastSeenTableName)
	return {
		command: 'list-devices',
		options: [
			{
				flags: '-l, --last-seen',
				description: `Show the time when the device was last seen`,
			},
		],
		action: async ({ lastSeen }) => {
			const { api } = await getNRFCloudAPIConfig({ ssm, stackName })()
			const list = listDevices(api)

			const ids: string[] = []
			let page = 1
			while (true) {
				const maybeDevices = await list({ page, perPage: 100 })
				if ('error' in maybeDevices) {
					console.error(maybeDevices.error)
					process.exit(1)
				}
				const { data, paging } = maybeDevices.result
				ids.push(...data.map(({ device_serial }) => device_serial))
				if (data.length === 0 || page >= (paging?.page_count ?? page)) break
				page++
			}

			console.log(ids.length, 'devices')

			const deviceLastSeen =
				lastSeen === true ? await getLastSeen.getLastSeenBatch(ids) : {}

			let i = 0
			const header = ['#', 'ID']
			if (lastSeen === true) header.push('Last seen')
			const data = [
				header,
				...(await Promise.all(
					ids.map(async (id) => {
						const data = [++i, id]
						if (lastSeen === true) {
							const lastSeen = deviceLastSeen[id]
							if (isNullOrUndefined(lastSeen)) {
								data.push('-')
							} else {
								data.push(`${ago(lastSeen)} days go`)
							}
						}
						return data
					}),
				)),
			]

			console.log(
				table(data, {
					drawHorizontalLine: (lineIndex, rowCount) =>
						lineIndex === 0 || lineIndex === 1 || lineIndex === rowCount,
				}),
			)
		},
		help: 'List the devices registered in nRF Cloud',
	}
}
