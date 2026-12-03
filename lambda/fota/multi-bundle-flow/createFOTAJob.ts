import { SSMClient } from '@aws-sdk/client-ssm'
import { fromEnv } from '@bifravst/from-env'
import { logger } from '@hello.nrfcloud.com/lambda-helpers/logger'
import { metricsForComponent } from '@hello.nrfcloud.com/lambda-helpers/metrics'
import { requestLogger } from '@hello.nrfcloud.com/lambda-helpers/requestLogger'
import { createFOTAJob } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import middy from '@middy/core'
import { loggingFetch } from '../../../util/loggingFetch.ts'
import { getNRFCloudLegacyAPIConfig } from '../../nrfcloud/getNRFCloudAPIConfig.ts'

const { stackName } = fromEnv({
	stackName: 'STACK_NAME',
})(process.env)

const ssm = new SSMClient({})

const nRFCloudAPIConfig = getNRFCloudLegacyAPIConfig({ ssm, stackName })

const { track } = metricsForComponent('deviceFOTA')
const trackFetch = loggingFetch({ track, log: logger('deviceFOTA') })

export const handler = middy<{
	deviceId: string
	nextBundle: {
		bundleId: string
	}
}>()
	.use(requestLogger())
	.handler(
		async (
			event,
		): Promise<{
			jobId: string
		}> => {
			const { apiKey, apiEndpoint } = await nRFCloudAPIConfig()

			const createJob = createFOTAJob(
				{
					endpoint: apiEndpoint,
					apiKey,
				},
				trackFetch,
			)

			const res = await createJob({
				deviceId: event.deviceId,
				bundleId: event.nextBundle.bundleId,
			})

			if (!('result' in res)) {
				throw new Error(`Failed to create job: ${res.error.message}.`)
			}

			return {
				jobId: res.result.jobId,
			}
		},
	)
