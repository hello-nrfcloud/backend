import type { IoTClient } from '@aws-sdk/client-iot'
import {
	AttachPolicyCommand,
	CertificateStatus,
	CreateKeysAndCertificateCommand,
	CreatePolicyCommand,
	DeleteCertificateCommand,
	DeletePolicyCommand,
	DetachPolicyCommand,
	ListTargetsForPolicyCommand,
	UpdateCertificateCommand,
} from '@aws-sdk/client-iot'
import type { SSMClient } from '@aws-sdk/client-ssm'
import {
	DeleteParametersCommand,
	GetParameterCommand,
	GetParametersByPathCommand,
	PutParameterCommand,
} from '@aws-sdk/client-ssm'
import { settingsPath } from '@bifravst/aws-ssm-settings-helpers'
import {
	NRFCLOUD_ACCOUNT_SCOPE,
	nrfCloudAccount,
	putAccountDeviceSettings,
	type AccountDeviceSettings,
} from '@hello.nrfcloud.com/nrfcloud-api-helpers/settings'
import chalk from 'chalk'
import { chunk } from 'lodash-es'
import { randomUUID } from 'node:crypto'
import { getIoTEndpoint } from '../../aws/getIoTEndpoint.ts'
import { STACK_NAME } from '../../cdk/stackConfig.ts'
import { NRF_CLOUD_ACCOUNT } from '../../settings/account.ts'
import { putMQTTSettings } from '../../settings/nrfCloud.ts'
import { isString } from '../../util/isString.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

export const createFakeNrfCloudAccountDeviceCredentials = ({
	iot,
	ssm,
}: {
	iot: IoTClient
	ssm: SSMClient
}): CommandDefinition => ({
	command: 'fake-nrfcloud-account-device',
	options: [
		{
			flags: '-X, --remove',
			description: `remove the fake device`,
		},
	],
	action: async ({ remove }) => {
		const fakeTenantParameter = `/${STACK_NAME}/${NRF_CLOUD_ACCOUNT}/fakeTenant`
		if (remove === true) {
			// check if has fake device
			const fakeTenant = (
				await ssm.send(
					new GetParameterCommand({
						Name: fakeTenantParameter,
					}),
				)
			).Parameter?.Value
			if (fakeTenant === undefined) {
				throw new Error(`${STACK_NAME} has no fake nRF Cloud Account device`)
			}
			const policyName = `fake-nrfcloud-account-device-policy-${fakeTenant}`
			const targets = await iot.send(
				new ListTargetsForPolicyCommand({
					policyName,
				}),
			)

			for (const target of targets.targets ?? []) {
				console.debug(
					chalk.magenta(`Detaching "${policyName}" policy from ${target}`),
				)
				await iot.send(
					new DetachPolicyCommand({
						policyName,
						target,
					}),
				)

				const certificateId = target.split('/')[1]
				console.debug(
					chalk.magenta(`De-activating certificate "${certificateId}"`),
				)
				await iot.send(
					new UpdateCertificateCommand({
						certificateId,
						newStatus: CertificateStatus.INACTIVE,
					}),
				)

				console.debug(chalk.magenta(`Deleting certificate "${certificateId}"`))
				await iot.send(
					new DeleteCertificateCommand({
						certificateId,
						forceDelete: true,
					}),
				)
			}

			console.debug(chalk.magenta(`Deleting "${policyName}" policy`))
			await iot.send(
				new DeletePolicyCommand({
					policyName,
				}),
			)

			console.debug(chalk.magenta(`Deleting parameters`))
			const parameters = await ssm.send(
				new GetParametersByPathCommand({
					Path: settingsPath({
						stackName: STACK_NAME,
						scope: NRFCLOUD_ACCOUNT_SCOPE,
						context: nrfCloudAccount(NRF_CLOUD_ACCOUNT),
					}),
				}),
			)

			const names = [
				...(parameters.Parameters?.map((p) => p.Name) ?? []),
				fakeTenantParameter,
			]
			const namesChunk = chunk(names, 10)
			for (const names of namesChunk) {
				await ssm.send(
					new DeleteParametersCommand({
						Names: names as string[],
					}),
				)
			}

			return
		}

		const tenantId = randomUUID()
		const policyName = `fake-nrfcloud-account-device-policy-${tenantId}`
		console.debug(chalk.magenta(`Creating policy`), chalk.blue(policyName))
		await iot.send(
			new CreatePolicyCommand({
				policyDocument: JSON.stringify({
					Version: '2012-10-17',
					Statement: [{ Effect: 'Allow', Action: 'iot:*', Resource: '*' }],
				}),
				policyName,
			}),
		)

		console.debug(chalk.magenta(`Creating IoT certificate`))
		const credentials = await iot.send(
			new CreateKeysAndCertificateCommand({
				setAsActive: true,
			}),
		)

		console.debug(chalk.magenta(`Attaching policy to IoT certificate`))
		await iot.send(
			new AttachPolicyCommand({
				policyName,
				target: credentials.certificateArn,
			}),
		)

		const pk = credentials.keyPair?.PrivateKey
		if (
			!isString(credentials.certificatePem) ||
			!isString(pk) ||
			!isString(credentials.certificateArn)
		) {
			throw new Error(`Failed to create certificate!`)
		}

		const accountDeviceSettings: AccountDeviceSettings = {
			accountDeviceClientCert: credentials.certificatePem,
			accountDevicePrivateKey: pk,
			accountDeviceClientId: `account-${tenantId}`,
		}
		await putAccountDeviceSettings({
			ssm,
			stackName: STACK_NAME,
			account: NRF_CLOUD_ACCOUNT,
		})(accountDeviceSettings)

		const settings = {
			mqttEndpoint: await getIoTEndpoint({ iot }),
			mqttTopicPrefix: `prod/${tenantId}/`,
		}
		await putMQTTSettings({ ssm, stackName: STACK_NAME })(settings)

		console.debug(chalk.white(`nRF Cloud settings:`))
		Object.entries(settings).forEach(([k, v]) => {
			console.debug(chalk.yellow(`${k}:`), chalk.blue(v))
		})

		await ssm.send(
			new PutParameterCommand({
				Name: fakeTenantParameter,
				Value: tenantId,
				Type: 'String',
				Overwrite: true,
			}),
		)
	},
	help: 'Creates IoT hub credentials used by the MQTT bridge to connect to',
})
