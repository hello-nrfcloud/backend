import type { SSMClient } from '@aws-sdk/client-ssm'
import { get, put } from '@bifravst/aws-ssm-settings-helpers'
import {
	NRFCLOUD_ACCOUNT_SCOPE,
	defaultCoAPEndpoint,
	nrfCloudAccount,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/settings'
import { NRF_CLOUD_ACCOUNT } from './account.ts'

export type DeviceConnectionSettings = {
	mqttEndpoint: string
	mqttTopicPrefix: string
	coapEndpoint: URL
	coapPort: number
}

/**
 * Returns the settings devices use to connect to nRF Cloud (used by the health checks).
 */
export const getDeviceConnectionSettings = async ({
	ssm,
	stackName,
}: {
	ssm: SSMClient
	stackName: string
}): Promise<DeviceConnectionSettings> => {
	const settings: Partial<Record<string, string>> = await get(ssm)({
		stackName,
		scope: NRFCLOUD_ACCOUNT_SCOPE,
		context: nrfCloudAccount(NRF_CLOUD_ACCOUNT),
	})()
	const { mqttEndpoint, mqttTopicPrefix, coapEndpoint, coapPort } = settings
	if (mqttEndpoint === undefined)
		throw new Error(`No nRF Cloud MQTT endpoint configured!`)
	if (mqttTopicPrefix === undefined)
		throw new Error(`No nRF Cloud MQTT topic prefix configured!`)
	return {
		mqttEndpoint,
		mqttTopicPrefix,
		coapEndpoint:
			coapEndpoint === undefined ? defaultCoAPEndpoint : new URL(coapEndpoint),
		coapPort: parseInt(coapPort ?? `5684`, 10),
	}
}

/**
 * Stores the MQTT settings devices use to connect to nRF Cloud.
 */
export const putMQTTSettings =
	({ ssm, stackName }: { ssm: SSMClient; stackName: string }) =>
	async (
		settings: Pick<
			DeviceConnectionSettings,
			'mqttEndpoint' | 'mqttTopicPrefix'
		>,
	): Promise<void> => {
		const writer = put(ssm)({
			stackName,
			scope: NRFCLOUD_ACCOUNT_SCOPE,
			context: nrfCloudAccount(NRF_CLOUD_ACCOUNT),
		})
		await Promise.all(
			Object.entries(settings).map(async ([property, value]) =>
				writer({ property, value }),
			),
		)
	}
