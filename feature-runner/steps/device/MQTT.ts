import {
	codeBlockOrThrow,
	regExpMatchedStep,
	type StepRunner,
} from '@bifravst/bdd-markdown'
import { Type } from '@sinclair/typebox'
import type { deliverToMessageRouting } from './messageRouting.ts'

/**
 * Emulates a device publishing a message to nRF Cloud via MQTT, which is then
 * forwarded by the nRF Cloud Message Routing Service.
 */
const publishDeviceMessage = ({
	deliver,
	mqttTopicPrefix,
}: {
	deliver: ReturnType<typeof deliverToMessageRouting>
	mqttTopicPrefix: string
}) =>
	regExpMatchedStep(
		{
			regExp:
				/^the device `(?<id>[^`]+)` publishes this message to the topic `(?<topic>[^`]+)`$/,
			schema: Type.Object({
				id: Type.String(),
				topic: Type.String(),
			}),
		},
		async ({ match: { id, topic }, log: { progress }, step }) => {
			const message = JSON.parse(codeBlockOrThrow(step).code)
			const mqttTopic = `${mqttTopicPrefix}${topic}`
			progress(`Device id ${id} publishes to topic ${mqttTopic}`)
			await deliver({ deviceId: id, topic: mqttTopic, message })
		},
	)

export const steps = (
	args: Parameters<typeof publishDeviceMessage>[0],
): StepRunner<Record<string, string>>[] => [publishDeviceMessage(args)]
