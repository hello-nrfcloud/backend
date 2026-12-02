import {
	IoTActionRole,
	PackedLambdaFn,
} from '@bifravst/aws-cdk-lambda-helpers/cdk'
import {
	Duration,
	aws_iam as IAM,
	aws_iot as IoT,
	type aws_lambda as Lambda,
	Stack,
} from 'aws-cdk-lib'
import { FunctionUrlAuthType } from 'aws-cdk-lib/aws-lambda'
import { Construct } from 'constructs'
import type { BackendLambdas } from '../packBackendLambdas.ts'

/**
 * Receives device messages from the nRF Cloud Message Routing Service and
 * publishes them to AWS IoT under the `data/` topic.
 *
 * Configure a destination in nRF Cloud (Data Ingestion > Message Routing)
 * with the `messageRoutingURL` stack output as URL, and the token and secret
 * configured using `./cli.sh configure-message-routing`.
 *
 * @see https://docs.memfault.com/docs/nrfcloud/message-routing
 */
export class MessageRouting extends Construct {
	public readonly fn: PackedLambdaFn
	public readonly url: Lambda.FunctionUrl
	public constructor(
		parent: Construct,
		{
			lambdaSources,
			layers,
		}: {
			lambdaSources: Pick<BackendLambdas, 'messageRoutingReceiver'>
			layers: Lambda.ILayerVersion[]
		},
	) {
		super(parent, 'MessageRouting')

		this.fn = new PackedLambdaFn(
			this,
			'receiverFn',
			lambdaSources.messageRoutingReceiver,
			{
				timeout: Duration.seconds(10),
				description:
					'Receives device messages from the nRF Cloud Message Routing Service and publishes them to AWS IoT',
				layers,
				initialPolicy: [
					new IAM.PolicyStatement({
						actions: ['iot:Publish'],
						resources: [
							`arn:aws:iot:${Stack.of(this).region}:${Stack.of(this).account}:topic/data/*`,
						],
					}),
				],
			},
		)

		// Authentication is done using the token and the signature in the receiver
		this.url = this.fn.fn.addFunctionUrl({
			authType: FunctionUrlAuthType.NONE,
		})

		if (this.node.getContext('isTest') === true) {
			// During end-to-end tests, there is no nRF Cloud: the fake nRF Cloud
			// health check device publishes directly to AWS IoT under the fake
			// nRF Cloud topic prefix. Forward these messages the same way nRF Cloud
			// Message Routing would.
			const role = new IoTActionRole(this).role
			role.addToPrincipalPolicy(
				new IAM.PolicyStatement({
					actions: ['iot:Publish'],
					resources: [
						`arn:aws:iot:${Stack.of(this).region}:${Stack.of(this).account}:topic/data/*`,
					],
				}),
			)
			new IoT.CfnTopicRule(this, 'fakeMessageRoutingRule', {
				topicRulePayload: {
					description: `Forwards messages published to the fake nRF Cloud MQTT topic to data/`,
					ruleDisabled: false,
					awsIotSqlVersion: '2016-03-23',
					sql: `SELECT * FROM 'prod/+/m/d/+/d2c/+'`,
					actions: [
						{
							republish: {
								roleArn: role.roleArn,
								topic: 'data/m/d/${topic(5)}/d2c/${topic(7)}',
							},
						},
					],
				},
			})
		}
	}
}
