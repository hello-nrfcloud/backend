/**
 * The backend uses exactly one nRF Cloud account.
 *
 * Its settings are stored in SSM under this name (`/<stackName>/thirdParty/nordic/...`).
 */
export const NRF_CLOUD_ACCOUNT = 'nordic'

/**
 * The SSM scope the nRF Cloud account settings are stored under.
 */
export const NRF_CLOUD_SETTINGS_SCOPE = 'thirdParty'
