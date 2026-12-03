import type { SSMClient } from '@aws-sdk/client-ssm'
import { createCA } from '@hello.nrfcloud.com/certificate-helpers/ca'
import { createDeviceCertificate } from '@hello.nrfcloud.com/certificate-helpers/device'
import { inspectCert } from '@hello.nrfcloud.com/certificate-helpers/inspect'
import { ensureCertificateDir } from '@hello.nrfcloud.com/certificate-helpers/locations'
import { createDevices } from '@hello.nrfcloud.com/nrfcloud-api-helpers/api'
import { generateCode } from '@hello.nrfcloud.com/proto/fingerprint'
import type { Environment } from 'aws-cdk-lib'
import chalk from 'chalk'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { getNRFCloudAPIConfig } from '../../lambda/nrfcloud/getNRFCloudAPIConfig.ts'
import {
	updateSettings,
	type Settings,
} from '../../settings/health-check/device.ts'
import type { CommandDefinition } from './CommandDefinition.ts'

export const createHealthCheckDevice = ({
	ssm,
	stackName,
	env,
}: {
	ssm: SSMClient
	stackName: string
	env: Required<Environment>
}): CommandDefinition => ({
	command: 'create-health-check-device',
	action: async () => {
		const { api } = await getNRFCloudAPIConfig({ ssm, stackName })()

		const dir = ensureCertificateDir(env)

		// CA certificate
		const caCertificates = await createCA(dir, 'Health Check')
		console.log(
			chalk.yellow('CA certificate:'),
			chalk.blue(caCertificates.certificate),
		)

		const deviceId = `health-check-${randomUUID()}`
		console.log(chalk.yellow('Device ID:'), chalk.blue(deviceId))

		// Device private key
		const deviceCertificates = await createDeviceCertificate({
			dest: dir,
			caCertificates,
			deviceId,
		})
		console.log(
			chalk.yellow('Private key:'),
			chalk.blue(deviceCertificates.privateKey),
		)

		console.log(
			chalk.yellow(
				'Device certificate',
				chalk.blue(deviceCertificates.certificate),
			),
		)

		console.log(
			chalk.yellow(
				'Signed device certificate',
				chalk.blue(deviceCertificates.signedCert),
			),
		)
		console.log(await inspectCert(deviceCertificates.signedCert))

		const registration = await createDevices(api)([
			{
				deviceId,
				certificate: await readFile(
					path.join(deviceCertificates.signedCert),
					'utf-8',
				),
			},
		])

		if ('error' in registration) {
			console.error(registration.error.message)
			process.exit(1)
		}

		console.log(
			chalk.green(`Registered device with nRF Cloud`),
			chalk.cyan(deviceId),
		)
		console.log(
			chalk.yellow.dim(`Bulk ops ID:`),
			chalk.yellow(registration.result.bulkOpsRequestId),
		)

		const settings: Settings = {
			healthCheckClientCert: await readFile(
				path.join(deviceCertificates.signedCert),
				'utf-8',
			),
			healthCheckPrivateKey: await readFile(
				path.join(deviceCertificates.privateKey),
				'utf-8',
			),
			healthCheckClientId: deviceId,
			healthCheckModel: 'PCA20065',
			healthCheckFingerPrint: `29a.${generateCode()}`,
		}
		await updateSettings({ ssm, stackName })(settings)

		console.debug(chalk.white(`nRF Cloud health check device settings:`))
		Object.entries(settings).forEach(([k, v]) => {
			console.debug(chalk.yellow(`${k}:`), chalk.blue(v))
		})
	},
	help: 'Creates nRF Cloud health check device used by the stack to end-to-end health check',
})
