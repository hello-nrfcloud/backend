import {
	codeBlockOrThrow,
	regExpMatchedStep,
	type StepRunner,
} from '@bifravst/bdd-markdown'
import { Type } from '@sinclair/typebox'
import type { deliverToMessageRouting } from './messageRouting.ts'
import { encode } from './senmlCbor.ts'

/**
 * Emulates a device sending a message to nRF Cloud via CoAP, which is then
 * forwarded by the nRF Cloud Message Routing Service.
 */
export const steps = ({
	deliver,
}: {
	deliver: ReturnType<typeof deliverToMessageRouting>
}): StepRunner<Record<string, string>>[] => [
	regExpMatchedStep(
		{
			regExp:
				/^the device `(?<id>[^`]+)` does a `(?<method>[^`]+)` to this CoAP resource `(?<resource>[^`]+)` with this SenML payload$/,
			schema: Type.Object({
				id: Type.String(),
				method: Type.Union(
					['GET', 'POST', 'PUT', 'DELETE'].map((m) => Type.Literal(m)),
				),
				resource: Type.RegExp(/^\/msg\/d2c.+/),
			}),
		},
		async ({ match: { id, resource, method }, log: { progress }, step }) => {
			const message = JSON.parse(codeBlockOrThrow(step).code)
			progress(`Device id ${id} ${method}s to ${resource}`)
			await deliver({
				deviceId: id,
				coapRequestUrl: `${method} ${resource}`,
				message: {
					request: { body: encode(message).toString('base64') },
					response: {},
				},
			})
		},
	),
]
