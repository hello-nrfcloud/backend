import type { SSMClient } from '@aws-sdk/client-ssm'
import type { ProjectAPIConfig } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import {
	getLegacyAPISettings,
	getProjectAPISettings,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/settings'
import { once } from 'lodash-es'
import { NRF_CLOUD_ACCOUNT } from '../../settings/account.ts'

/**
 * Returns the configuration for the project-scoped nRF Cloud API
 * (`/v1/organizations/<org>/projects/<project>/...`), authenticated with an
 * Organization Auth Token.
 */
export const getNRFCloudAPIConfig = ({
	ssm,
	stackName,
}: {
	ssm: SSMClient
	stackName: string
}): (() => Promise<{
	/**
	 * Use for the REST API
	 */
	api: ProjectAPIConfig
	/**
	 * Use for the Location Services API
	 */
	location: ProjectAPIConfig
}>) =>
	once(async () => {
		const {
			apiEndpoint,
			locationApiEndpoint,
			organizationAuthToken,
			organizationSlug,
			projectSlug,
		} = await getProjectAPISettings({
			ssm,
			stackName,
			account: NRF_CLOUD_ACCOUNT,
		})()
		const config = { organizationAuthToken, organizationSlug, projectSlug }
		return {
			api: { ...config, endpoint: apiEndpoint },
			location: { ...config, endpoint: locationApiEndpoint },
		}
	})

/**
 * Returns the configuration for the legacy nRF Cloud API, authenticated with an API key.
 *
 * Only used for FOTA, which has not been migrated, yet.
 *
 * @see https://github.com/hello-nrfcloud/backend/issues/1914
 */
export const getNRFCloudLegacyAPIConfig = ({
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
		getLegacyAPISettings({
			ssm,
			stackName,
			account: NRF_CLOUD_ACCOUNT,
		}),
	)
