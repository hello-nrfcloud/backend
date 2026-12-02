import type { SSMClient } from '@aws-sdk/client-ssm'
import { get, put, remove } from '@bifravst/aws-ssm-settings-helpers'
import { ScopeContexts } from './scope.ts'

/**
 * Settings for the nRF Cloud Message Routing Service destination.
 *
 * Both values must be configured in the destination's Advanced Settings in nRF Cloud.
 *
 * @see https://docs.memfault.com/docs/nrfcloud/message-routing
 */
export type Settings = {
	/**
	 * Sent by nRF Cloud in the `x-api-key` header
	 */
	token: string
	/**
	 * Used by nRF Cloud to sign the request body (HMAC-SHA256), sent in the `x-nrfcloud-signature` header
	 */
	secret: string
}

export const getMessageRoutingSettings = async ({
	ssm,
	stackName,
}: {
	ssm: SSMClient
	stackName: string
}): Promise<Settings> => {
	const { token, secret } = await get(ssm)<Partial<Settings>>({
		stackName,
		...ScopeContexts.STACK_MESSAGE_ROUTING,
	})()
	if (token === undefined)
		throw new Error(`No nRF Cloud Message Routing token configured!`)
	if (secret === undefined)
		throw new Error(`No nRF Cloud Message Routing secret configured!`)
	return { token, secret }
}

export const setMessageRoutingSetting =
	({ ssm, stackName }: { ssm: SSMClient; stackName: string }) =>
	async (
		property: keyof Settings,
		value: string,
		/**
		 * Useful when depending on the parameter having version 1, e.g. for use in CloudFormation
		 */
		deleteBeforeUpdate?: boolean,
	): Promise<{ name: string }> =>
		put(ssm)({ stackName, ...ScopeContexts.STACK_MESSAGE_ROUTING })({
			property,
			value,
			deleteBeforeUpdate,
		})

export const deleteMessageRoutingSetting =
	({ ssm, stackName }: { ssm: SSMClient; stackName: string }) =>
	async (property: keyof Settings): Promise<{ name: string }> =>
		remove(ssm)({
			stackName,
			...ScopeContexts.STACK_MESSAGE_ROUTING,
		})({
			property,
		})
