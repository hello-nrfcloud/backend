export const Scopes = {
	STACK: 'stack',
} as const
export type Scopes = (typeof Scopes)[keyof typeof Scopes]

export type ScopeContext = {
	scope: string
	context: string
}

export const ScopeContexts = {
	STACK_FEEDBACK: {
		scope: Scopes.STACK,
		context: 'feedback',
	} as ScopeContext,
	STACK_MEMFAULT: {
		scope: Scopes.STACK,
		context: 'memfault',
	} as ScopeContext,
	STACK_MAP: {
		scope: Scopes.STACK,
		context: 'map',
	} as ScopeContext,
	STACK_MESSAGE_ROUTING: {
		scope: Scopes.STACK,
		context: 'messageRouting',
	} as ScopeContext,
} as const
