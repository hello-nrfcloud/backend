export type Device = {
	id: string
	fingerprint: string
	model: string
	/**
	 * Hide device data before this date.
	 */
	hideDataBefore?: Date
}
