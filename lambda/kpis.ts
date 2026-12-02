import { MetricUnit } from '@aws-lambda-powertools/metrics'
import { logMetrics } from '@aws-lambda-powertools/metrics/middleware'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { fromEnv } from '@bifravst/from-env'
import { metricsForComponent } from '@hello.nrfcloud.com/lambda-helpers/metrics'
import { requestLogger } from '@hello.nrfcloud.com/lambda-helpers/requestLogger'
import middy from '@middy/core'
import { dailyActiveDevices } from '../kpis/dailyActiveDevices.ts'
import { dailyActiveFingerprints } from '../kpis/dailyActiveFingerprints.ts'
import { totalFingerprintsUsed } from '../kpis/totalFingerprintsUsed.ts'

const { lastSeenTableName, devicesTableName } = fromEnv({
	lastSeenTableName: 'LAST_SEEN_TABLE_NAME',
	devicesTableName: 'DEVICES_TABLE_NAME',
})(process.env)

const db = new DynamoDBClient({})
const getDailyActiveDevices = dailyActiveDevices(db, lastSeenTableName)
const getDailyActiveFingerprints = dailyActiveFingerprints(db, devicesTableName)
const getTotalFingerprintsUsed = totalFingerprintsUsed(db, devicesTableName)

const { track, metrics } = metricsForComponent('KPIs')

const h = async () => {
	// Make sure we are getting all data from yesterday,
	const previousHour = new Date(Date.now() - 60 * 60 * 1000)
	await Promise.all([
		getDailyActiveDevices(previousHour).then((dailyActiveDevicesCount) => {
			console.log({ dailyActiveDevicesCount })
			track('dailyActive:devices', MetricUnit.Count, dailyActiveDevicesCount)
		}),
		getDailyActiveFingerprints(previousHour).then(
			(dailyActiveFingerprintCount) => {
				console.log({ dailyActiveFingerprintCount })
				track(
					'dailyActive:fingerprints',
					MetricUnit.Count,
					dailyActiveFingerprintCount,
				)
			},
		),
		getTotalFingerprintsUsed().then((totalFingerprintsUsedPerModel) => {
			console.log({ totalFingerprintsUsedPerModel })
			for (const [model, count] of totalFingerprintsUsedPerModel) {
				track(`totalFingerprintsUsed:${model}`, MetricUnit.Count, count)
			}
		}),
	])
}

export const handler = middy()
	.use(requestLogger())
	.use(logMetrics(metrics))
	.handler(h)
