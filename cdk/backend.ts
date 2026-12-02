import { ACMClient } from '@aws-sdk/client-acm'
import { IAMClient } from '@aws-sdk/client-iam'
import { STS } from '@aws-sdk/client-sts'
import { ensureGitHubOIDCProvider } from '@bifravst/ci'
import { getCertificateForDomain } from '../aws/acm.ts'
import { env } from '../aws/env.ts'
import pJSON from '../package.json' with { type: 'json' }
import { BackendApp } from './BackendApp.ts'
import { pack as packBaseLayer } from './layers/baseLayer.ts'
import { pack as packCDKLayer } from './layers/cdkLayer.ts'
import { pack as packHealthCheckLayer } from './layers/healthCheckLayer.ts'
import { pack as packJWTLayer } from './layers/jwtLayer.ts'
import { packBackendLambdas } from './packBackendLambdas.ts'

const repoUrl = new URL(pJSON.repository.url)
const repository = {
	owner: repoUrl.pathname.split('/')[1] ?? 'hello-nrfcloud',
	repo: repoUrl.pathname.split('/')[2]?.replace(/\.git$/, '') ?? 'backend',
}

const sts = new STS({})
const iam = new IAMClient({})
const acm = new ACMClient({})

const accountEnv = await env({ sts })

const isTest = process.env.IS_TEST === '1'
const apiDomainName = process.env.API_DOMAIN_NAME
const apiDomainRoute53RoleArn = process.env.API_DOMAIN_ROUTE_53_ROLE_ARN

new BackendApp({
	lambdaSources: await packBackendLambdas(),
	baseLayer: await packBaseLayer(),
	healthCheckLayer: await packHealthCheckLayer(),
	cdkLayer: await packCDKLayer(),
	jwtLayer: await packJWTLayer(),
	repository,
	gitHubOICDProviderArn: await ensureGitHubOIDCProvider({
		iam,
	}),
	env: accountEnv,
	isTest,
	apiDomain:
		apiDomainName !== undefined && apiDomainRoute53RoleArn !== undefined
			? {
					domainName: apiDomainName,
					certificateArn:
						(await getCertificateForDomain(acm)(apiDomainName))
							.certificateArn ?? '',
					roleArn: apiDomainRoute53RoleArn,
				}
			: undefined,
	version: (() => {
		const v = process.env.VERSION
		const defaultVersion = '0.0.0-development'
		if (v === undefined)
			console.warn(`VERSION is not defined, using ${defaultVersion}!`)
		return v ?? defaultVersion
	})(),
})
