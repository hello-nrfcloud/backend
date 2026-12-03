import type { SSMClient } from '@aws-sdk/client-ssm'
import { getAPISettings } from '@hello.nrfcloud.com/nrfcloud-api-helpers/settings'
import { once } from 'lodash-es'
import { NRF_CLOUD_ACCOUNT } from '../../settings/account.ts'

/**
 * Returns the API settings for the nRF Cloud account used by this backend.
 */
export const getNRFCloudAPIConfig = ({
	ssm,
	stackName,
}: {
	ssm: SSMClient
	stackName: string
}): (() => Promise<{
	apiKey: string
	apiEndpoint: URL
}>) =>
	once(
		getAPISettings({
			ssm,
			stackName,
			account: NRF_CLOUD_ACCOUNT,
		}),
	)
